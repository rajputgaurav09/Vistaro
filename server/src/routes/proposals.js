import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, requireRole, logAudit } from '../middleware/auth.js';
import {
  mapEvaluation,
  mapOpportunity,
  mapOrganisation,
  mapProposal,
  mapVendorProfile,
  toOppStatusEnum
} from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/proposals/mine - Vendor sees all their own proposals
router.get('/mine', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const proposals = await prisma.proposal.findMany({
      where: { vendorOrganisationId: req.user.organisation_id },
      include: {
        opportunity: { include: { org: true } }
      },
      orderBy: { submittedAt: 'desc' }
    });

    const enriched = proposals.map(p =>
      mapProposal(p, {
        opportunity: mapOpportunity(p.opportunity)
      })
    );

    res.json({ proposals: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/proposals/opportunity/:oppId - Institution submission inbox
router.get('/opportunity/:oppId', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({
      where: { id: req.params.oppId },
      include: { org: true }
    });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Confidentiality violation: You are not authorized to view submissions for this listing.' });
    }

    const proposals = await prisma.proposal.findMany({
      where: { opportunityId: opp.id },
      include: {
        vendorOrganisation: { include: { vendorProfile: true } },
        evaluations: true
      },
      orderBy: { submittedAt: 'desc' }
    });

    const enriched = proposals.map(p =>
      mapProposal(p, {
        vendor_organisation: mapOrganisation(p.vendorOrganisation),
        vendor_profile: p.vendorOrganisation?.vendorProfile
          ? mapVendorProfile(p.vendorOrganisation.vendorProfile, p.vendorOrganisation)
          : null,
        evaluation: p.evaluations?.[0] ? mapEvaluation(p.evaluations[0]) : null
      })
    );

    res.json({ opportunity: mapOpportunity(opp), proposals: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/proposals/:id - Proposal detail with strict confidentiality
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    const proposal = await prisma.proposal.findUnique({
      where: { id: req.params.id },
      include: {
        opportunity: { include: { org: true } },
        vendorOrganisation: true,
        evaluations: true
      }
    });
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' });

    const opp = proposal.opportunity;
    const isVendorOwner = req.user.role === 'vendor' && proposal.vendorOrganisationId === req.user.organisation_id;
    const isInstitutionOwner = req.user.role === 'institution' && opp && opp.orgId === req.user.organisation_id;
    const isAdmin = req.user.role === 'admin';

    if (!isVendorOwner && !isInstitutionOwner && !isAdmin) {
      return res.status(403).json({
        error: 'Access denied: Competing vendor proposals and private evaluation details are strictly confidential.'
      });
    }

    const evaluation = proposal.evaluations?.[0] ? mapEvaluation(proposal.evaluations[0]) : null;

    res.json({
      proposal: mapProposal(proposal, {
        opportunity: mapOpportunity(opp),
        vendor_organisation: mapOrganisation(proposal.vendorOrganisation),
        evaluation: (isInstitutionOwner || isAdmin)
          ? evaluation
          : (evaluation ? { total_score: evaluation.total_score, status: evaluation.status } : null)
      })
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/proposals/opportunity/:oppId - Vendor submits proposal
router.post('/opportunity/:oppId', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.oppId } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (opp.status === 'CLOSED') {
      return res.status(400).json({ error: 'This opportunity is closed and is no longer accepting bids.' });
    }

    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Active vendor organisation is required to submit proposals.' });
    }

    if ((opp.visibility || 'PUBLIC') === 'PRIVATE') {
      const orConditions = [{ vendorOrganisationId: req.user.organisation_id }];
      if (req.user.email) {
        orConditions.push({ invitedEmail: { equals: req.user.email, mode: 'insensitive' } });
      }
      const isInvited = await prisma.tenderInvitation.findFirst({
        where: {
          opportunityId: opp.id,
          status: { not: 'REVOKED' },
          OR: orConditions
        }
      });
      if (!isInvited) {
        return res.status(403).json({
          error: 'Access denied: You are not invited to submit a proposal for this private tender.'
        });
      }
    }

    const existing = await prisma.proposal.findUnique({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id
        }
      }
    });
    if (existing) {
      return res.status(400).json({ error: 'Your organization has already submitted a proposal for this opportunity.', proposal: mapProposal(existing) });
    }

    const { quote_amount, delivery_timeline, proposal_summary, breakdown, readiness_score } = req.body;
    if (!quote_amount || !delivery_timeline || !proposal_summary) {
      return res.status(400).json({ error: 'Quote amount, delivery timeline, and proposal summary are required.' });
    }

    const vendorOrg = await prisma.organisation.findUnique({ where: { id: req.user.organisation_id } });

    const newProposal = await prisma.$transaction(async (tx) => {
      const created = await tx.proposal.create({
        data: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id,
          vendorUserId: req.user.id,
          vendorName: vendorOrg ? vendorOrg.name : req.user.name,
          quoteAmount: Number(quote_amount),
          currency: opp.currency || 'INR',
          deliveryTimeline: delivery_timeline,
          proposalSummary: proposal_summary,
          breakdown: breakdown || [],
          status: 'submitted',
          readinessScore: Number(readiness_score) || 90,
          clarificationThreads: [],
          institutionNotes: '',
          submittedAt: new Date()
        }
      });

      await tx.opportunity.update({
        where: { id: opp.id },
        data: { proposalsCount: { increment: 1 } }
      });

      return created;
    });

    const institutionMembers = await prisma.user.findMany({ where: { organisationId: opp.orgId } });
    if (institutionMembers.length > 0) {
      await prisma.notification.createMany({
        data: institutionMembers.map(instUser => ({
          userId: instUser.id,
          title: 'New Proposal Received',
          message: `${vendorOrg ? vendorOrg.name : 'A vendor'} submitted a proposal for '${opp.title}'`,
          type: 'proposal',
          read: false,
          link: `/opportunities/${opp.id}/proposals`
        }))
      });
    }

    await logAudit(req.user.id, req.user.name, 'PROPOSAL_SUBMITTED', 'proposal', newProposal.id, {
      opportunity_id: opp.id,
      quote_amount
    });

    res.status(201).json({ message: 'Proposal submitted successfully', proposal: mapProposal(newProposal) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/proposals/:id/clarification
router.post('/:id/clarification', authenticateToken, async (req, res, next) => {
  try {
    const proposal = await prisma.proposal.findUnique({
      where: { id: req.params.id },
      include: { opportunity: true }
    });
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' });

    const opp = proposal.opportunity;
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Message content is required' });

    const isVendorOwner = req.user.role === 'vendor' && proposal.vendorOrganisationId === req.user.organisation_id;
    const isInstitutionOwner = req.user.role === 'institution' && opp && opp.orgId === req.user.organisation_id;
    const isAdmin = req.user.role === 'admin';

    if (!isVendorOwner && !isInstitutionOwner && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized to communicate on this proposal' });
    }

    const threads = Array.isArray(proposal.clarificationThreads) ? [...proposal.clarificationThreads] : [];
    const senderType = isVendorOwner ? 'vendor' : 'institution';

    threads.push({
      id: `clar-${Date.now()}`,
      sender: senderType,
      sender_name: `${req.user.name} (${req.user.role === 'vendor' ? 'Vendor' : 'Institution'})`,
      message,
      created_at: new Date().toISOString(),
      replied: senderType === 'vendor'
    });

    const nextStatus = senderType === 'institution' ? 'clarification_required' : 'submitted';

    const updatedProposal = await prisma.proposal.update({
      where: { id: proposal.id },
      data: {
        clarificationThreads: threads,
        status: nextStatus
      }
    });

    if (senderType === 'institution') {
      await prisma.notification.create({
        data: {
          userId: proposal.vendorUserId,
          title: 'Clarification Requested by Buyer',
          message: `${req.user.name} asked for clarification on your proposal for '${opp.title}'`,
          type: 'clarification',
          read: false,
          link: `/proposals/${proposal.id}`
        }
      });

      await prisma.task.create({
        data: {
          userId: proposal.vendorUserId,
          title: `Respond to clarification on '${opp.title}'`,
          dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          status: 'todo',
          priority: 'urgent',
          relatedType: 'proposal',
          relatedId: proposal.id
        }
      });
    } else {
      const instUsers = await prisma.user.findMany({ where: { organisationId: opp.orgId } });
      if (instUsers.length > 0) {
        await prisma.notification.createMany({
          data: instUsers.map(iu => ({
            userId: iu.id,
            title: 'Clarification Answer Received',
            message: `${req.user.name} responded to your clarification for '${opp.title}'`,
            type: 'clarification',
            read: false,
            link: `/opportunities/${opp.id}/proposals`
          }))
        });
      }
    }

    await logAudit(req.user.id, req.user.name, 'PROPOSAL_CLARIFICATION_SENT', 'proposal', proposal.id, { senderType });

    res.json({ message: 'Clarification thread updated', proposal: mapProposal(updatedProposal) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/proposals/:id/evaluations
router.post('/:id/evaluations', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const proposal = await prisma.proposal.findUnique({
      where: { id: req.params.id },
      include: { opportunity: true }
    });
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' });

    const opp = proposal.opportunity;
    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to evaluate this proposal' });
    }

    const { criteria_scores, notes, status } = req.body;
    const scores = Object.values(criteria_scores || {});
    const totalScore = scores.length ? (scores.reduce((a, b) => a + Number(b), 0) / scores.length) : 85;

    const existing = await prisma.evaluation.findFirst({ where: { proposalId: proposal.id } });
    let evaluation;
    if (existing) {
      evaluation = await prisma.evaluation.update({
        where: { id: existing.id },
        data: {
          criteriaScores: criteria_scores || {},
          totalScore,
          notes: notes || '',
          status: status || 'in_review',
          evaluatedAt: new Date()
        }
      });
    } else {
      evaluation = await prisma.evaluation.create({
        data: {
          proposalId: proposal.id,
          reviewerUserId: req.user.id,
          criteriaScores: criteria_scores || {},
          totalScore,
          notes: notes || '',
          status: status || 'in_review',
          evaluatedAt: new Date()
        }
      });
    }

    if (notes) {
      await prisma.proposal.update({
        where: { id: proposal.id },
        data: { institutionNotes: notes }
      });
    }

    await logAudit(req.user.id, req.user.name, 'PROPOSAL_EVALUATED', 'evaluation', evaluation.id, { total_score: totalScore });

    res.json({ message: 'Evaluation saved successfully', evaluation: mapEvaluation(evaluation) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/proposals/:id/decision
router.post('/:id/decision', authenticateToken, requireRole(['institution', 'admin']), async (req, res, next) => {
  try {
    const proposal = await prisma.proposal.findUnique({
      where: { id: req.params.id },
      include: { opportunity: true }
    });
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' });

    const opp = proposal.opportunity;
    if (req.user.role !== 'admin' && opp.orgId !== req.user.organisation_id) {
      return res.status(403).json({ error: 'Unauthorized to record award decisions' });
    }

    const { decision, reason } = req.body;
    if (!['shortlisted', 'awarded', 'not_selected'].includes(decision)) {
      return res.status(400).json({ error: 'Valid decisions are: shortlisted, awarded, not_selected' });
    }

    const updatedProposal = await prisma.proposal.update({
      where: { id: proposal.id },
      data: {
        status: decision,
        decisionReason: reason || ''
      }
    });

    if (decision === 'awarded') {
      await prisma.opportunity.update({
        where: { id: opp.id },
        data: { status: toOppStatusEnum('awarded') }
      });

      const otherProposals = await prisma.proposal.findMany({
        where: { opportunityId: opp.id, id: { not: proposal.id } }
      });

      if (otherProposals.length > 0) {
        await prisma.proposal.updateMany({
          where: { opportunityId: opp.id, id: { not: proposal.id } },
          data: { status: 'not_selected' }
        });

        await prisma.notification.createMany({
          data: otherProposals.map(p => ({
            userId: p.vendorUserId,
            title: 'Opportunity Award Decision',
            message: `Evaluation concluded for '${opp.title}'. Another vendor was selected. Thank you for your bid.`,
            type: 'status_change',
            read: false,
            link: `/proposals/${p.id}`
          }))
        });
      }
    }

    await prisma.notification.create({
      data: {
        userId: proposal.vendorUserId,
        title: `Proposal Status: ${decision.toUpperCase()}`,
        message: `Your proposal for '${opp.title}' has been marked as ${decision.replace('_', ' ')}.`,
        type: 'status_change',
        read: false,
        link: `/proposals/${proposal.id}`
      }
    });

    await logAudit(req.user.id, req.user.name, 'PROPOSAL_DECISION_RECORDED', 'proposal', proposal.id, { decision, reason });

    res.json({ message: `Decision '${decision}' recorded successfully`, proposal: mapProposal(updatedProposal) });
  } catch (err) {
    next(err);
  }
});

export default router;
