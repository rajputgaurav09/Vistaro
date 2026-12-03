import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { mapOpportunity, mapReadiness, parseRequirements } from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/readiness/opportunity/:oppId
router.get('/opportunity/:oppId', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.oppId }, include: { org: true } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Vendor organisation context required' });
    }

    let assessment = await prisma.readinessAssessment.findUnique({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id
        }
      }
    });

    if (!assessment) {
      const vendorProfile = await prisma.vendorProfile.findUnique({
        where: { orgId: req.user.organisation_id }
      });

      const reqItems = parseRequirements(opp.requirements);
      const checklistItems = reqItems.map(reqItem => {
        let status = 'needs_verification';
        let notes = 'Review your documentation and verify readiness before bid submission.';

        if (vendorProfile) {
          if (reqItem.title.toLowerCase().includes('gst') && vendorProfile.verifiedStatus?.includes('Verified')) {
            status = 'ready';
            notes = 'GST and business credentials present in verified profile.';
          } else if (reqItem.title.toLowerCase().includes('experience') && vendorProfile.experienceYears >= 5) {
            status = 'ready';
            notes = `${vendorProfile.experienceYears} years experience registered in profile.`;
          }
        }

        return {
          req_id: reqItem.id,
          title: reqItem.title,
          mandatory: reqItem.mandatory,
          status,
          notes,
          evidence: ''
        };
      });

      const readyCount = checklistItems.filter(i => i.status === 'ready').length;
      const overallReadinessPct = checklistItems.length ? Math.round((readyCount / checklistItems.length) * 100) : 0;

      assessment = await prisma.readinessAssessment.create({
        data: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id,
          checklistItems,
          overallReadinessPct
        }
      });
    }

    res.json({ assessment: mapReadiness(assessment), opportunity: mapOpportunity(opp) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/readiness/opportunity/:oppId
router.post('/opportunity/:oppId', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.oppId } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Vendor organisation context required' });
    }

    const { checklist_items } = req.body;
    if (!checklist_items || !Array.isArray(checklist_items)) {
      return res.status(400).json({ error: 'checklist_items must be an array' });
    }

    const readyCount = checklist_items.filter(i => i.status === 'ready').length;
    const overallReadinessPct = checklist_items.length ? Math.round((readyCount / checklist_items.length) * 100) : 0;

    const assessment = await prisma.readinessAssessment.upsert({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id
        }
      },
      update: {
        checklistItems: checklist_items,
        overallReadinessPct
      },
      create: {
        opportunityId: opp.id,
        vendorOrganisationId: req.user.organisation_id,
        checklistItems: checklist_items,
        overallReadinessPct
      }
    });

    res.json({ message: 'Readiness checklist updated', assessment: mapReadiness(assessment) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/readiness/opportunity/:oppId/item - Update a single checklist item status
router.patch('/opportunity/:oppId/item', authenticateToken, requireRole(['vendor']), async (req, res, next) => {
  try {
    const opp = await prisma.opportunity.findUnique({ where: { id: req.params.oppId } });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    if (!req.user.organisation_id) {
      return res.status(400).json({ error: 'Vendor organisation context required' });
    }

    const { req_id, status, notes, evidence } = req.body;
    if (!req_id || !status) {
      return res.status(400).json({ error: 'req_id and status are required' });
    }

    let assessment = await prisma.readinessAssessment.findUnique({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id
        }
      }
    });

    const baseItems = assessment && Array.isArray(assessment.checklistItems)
      ? assessment.checklistItems
      : parseRequirements(opp.requirements).map(r => ({
          req_id: r.id,
          title: r.title,
          mandatory: r.mandatory,
          status: 'needs_verification',
          notes: '',
          evidence: ''
        }));

    const updatedItems = baseItems.map(item =>
      item.req_id === req_id
        ? {
            ...item,
            status,
            ...(notes !== undefined ? { notes } : {}),
            ...(evidence !== undefined ? { evidence } : {})
          }
        : item
    );

    const readyCount = updatedItems.filter(i => i.status === 'ready').length;
    const overallReadinessPct = updatedItems.length ? Math.round((readyCount / updatedItems.length) * 100) : 0;

    assessment = await prisma.readinessAssessment.upsert({
      where: {
        opportunityId_vendorOrganisationId: {
          opportunityId: opp.id,
          vendorOrganisationId: req.user.organisation_id
        }
      },
      update: { checklistItems: updatedItems, overallReadinessPct },
      create: {
        opportunityId: opp.id,
        vendorOrganisationId: req.user.organisation_id,
        checklistItems: updatedItems,
        overallReadinessPct
      }
    });

    res.json({ message: 'Readiness item updated', assessment: mapReadiness(assessment) });
  } catch (err) {
    next(err);
  }
});

export default router;
