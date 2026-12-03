import test from 'node:test';
import assert from 'node:assert';
import app from '../src/index.js';
import { prisma } from '../src/db/prisma.js';

let server;
let baseUrl;
const createdTestUserIds = [];
const createdTestOrgIds = [];
const createdTestOppIds = [];
const createdTestInvIds = [];

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  // Clean up only synthetic records created during this test run
  for (const invId of createdTestInvIds) {
    await prisma.tenderInvitation.deleteMany({ where: { id: invId } });
  }
  for (const oppId of createdTestOppIds) {
    await prisma.opportunity.deleteMany({ where: { id: oppId } });
  }
  for (const userId of createdTestUserIds) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  for (const orgId of createdTestOrgIds) {
    await prisma.organisation.deleteMany({ where: { id: orgId } });
  }
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

test('1. API Health Check & PostgreSQL Connectivity', async () => {
  const res = await fetch(`${baseUrl.replace('/v1', '')}/health`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.status, 'ok');
  assert.strictEqual(data.service, 'Vistaro Backend API');
  assert.strictEqual(data.database, 'postgresql');
  assert.strictEqual(data.connected, true);
});

test('2. Public Opportunity Discovery', async () => {
  const res = await fetch(`${baseUrl}/opportunities`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.opportunities));
  assert.ok(data.opportunities.length > 0);
  assert.ok(data.opportunities[0].title);
  assert.ok(data.opportunities[0].submission_deadline);
});

test('3. Demo User Authentication & Role Token', async () => {
  const res = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-1' })
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(data.token);
  assert.strictEqual(data.user.role, 'vendor');
  assert.strictEqual(data.user.organisation_id, 'org-apex');
});

test('4. Confidential Proposal Access Rules', async () => {
  const loginApex = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-1' })
  });
  const apexToken = (await loginApex.json()).token;

  const loginRoyal = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-2' })
  });
  const royalToken = (await loginRoyal.json()).token;

  const ownPropRes = await fetch(`${baseUrl}/proposals/prop-royal-001`, {
    headers: { Authorization: `Bearer ${royalToken}` }
  });
  assert.strictEqual(ownPropRes.status, 200);

  const forbiddenRes = await fetch(`${baseUrl}/proposals/prop-royal-001`, {
    headers: { Authorization: `Bearer ${apexToken}` }
  });
  assert.strictEqual(forbiddenRes.status, 403);
});

test('5. Services & Promotions Catalogue', async () => {
  const res = await fetch(`${baseUrl}/services`);
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.services.length, 3);
  const slugs = data.services.map(s => s.slug);
  assert.ok(slugs.includes('paid-promotion'));
  assert.ok(slugs.includes('promotional-video'));
  assert.ok(slugs.includes('event-planner-execution'));
});

test('6. Contextual AI Assistant Query (Permission-Scoped)', async () => {
  const loginApex = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-1' })
  });
  const token = (await loginApex.json()).token;

  const res = await fetch(`${baseUrl}/assistant/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ query: 'What should I do next?' })
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(data.reply);
  assert.ok(data.reply.length > 10);
  assert.ok(Array.isArray(data.suggested_actions));
});

test('7. Private Tender Access Enforcement (403 Forbidden)', async () => {
  const publicListRes = await fetch(`${baseUrl}/opportunities`);
  const publicData = await publicListRes.json();
  const foundInPublic = publicData.opportunities.some(o => o.id === 'opp-2026-005');
  assert.strictEqual(foundInPublic, false, 'Private tender opp-2026-005 must not appear in public discovery');

  const directUnauthRes = await fetch(`${baseUrl}/opportunities/opp-2026-005`);
  assert.strictEqual(directUnauthRes.status, 403, 'Unauthenticated visitor must receive 403 on private tender');

  const loginRoyal = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-2' })
  });
  const royalToken = (await loginRoyal.json()).token;

  const royalAccessRes = await fetch(`${baseUrl}/opportunities/opp-2026-005`, {
    headers: { Authorization: `Bearer ${royalToken}` }
  });
  assert.strictEqual(royalAccessRes.status, 403, 'Uninvited vendor must receive 403 on private tender');

  const loginApex = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-1' })
  });
  const apexToken = (await loginApex.json()).token;

  const apexAccessRes = await fetch(`${baseUrl}/opportunities/opp-2026-005`, {
    headers: { Authorization: `Bearer ${apexToken}` }
  });
  assert.strictEqual(apexAccessRes.status, 200, 'Invited vendor must successfully access private tender');
  const apexOppData = await apexAccessRes.json();
  assert.strictEqual(apexOppData.opportunity.visibility, 'PRIVATE');
  assert.ok(apexOppData.opportunity.my_invitation);
});

test('8. Uninvited Vendor Proposal Submission Forbidden (403)', async () => {
  const loginRoyal = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-2' })
  });
  const royalToken = (await loginRoyal.json()).token;

  const submitRes = await fetch(`${baseUrl}/proposals/opportunity/opp-2026-005`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${royalToken}`
    },
    body: JSON.stringify({
      quote_amount: 550000,
      delivery_timeline: '3 weeks',
      proposal_summary: 'Royal Feast uninvited bid attempt'
    })
  });

  assert.strictEqual(submitRes.status, 403, 'Uninvited vendor proposal submission must be rejected with 403');
});

