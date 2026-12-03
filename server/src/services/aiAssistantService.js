import { prisma } from '../db/prisma.js';

export class ContextualAIAssistantService {
  static async handleUserQuery(user, query, currentContext = {}) {
    const q = query.trim().toLowerCase();
    const userRole = user.role;
    const userOrgId = user.organisation_id;

    const [savedOpps, myProposals, myOrgOpportunities, myServiceRequests, myTasks] = await Promise.all([
      prisma.savedOpportunity.findMany({
        where: { userId: user.id },
        include: { opp: true }
      }),
      userRole === 'vendor' && userOrgId
        ? prisma.proposal.findMany({ where: { vendorOrganisationId: userOrgId }, include: { opportunity: true } })
        : Promise.resolve([]),
      userRole === 'institution' && userOrgId
        ? prisma.opportunity.findMany({ where: { orgId: userOrgId } })
        : Promise.resolve([]),
      userRole === 'admin'
        ? prisma.serviceRequest.findMany()
        : prisma.serviceRequest.findMany({ where: { customerUserId: user.id } }),
      prisma.task.findMany({ where: { userId: user.id, status: { not: 'completed' } } })
    ]);

    const myOrgOppIds = myOrgOpportunities.map(o => o.id);
    const pendingInstitutionProposals = userRole === 'institution' && myOrgOppIds.length > 0
      ? await prisma.proposal.findMany({ where: { opportunityId: { in: myOrgOppIds } } })
      : [];

    const references = [];
    const suggested_actions = [];
    let reply = '';
    let category = 'general';

    if (q.includes('what should i do next') || q.includes('next action') || q.includes('what next') || q.includes('recommend next')) {
      category = 'next_steps';

      if (userRole === 'vendor') {
        const clarificationNeeded = myProposals.find(p => p.status === 'clarification_required');
        const urgentTask = myTasks.find(t => t.priority === 'urgent');

        if (clarificationNeeded) {
          const opp = clarificationNeeded.opportunity;
          reply = `**Immediate Action Required:** The buyer for **"${opp?.title || 'your proposal'}"** has requested a clarification regarding your bid submission. Responding promptly will keep your bid in consideration for shortlisting.`;
          references.push({
            id: clarificationNeeded.id,
            title: `Proposal for ${opp?.title}`,
            type: 'proposal',
            link: `/proposals/${clarificationNeeded.id}`
          });
          suggested_actions.push({ label: 'Review Clarification & Reply', link: `/proposals/${clarificationNeeded.id}` });
        } else if (urgentTask) {
          reply = `Your highest priority task right now is **"${urgentTask.title}"** (Due: ${new Date(urgentTask.dueDate).toLocaleDateString()}).`;
          references.push({ id: urgentTask.id, title: urgentTask.title, type: 'task', link: '/tasks' });
          suggested_actions.push({ label: 'View Incomplete Tasks', link: '/tasks' });
        } else if (savedOpps.length > 0) {
          const firstSaved = savedOpps[0].opp;
          reply = `You have saved **"${firstSaved?.title}"**. Check your readiness checklist to verify technical compliance and submit your proposal before the deadline.`;
          references.push({ id: firstSaved.id, title: firstSaved.title, type: 'opportunity', link: `/opportunities/${firstSaved.id}` });
          suggested_actions.push({ label: 'Open Readiness Checklist', link: `/opportunities/${firstSaved.id}` });
        } else {
          reply = `You are caught up on pending items! Next, explore new tender and RFQ opportunities on the marketplace matching your registered categories.`;
          suggested_actions.push({ label: 'Browse Matching Opportunities', link: '/opportunities' });
        }
      } else if (userRole === 'institution') {
        const unreviewed = pendingInstitutionProposals.filter(p => p.status === 'submitted');
        if (unreviewed.length > 0) {
          reply = `You have **${unreviewed.length} pending proposal submission(s)** awaiting criterion evaluation across your published listings. Reviewing them will allow you to generate shortlists or request necessary clarifications.`;
          references.push({
            id: unreviewed[0].id,
            title: `Submission from ${unreviewed[0].vendorName}`,
            type: 'proposal',
            link: `/opportunities/${unreviewed[0].opportunityId}/proposals`
          });
          suggested_actions.push({
            label: 'Open Submissions Inbox',
            link: `/opportunities/${unreviewed[0].opportunityId}/proposals`
          });
        } else {
          reply = `All submitted proposals for your listings have been reviewed. You can create a new tender or RFQ to source suppliers for your upcoming events.`;
          suggested_actions.push({ label: 'Publish New Opportunity', link: '/opportunities/create' });
        }
      } else if (userRole === 'service_customer') {
        const pendingQuote = myServiceRequests.find(r => r.status === 'quote_sent');
        if (pendingQuote) {
          reply = `Vistaro has prepared an official quote for your **"${pendingQuote.serviceType}"** request. Please review the scope, deliverables, and pricing to confirm the booking.`;
          references.push({ id: pendingQuote.id, title: pendingQuote.serviceType, type: 'service_request', link: `/services/requests/${pendingQuote.id}` });
          suggested_actions.push({ label: 'Review Official Quote', link: `/services/requests/${pendingQuote.id}` });
        } else {
          reply = `You can explore Vistaro's delivery services: Paid Promotion, Video Shoot & Editing, or Turnkey Event Planning for your upcoming campus initiatives.`;
          suggested_actions.push({ label: 'Explore Services & Promotions', link: '/services' });
        }
      } else {
        reply = `Welcome to Vistaro! You can explore public opportunities, search verified vendor profiles, or submit a request for video and promotion services.`;
        suggested_actions.push({ label: 'Explore Opportunities', link: '/opportunities' });
      }
    } else if (q.includes('closes soon') || q.includes('deadline') || q.includes('saved opportunities') || q.includes('expiring')) {
      category = 'deadlines';

      if (savedOpps.length === 0) {
        reply = `You currently do not have any saved opportunities in your personal watchlist. You can bookmark relevant tenders from the Opportunity Marketplace to track their countdowns here.`;
        suggested_actions.push({ label: 'Browse Marketplace', link: '/opportunities' });
      } else {
        const items = savedOpps
          .map(s => s.opp)
          .filter(Boolean)
          .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));

        const upcoming = items[0];
        const deadlineDate = new Date(upcoming.deadline);
        const daysLeft = Math.ceil((deadlineDate - new Date()) / (1000 * 60 * 60 * 24));

        reply = `Your soonest closing saved opportunity is **"${upcoming.title}"** closing on **${deadlineDate.toLocaleDateString()}** (~${daysLeft} days remaining).`;
        references.push({ id: upcoming.id, title: upcoming.title, type: 'opportunity', link: `/opportunities/${upcoming.id}` });
        suggested_actions.push({ label: 'Prepare Proposal', link: `/opportunities/${upcoming.id}` });
      }
    } else if (q.includes('missing from my proposal') || q.includes('readiness') || q.includes('proposal checklist')) {
      category = 'readiness';

      if (userRole !== 'vendor' || !userOrgId) {
        reply = `Proposal readiness assessments are available for registered vendor profiles to compare company credentials against buyer requirements.`;
      } else {
        const assessment = await prisma.readinessAssessment.findFirst({
          where: { vendorOrganisationId: userOrgId }
        });

        if (assessment && Array.isArray(assessment.checklistItems)) {
          const missing = assessment.checklistItems.filter(i => i.status === 'missing_evidence' || i.status === 'needs_verification');
          const opp = await prisma.opportunity.findUnique({ where: { id: assessment.opportunityId } });

          if (missing.length > 0) {
            reply = `For **"${opp?.title || 'your target opportunity'}"**, your readiness score is **${assessment.overallReadinessPct}%**. The following item(s) require verification or supporting evidence:\n` +
              missing.map(m => `• **${m.title}** (${m.status.replace('_', ' ')})`).join('\n');
            references.push({ id: assessment.opportunityId, title: opp?.title || 'Opportunity', type: 'readiness', link: `/opportunities/${assessment.opportunityId}` });
            suggested_actions.push({ label: 'Update Readiness Checklist', link: `/opportunities/${assessment.opportunityId}` });
          } else {
            reply = `All checklist requirements for **"${opp?.title || 'your proposal'}"** are marked as Ready (100% compliance). You are prepared for final submission!`;
            suggested_actions.push({ label: 'Proceed to Submission', link: `/opportunities/${assessment.opportunityId}` });
          }
        } else {
          reply = `You have not yet started a readiness assessment on an opportunity. Open any opportunity detail page and click the "Readiness Checklist" tab to benchmark your documents.`;
          suggested_actions.push({ label: 'Browse Opportunities', link: '/opportunities' });
        }
      }
    } else if (q.includes('clarification') || q.includes('buyer asked')) {
      category = 'clarification';

      if (userRole === 'vendor') {
        const withClarifications = myProposals.filter(p =>
          Array.isArray(p.clarificationThreads) && p.clarificationThreads.length > 0
        );

        if (withClarifications.length === 0) {
          reply = `No active clarification requests found on your submitted proposals. All bids are either under review or in standard workflow.`;
        } else {
          const target = withClarifications[0];
          const opp = target.opportunity;
          const latestThread = target.clarificationThreads[target.clarificationThreads.length - 1];

          reply = `Yes. For opportunity **"${opp?.title || 'Listing'}"**, the buyer noted: *"${latestThread.message}"*. Please submit your reply directly on the proposal screen.`;
          references.push({ id: target.id, title: `Proposal for ${opp?.title}`, type: 'proposal', link: `/proposals/${target.id}` });
          suggested_actions.push({ label: 'Open Clarification Thread', link: `/proposals/${target.id}` });
        }
      } else {
        reply = `As an institution buyer, you can request clarification on any submitted proposal directly from the Submissions Comparison view.`;
        suggested_actions.push({ label: 'View My Listings', link: '/dashboard' });
      }
    } else if (q.includes('how do i publish') || q.includes('publish an opportunity') || q.includes('create tender') || q.includes('post rfp')) {
      category = 'navigation';

      if (userRole === 'institution' || userRole === 'admin') {
        reply = `To publish a procurement need:\n1. Click **"Publish Opportunity"** in the navigation bar.\n2. Complete the structured wizard: Title, Category, Scope, Quantities, Budget, and Submission Deadline.\n3. Add mandatory technical criteria and upload rider/spec PDFs.\n4. Click **"Publish Listing"** to make it publicly discoverable to verified vendors.`;
        suggested_actions.push({ label: 'Go to Opportunity Wizard', link: '/opportunities/create' });
      } else {
        reply = `Publishing tenders and RFPs requires an **Institution / Buyer** account. You are currently logged in as a **${userRole}**. Switch or register as an Institution to create listings.`;
      }
    } else if (q.includes('service') || q.includes('video shoot') || q.includes('promotion') || q.includes('event planner')) {
      category = 'services';

      if (myServiceRequests.length > 0) {
        const sr = myServiceRequests[0];
        reply = `Your service request for **"${sr.serviceType}"** is currently in **${sr.status.replace('_', ' ').toUpperCase()}** status. ${sr.status === 'quote_sent' ? 'An official quote has been issued for your review.' : 'The Vistaro operations team is reviewing your brief.'}`;
        references.push({ id: sr.id, title: sr.serviceType, type: 'service_request', link: `/services/requests/${sr.id}` });
        suggested_actions.push({ label: 'View Service Details', link: `/services/requests/${sr.id}` });
      } else {
        reply = `Vistaro offers 3 managed services delivered with our on-the-ground team:\n1. **Paid Promotion**: Multi-campus student activations.\n2. **Promotional Video Shoot & Editing**: 4K cinematic reels & festival aftermovies.\n3. **Event Planning & Ground Execution**: Turnkey run-of-show and stage direction.`;
        suggested_actions.push({ label: 'Request a Service', link: '/services' });
      }
    } else {
      category = 'general';
      reply = `I am your Vistaro contextual assistant. I can help guide your workspace actions, check deadlines on saved tenders, monitor proposal readiness, review clarification queries, or track service requests.\n\nAsk me:\n• *"What should I do next?"*\n• *"Which of my saved opportunities closes soon?"*\n• *"What is missing from my proposal?"*\n• *"Has the buyer asked for clarification?"*\n• *"How do I request a promotional video shoot?"*`;
      suggested_actions.push({ label: 'View Dashboard', link: '/dashboard' });
    }

    return {
      reply,
      category,
      references,
      suggested_actions,
      timestamp: new Date().toISOString()
    };
  }
}
