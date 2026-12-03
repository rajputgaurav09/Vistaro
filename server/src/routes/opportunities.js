import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, optionalAuth, requireRole, logAudit } from '../middleware/auth.js';
import {
  mapInvitation,
  mapOpportunity,
  serializeRequirements,
  toOppStatusEnum,
  toOppTypeEnum
} from '../db/mappers.js';

const router = express.Router();

const isVendorInvited = async (oppId, user) => {
  if (!user || user.role !== 'vendor') return null;
  const orConditions = [];
  if (user.organisation_id) {
    orConditions.push({ vendorOrganisationId: user.organisation_id });
  }
  if (user.email) {
    orConditions.push({ invitedEmail: { equals: user.email, mode: 'insensitive' } });
  }
  if (orConditions.length === 0) return null;

  return prisma.tenderInvitation.findFirst({
    where: {
      opportunityId: oppId,
      status: { not: 'REVOKED' },
      OR: orConditions
    }
  });
};

// GET /api/v1/opportunities - Public discovery with search, filters & privacy enforcement
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { search, category, type, location, minBudget, maxBudget, status, personalized, visibility } = req.query;

    const allRows = await prisma.opportunity.findMany({
      include: { org: true },
      orderBy: { publishDate: 'desc' }
    });

    let opportunities = allRows;

    // Filter by status
    if (status) {
      if (status !== 'all') {
        opportunities = opportunities.filter(o => o.status.toLowerCase() === status.toLowerCase());
      }
    } else if (!req.user || req.user.role === 'vendor' || req.user.role === 'public_visitor') {
      opportunities = opportunities.filter(o => o.status === 'PUBLISHED');
    }

    // Filter by privacy & permissions
    if (!req.user) {
      opportunities = opportunities.filter(o => (o.visibility || 'PUBLIC') !== 'PRIVATE');
    } else if (req.user.role === 'admin') {
      // Admins see all
    } else if (req.user.role === 'institution') {
      opportunities = opportunities.filter(o =>
        (o.visibility || 'PUBLIC') !== 'PRIVATE' || o.orgId === req.user.organisation_id
      );
    } else if (req.user.role === 'vendor') {
      const orConditions = [];
      if (req.user.organisation_id) {
        orConditions.push({ vendorOrganisationId: req.user.organisation_id });
      }
      if (req.user.email) {
        orConditions.push({ invitedEmail: { equals: req.user.email, mode: 'insensitive' } });
      }
      const myInvitations = orConditions.length
        ? await prisma.tenderInvitation.findMany({
            where: { status: { not: 'REVOKED' }, OR: orConditions }
          })
        : [];
      const invitedOppIds = new Set(myInvitations.map(i => i.opportunityId));
      opportunities = opportunities.filter(o =>
        (o.visibility || 'PUBLIC') !== 'PRIVATE' || invitedOppIds.has(o.id)
      );
    } else {
      opportunities = opportunities.filter(o => (o.visibility || 'PUBLIC') !== 'PRIVATE');
    }

    if (visibility && visibility !== 'all') {
      opportunities = opportunities.filter(o => (o.visibility || 'PUBLIC') === visibility);
    }

    if (search) {
      const q = search.toLowerCase();
      opportunities = opportunities.filter(o =>
        o.title.toLowerCase().includes(q) ||
        o.scope.toLowerCase().includes(q) ||
        (o.organisationName && o.organisationName.toLowerCase().includes(q)) ||
        (o.org?.name && o.org.name.toLowerCase().includes(q)) ||
        (o.location && o.location.toLowerCase().includes(q)) ||
        (o.category && o.category.toLowerCase().includes(q))
      );
    }

    if (category && category !== 'all') {
      opportunities = opportunities.filter(o => o.category.toLowerCase() === category.toLowerCase());
    }

    if (type && type !== 'all') {
      opportunities = opportunities.filter(o => o.type.toLowerCase() === type.toLowerCase());
    }

    if (location && location !== 'all') {
      const locLower = location.toLowerCase();
      opportunities = opportunities.filter(o => o.location && o.location.toLowerCase().includes(locLower));
    }

    if (minBudget) {
      opportunities = opportunities.filter(o => (o.budgetMax ?? 0) >= Number(minBudget));
    }
    if (maxBudget) {
      opportunities = opportunities.filter(o => (o.budgetMin ?? 0) <= Number(maxBudget));
    }

    let vendorProfile = null;
    const savedSet = new Set();
    const submittedSet = new Map();

    if (req.user) {
      const saved = await prisma.savedOpportunity.findMany({ where: { userId: req.user.id } });
      saved.forEach(s => savedSet.add(s.oppId));

      if (req.user.role === 'vendor' && req.user.organisation_id) {
        vendorProfile = await prisma.vendorProfile.findUnique({ where: { orgId: req.user.organisation_id } });
        const myProps = await prisma.proposal.findMany({ where: { vendorOrganisationId: req.user.organisation_id } });
        myProps.forEach(p => submittedSet.set(p.opportunityId, p.status));
      }
    }

    let enriched = opportunities.map(opp => {
      let relevanceReason = null;
      let matchScore = 0;

      if (vendorProfile) {
        const catMatch = vendorProfile.categories?.some(cat =>
          opp.category.toLowerCase().includes(cat.toLowerCase()) ||
          cat.toLowerCase().includes(opp.category.toLowerCase())
        );
        if (catMatch) {
          relevanceReason = `Direct match with your service category (${opp.category})`;
          matchScore += 60;
        }
        const areaMatch = vendorProfile.serviceAreas?.some(area =>
          opp.location.toLowerCase().includes(area.toLowerCase()) || area.toLowerCase().includes('ncr')
        );
        if (areaMatch) {
          relevanceReason = relevanceReason
            ? `${relevanceReason} & operating region`
            : `Matches your operating area (${opp.location})`;
          matchScore += 30;
        }
      }

      return mapOpportunity(opp, {
        is_saved: savedSet.has(opp.id),
        my_proposal_status: submittedSet.get(opp.id) || null,
        relevance_reason: relevanceReason,
        match_score: matchScore
      });
    });

    if (personalized === 'true' && vendorProfile) {
      enriched = enriched
        .filter(o => o.match_score > 0 || o.is_saved)
        .sort((a, b) => b.match_score - a.match_score);
    } else {
      enriched.sort((a, b) => new Date(b.publish_date) - new Date(a.publish_date));
    }

    res.json({ opportunities: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/opportunities/invited - Vendor view of all tenders they have been explicitly invited to
router.get('/invited', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const orConditions = [];
    if (req.user.organisation_id) {
      orConditions.push({ vendorOrganisationId: req.user.organisation_id });
    }
    if (req.user.email) {
      orConditions.push({ invitedEmail: { equals: req.user.email, mode: 'insensitive' } });
    }

    const invitations = orConditions.length
      ? await prisma.tenderInvitation.findMany({
          where: { status: { not: 'REVOKED' }, OR: orConditions },
          include: {
            opportunity: { include: { org: true } }
          },
          orderBy: { invitedAt: 'desc' }
        })
      : [];

    const myProps = req.user.organisation_id
      ? await prisma.proposal.findMany({ where: { vendorOrganisationId: req.user.organisation_id } })
      : [];
    const propStatusMap = new Map(myProps.map(p => [p.opportunityId, p.status]));

    const enriched = invitations
      .filter(inv => inv.opportunity)
      .map(inv =>
        mapOpportunity(inv.opportunity, {
          invitation: mapInvitation(inv),
          my_proposal_status: propStatusMap.get(inv.opportunityId) || null
        })
      );

    res.json({ opportunities: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/opportunities/meta/categories
router.get('/meta/categories', async (req, res, next) => {
  try {
    const categories = await prisma.opportunityCategory.findMany({ orderBy: { name: 'asc' } });
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/opportunities/:id - Opportunity detail page with strict privacy check
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({
      where: { id: req.params.id },
      include: { org: true }
    });
    if (!opp) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    const visibility = opp.visibility || 'PUBLIC';
    let vendorInvitation = null;

    if (visibility === 'PRIVATE') {
      if (!req.user) {
        return res.status(403).json({
          error: 'Access denied: This is a private tender accessible strictly by invitation.'
        });
      }

      const isAdmin = req.user.role === 'admin';
      const isOwner = req.user.role === 'institution' && opp.orgId === req.user.organisation_id;
      let hasInvitation = false;

      if (req.user.role === 'vendor') {
        vendorInvitation = await isVendorInvited(opp.id, req.user);
        if (vendorInvitation) hasInvitation = true;
      }

      if (!isAdmin && !isOwner && !hasInvitation) {
        return res.status(403).json({
          error: 'Access denied: You are not invited to participate in this private tender.'
        });
      }
    }

    let isSaved = false;
    let myProposal = null;
    let myInvitation = vendorInvitation ? mapInvitation(vendorInvitation) : null;

    if (req.user) {
      const saved = await prisma.savedOpportunity.findUnique({
        where: { userId_oppId: { userId: req.user.id, oppId: opp.id } }
      });
      isSaved = !!saved;

      if (req.user.role === 'vendor' && req.user.organisation_id) {
        const prop = await prisma.proposal.findUnique({
          where: {
            opportunityId_vendorOrganisationId: {
              opportunityId: opp.id,
              vendorOrganisationId: req.user.organisation_id
            }
          }
        });
        if (prop) {
          myProposal = {
            id: prop.id,
            opportunity_id: prop.opportunityId,
            vendor_organisation_id: prop.vendorOrganisationId,
            vendor_user_id: prop.vendorUserId,
            vendor_name: prop.vendorName,
            quote_amount: prop.quoteAmount,
            currency: prop.currency,
            delivery_timeline: prop.deliveryTimeline,
            proposal_summary: prop.proposalSummary,
            breakdown: prop.breakdown || [],
            status: prop.status,
            readiness_score: prop.readinessScore,
            clarification_threads: prop.clarificationThreads || [],
            submitted_at: prop.submittedAt?.toISOString()
          };
        }
        if (!myInvitation) {
          const inv = await isVendorInvited(opp.id, req.user);
          if (inv) myInvitation = mapInvitation(inv);
        }
      }
    }

    let invitations = [];
    if (req.user && (req.user.role === 'admin' || (req.user.role === 'institution' && opp.orgId === req.user.organisation_id))) {
      const invRows = await prisma.tenderInvitation.findMany({
        where: { opportunityId: opp.id },
        include: { vendorOrganisation: true },
        orderBy: { invitedAt: 'desc' }
      });
      invitations = invRows.map(mapInvitation);
    }

    res.json({
      opportunity: mapOpportunity(opp, {
        is_saved: isSaved,
        my_proposal: myProposal,
        my_invitation: myInvitation,
        invitations
      })
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/opportunities - Create opportunity (Institutions and Admins)
router.post('/', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const {
      title,
      category,
      type,
      scope,
      quantities,
      location,
      budget_min,
      budget_max,
      currency,
      is_budget_disclosed,
      submission_deadline,
      event_date,
      requirements,
      attachments,
      contact_details,
      visibility,
      initial_invitations,
      status
    } = req.body;

    if (!title || !category || !type || !scope || !location || !submission_deadline) {
      return res.status(400).json({ error: 'Missing mandatory fields: title, category, type, scope, location, and submission deadline are required' });
    }

    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Active institution organisation context is required to publish tenders.' });
    }

    const org = await prisma.organisation.findUnique({ where: { id: req.user.organisation_id } });
    const tenderVisibility = visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';

    const createdOpp = await prisma.opportunity.create({
      data: {
        orgId: req.user.organisation_id,
        organisationName: org ? org.name : req.user.name,
        title,
        category,
        type: toOppTypeEnum(type),
        scope,
        quantities: quantities || '',
        location,
        budgetMin: Number(budget_min) || 0,
        budgetMax: Number(budget_max) || 0,
        currency: currency || 'INR',
        isBudgetDisclosed: is_budget_disclosed ?? true,
        publishDate: new Date(),
        deadline: new Date(submission_deadline),
        eventDate: event_date || '',
        requirements: serializeRequirements(requirements),
        attachments: attachments || [],
        contactDetails: contact_details || `${req.user.name} | ${req.user.email}`,
        visibility: tenderVisibility,
        status: toOppStatusEnum(status || 'published'),
        proposalsCount: 0
      },
      include: { org: true }
    });

    if (Array.isArray(initial_invitations) && initial_invitations.length > 0) {
      for (const invitee of initial_invitations) {
        const email = (typeof invitee === 'string' ? invitee : (invitee.vendor_email || invitee.email || '')).trim().toLowerCase();
        const orgId = typeof invitee === 'object' ? (invitee.vendor_organisation_id || null) : null;

        if (email || orgId) {
          await prisma.tenderInvitation.create({
            data: {
              opportunityId: createdOpp.id,
              vendorOrganisationId: orgId,
              invitedEmail: email,
              status: 'INVITED'
            }
          });

          const vendorUser = await prisma.user.findFirst({
            where: {
              OR: [
                ...(email ? [{ email: { equals: email, mode: 'insensitive' } }] : []),
                ...(orgId ? [{ organisationId: orgId }] : [])
              ]
            }
          });

          if (vendorUser) {
            await prisma.notification.create({
              data: {
                userId: vendorUser.id,
                title: 'New Tender Invitation',
                message: `You have been invited by ${org ? org.name : 'an Institution'} to bid on '${title}'`,
                type: 'invitation',
                read: false,
                link: `/opportunities/${createdOpp.id}`
              }
            });
          }
        }
      }
    }

    await logAudit(req.user.id, req.user.name, 'OPPORTUNITY_CREATED', 'opportunity', createdOpp.id, {
      title,
      visibility: tenderVisibility
    });

    res.status(201).json({ message: 'Opportunity created successfully', opportunity: mapOpportunity(createdOpp) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/opportunities/:id/invitations
router.get('/:id/invitations', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id }, include: { org: true } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to view invitations for this opportunity.' });
    }

    const invRows = await prisma.tenderInvitation.findMany({
      where: { opportunityId: opp.id },
      include: { vendorOrganisation: { include: { vendorProfile: true } } },
      orderBy: { invitedAt: 'desc' }
    });

    const invitations = invRows.map(mapInvitation);
    res.json({ opportunity: mapOpportunity(opp), invitations, count: invitations.length });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/opportunities/:id/invitations
router.post('/:id/invitations', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to manage invitations for this opportunity.' });
    }

    const { vendor_email, vendor_organisation_id, notes } = req.body;
    if (!vendor_email && !vendor_organisation_id) {
      return res.status(400).json({ error: 'Vendor email or vendor organisation ID is required.' });
    }

    let targetOrgId = vendor_organisation_id || null;
    let targetEmail = (vendor_email || '').toLowerCase().trim();

    if (targetOrgId && !targetEmail) {
      const vendorUser = await prisma.user.findFirst({ where: { organisationId: targetOrgId } });
      if (vendorUser) targetEmail = vendorUser.email;
    } else if (!targetOrgId && targetEmail) {
      const vendorUser = await prisma.user.findFirst({
        where: { email: { equals: targetEmail, mode: 'insensitive' } }
      });
      if (vendorUser && vendorUser.organisationId) {
        targetOrgId = vendorUser.organisationId;
      }
    }

    const dupOr = [];
    if (targetOrgId) dupOr.push({ vendorOrganisationId: targetOrgId });
    if (targetEmail) dupOr.push({ invitedEmail: { equals: targetEmail, mode: 'insensitive' } });

    const existing = dupOr.length
      ? await prisma.tenderInvitation.findFirst({
          where: {
            opportunityId: opp.id,
            status: { not: 'REVOKED' },
            OR: dupOr
          }
        })
      : null;

    if (existing) {
      return res.status(400).json({ error: 'Vendor is already invited to this tender.', invitation: mapInvitation(existing) });
    }

    const invitation = await prisma.tenderInvitation.create({
      data: {
        opportunityId: opp.id,
        vendorOrganisationId: targetOrgId,
        invitedEmail: targetEmail,
        status: 'INVITED',
        notes: notes || ''
      },
      include: { vendorOrganisation: true }
    });

    const vendorUser = await prisma.user.findFirst({
      where: {
        OR: [
          ...(targetEmail ? [{ email: { equals: targetEmail, mode: 'insensitive' } }] : []),
          ...(targetOrgId ? [{ organisationId: targetOrgId }] : [])
        ]
      }
    });

    if (vendorUser) {
      await prisma.notification.create({
        data: {
          userId: vendorUser.id,
          title: 'Private Tender Invitation',
          message: `${opp.organisationName || 'An Institution'} has invited you to bid on '${opp.title}'`,
          type: 'invitation',
          read: false,
          link: `/opportunities/${opp.id}`
        }
      });
    }

    await logAudit(req.user.id, req.user.name, 'TENDER_INVITATION_CREATED', 'tender_invitation', invitation.id, {
      opportunity_id: opp.id,
      targetEmail,
      targetOrgId
    });

    res.status(201).json({
      message: 'Vendor successfully invited to tender',
      invitation: mapInvitation(invitation)
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/opportunities/:id/invitations/:invId
router.delete('/:id/invitations/:invId', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to manage invitations for this opportunity.' });
    }

    const inv = await prisma.tenderInvitation.findUnique({ where: { id: req.params.invId } });
    if (!inv || inv.opportunityId !== opp.id) {
      return res.status(404).json({ error: 'Invitation not found' });
    }

    await prisma.tenderInvitation.update({
      where: { id: inv.id },
      data: { status: 'REVOKED', revokedAt: new Date() }
    });

    await logAudit(req.user.id, req.user.name, 'TENDER_INVITATION_REVOKED', 'tender_invitation', inv.id, {
      opportunity_id: opp.id
    });

    res.json({ message: 'Invitation revoked successfully' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/opportunities/:id
router.patch('/:id', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'You do not have permission to modify this opportunity' });
    }

    const { title, category, type, scope, quantities, location, budget_min, budget_max, is_budget_disclosed, submission_deadline, event_date, requirements, attachments, contact_details, visibility, status } = req.body;
    const data = {};
    if (title !== undefined) data.title = title;
    if (category !== undefined) data.category = category;
    if (type !== undefined) data.type = toOppTypeEnum(type);
    if (scope !== undefined) data.scope = scope;
    if (quantities !== undefined) data.quantities = quantities;
    if (location !== undefined) data.location = location;
    if (budget_min !== undefined) data.budgetMin = Number(budget_min);
    if (budget_max !== undefined) data.budgetMax = Number(budget_max);
    if (is_budget_disclosed !== undefined) data.isBudgetDisclosed = Boolean(is_budget_disclosed);
    if (submission_deadline !== undefined) data.deadline = new Date(submission_deadline);
    if (event_date !== undefined) data.eventDate = event_date;
    if (requirements !== undefined) data.requirements = serializeRequirements(requirements);
    if (attachments !== undefined) data.attachments = attachments;
    if (contact_details !== undefined) data.contactDetails = contact_details;
    if (visibility !== undefined) data.visibility = visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
    if (status !== undefined) data.status = toOppStatusEnum(status);

    const updated = await prisma.opportunity.update({
      where: { id: opp.id },
      data,
      include: { org: true }
    });
    await logAudit(req.user.id, req.user.name, 'OPPORTUNITY_UPDATED', 'opportunity', opp.id, req.body);

    res.json({ message: 'Opportunity updated successfully', opportunity: mapOpportunity(updated) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/opportunities/:id/publish
router.post('/:id/publish', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to publish this opportunity' });
    }

    const updated = await prisma.opportunity.update({
      where: { id: opp.id },
      data: { status: 'PUBLISHED' },
      include: { org: true }
    });
    await logAudit(req.user.id, req.user.name, 'OPPORTUNITY_PUBLISHED', 'opportunity', opp.id);
    res.json({ message: 'Opportunity published successfully', opportunity: mapOpportunity(updated) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/opportunities/:id/close
router.post('/:id/close', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to close this opportunity' });
    }

    const updated = await prisma.opportunity.update({
      where: { id: opp.id },
      data: { status: 'CLOSED' },
      include: { org: true }
    });
    await logAudit(req.user.id, req.user.name, 'OPPORTUNITY_CLOSED', 'opportunity', opp.id);
    res.json({ message: 'Opportunity closed', opportunity: mapOpportunity(updated) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/opportunities/:id/save
router.post('/:id/save', authenticateToken, async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.id } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    const existing = await prisma.savedOpportunity.findUnique({
      where: { userId_oppId: { userId: req.user.id, oppId: opp.id } }
    });
    if (existing) {
      return res.json({
        message: 'Already saved',
        saved: { user_id: existing.userId, opportunity_id: existing.oppId, notes: existing.notes || '', saved_at: existing.createdAt }
      });
    }

    const saved = await prisma.savedOpportunity.create({
      data: {
        userId: req.user.id,
        oppId: opp.id,
        notes: req.body?.notes || ''
      }
    });

    res.status(201).json({
      message: 'Opportunity saved to your watchlist',
      saved: { user_id: saved.userId, opportunity_id: saved.oppId, notes: saved.notes || '', saved_at: saved.createdAt }
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/opportunities/:id/save
router.delete('/:id/save', authenticateToken, async (req, res, next) => {
  try {
    const existing = await prisma.savedOpportunity.findUnique({
      where: { userId_oppId: { userId: req.user.id, oppId: req.params.id } }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Saved record not found' });
    }

    await prisma.savedOpportunity.delete({
      where: { userId_oppId: { userId: req.user.id, oppId: req.params.id } }
    });
    res.json({ message: 'Opportunity removed from your saved list' });
  } catch (err) {
    next(err);
  }
});

export default router;