test('9. Invited Tenders Endpoint for Vendors', async () => {
  const loginApex = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-1' })
  });
  const apexToken = (await loginApex.json()).token;

  const res = await fetch(`${baseUrl}/opportunities/invited`, {
    headers: { Authorization: `Bearer ${apexToken}` }
  });
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.opportunities));
  const hasZenithPrivate = data.opportunities.some(o => o.id === 'opp-2026-005');
  assert.strictEqual(hasZenithPrivate, true, 'Apex Audio must see opp-2026-005 in their invited opportunities feed');
});

test('10. Institution Tender Invitation Lifecycle (Invite & Revoke)', async () => {
  const loginZenith = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-buyer-2' })
  });
  const zenithToken = (await loginZenith.json()).token;

  const listInvRes = await fetch(`${baseUrl}/opportunities/opp-2026-005/invitations`, {
    headers: { Authorization: `Bearer ${zenithToken}` }
  });
  assert.strictEqual(listInvRes.status, 200);

  const inviteRes = await fetch(`${baseUrl}/opportunities/opp-2026-005/invitations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${zenithToken}`
    },
    body: JSON.stringify({
      vendor_email: 'orders@royalfeast.in',
      vendor_organisation_id: 'org-royal',
      notes: 'Invited for boardroom executive banquet integration'
    })
  });
  assert.strictEqual(inviteRes.status, 201);
  const newInvData = await inviteRes.json();
  const invitationId = newInvData.invitation.id;
  createdTestInvIds.push(invitationId);

  const loginRoyal = await fetch(`${baseUrl}/auth/switch-demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'usr-vendor-2' })
  });
  const royalToken = (await loginRoyal.json()).token;

  const royalAccessAfterRes = await fetch(`${baseUrl}/opportunities/opp-2026-005`, {
    headers: { Authorization: `Bearer ${royalToken}` }
  });
  assert.strictEqual(royalAccessAfterRes.status, 200, 'Royal Feast must now be granted access to private tender');

  const revokeRes = await fetch(`${baseUrl}/opportunities/opp-2026-005/invitations/${invitationId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${zenithToken}` }
  });
  assert.strictEqual(revokeRes.status, 200);

  const royalAccessRevokedRes = await fetch(`${baseUrl}/opportunities/opp-2026-005`, {
    headers: { Authorization: `Bearer ${royalToken}` }
  });
  assert.strictEqual(royalAccessRevokedRes.status, 403, 'Royal Feast must be blocked after invitation revocation');
});

test('11. PostgreSQL Registration, Password Hashing, Login & Tender Persistence', async () => {
  const uniqueEmail = `qa-buyer-${Date.now()}@vistaro-qa.local`;
  const testPassword = 'QaTestPassword!2026';

  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'QA Procurement Officer',
      email: uniqueEmail,
      password: testPassword,
      role: 'institution',
      organisationName: 'QA Test Institute',
      organisationType: 'University / Educational Institution',
      phone: '+91 99999 00000'
    })
  });
  assert.strictEqual(regRes.status, 201);
  const regData = await regRes.json();
  assert.ok(regData.token);
  assert.strictEqual(regData.user.role, 'institution');
  createdTestUserIds.push(regData.user.id);
  if (regData.user.organisation_id) createdTestOrgIds.push(regData.user.organisation_id);

  // Verify user exists directly in PostgreSQL with hashed password
  const dbUser = await prisma.user.findUnique({ where: { id: regData.user.id } });
  assert.ok(dbUser);
  assert.notStrictEqual(dbUser.passwordHash, testPassword);

  // Login with registered credentials
  const loginRes = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: uniqueEmail, password: testPassword })
  });
  assert.strictEqual(loginRes.status, 200);
  const loginData = await loginRes.json();
  assert.ok(loginData.token);

  // Create a public tender and verify it persists in PostgreSQL
  const createOppRes = await fetch(`${baseUrl}/opportunities`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`
    },
    body: JSON.stringify({
      title: 'QA PostgreSQL Persistence Verification Tender',
      category: 'AV, Sound & Stage Lighting',
      type: 'rfq',
      scope: 'End-to-end verification that tender creation writes to PostgreSQL and is retrievable.',
      location: 'Greater Noida',
      budget_min: 100000,
      budget_max: 250000,
      submission_deadline: new Date(Date.now() + 14 * 86400000).toISOString(),
      visibility: 'PUBLIC'
    })
  });
  assert.strictEqual(createOppRes.status, 201);
  const createdOppData = await createOppRes.json();
  createdTestOppIds.push(createdOppData.opportunity.id);

  const dbOpp = await prisma.opportunity.findUnique({ where: { id: createdOppData.opportunity.id } });
  assert.ok(dbOpp);
  assert.strictEqual(dbOpp.title, 'QA PostgreSQL Persistence Verification Tender');

  // Verify public retrieval via API
  const getRes = await fetch(`${baseUrl}/opportunities/${createdOppData.opportunity.id}`);
  assert.strictEqual(getRes.status, 200);
});

test('12. Vendor Registration, Duplicate Email 409, Sign-In, and Multi-Org Vendor Addition', async () => {
  const vendorEmail = `qa-vendor-${Date.now()}@vistaro-qa.local`;
  const vendorPass = 'VendorQa!2026';

  // 1. Register genuinely new vendor
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'QA Vendor Lead',
      email: vendorEmail,
      password: vendorPass,
      role: 'vendor',
      organisationName: 'QA Acoustic Systems',
      organisationType: 'AV & Sound Systems',
      phone: '+91 98111 22334'
    })
  });
  assert.strictEqual(regRes.status, 201);
  const regData = await regRes.json();
  assert.strictEqual(regData.user.role, 'vendor');
  assert.ok(regData.user.organisation_id);
  createdTestUserIds.push(regData.user.id);
  createdTestOrgIds.push(regData.user.organisation_id);

  // Verify VendorProfile persisted in PostgreSQL
  const dbVendorProfile = await prisma.vendorProfile.findUnique({
    where: { orgId: regData.user.organisation_id }
  });
  assert.ok(dbVendorProfile);
  assert.strictEqual(dbVendorProfile.businessName, 'QA Acoustic Systems');

  // 2. Duplicate registration attempt with existing email -> HTTP 409 Conflict (never 500)
  const dupRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'QA Vendor Lead',
      email: vendorEmail,
      password: vendorPass,
      role: 'vendor',
      organisationName: 'Another Acoustic Co',
      organisationType: 'AV & Sound Systems'
    })
  });
  assert.strictEqual(dupRes.status, 409);
  const dupData = await dupRes.json();
  assert.strictEqual(dupData.code, 'EMAIL_ALREADY_EXISTS');

  // 3. Existing user signs in
  const loginRes = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: vendorEmail, password: vendorPass })
  });
  assert.strictEqual(loginRes.status, 200);
  const loginData = await loginRes.json();

  // 4. Existing authenticated user adds an additional vendor organisation
  const addOrgRes = await fetch(`${baseUrl}/auth/organisations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`
    },
    body: JSON.stringify({
      organisationName: 'QA Lighting Studio',
      role: 'vendor',
      organisationType: 'Stage & Concert Lighting'
    })
  });
  assert.strictEqual(addOrgRes.status, 201);
  const addOrgData = await addOrgRes.json();
  assert.strictEqual(addOrgData.user.memberships.length, 2);
  createdTestOrgIds.push(addOrgData.user.organisation_id);

  const dbSecondProfile = await prisma.vendorProfile.findUnique({
    where: { orgId: addOrgData.user.organisation_id }
  });
  assert.ok(dbSecondProfile);
  assert.strictEqual(dbSecondProfile.businessName, 'QA Lighting Studio');
});
