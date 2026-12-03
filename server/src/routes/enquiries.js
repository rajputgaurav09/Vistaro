import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, logAudit } from '../middleware/auth.js';
import { mapEnquiry } from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/enquiries
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const whereClause = req.user.role === 'admin'
      ? {}
      : {
          OR: [
            { senderUserId: req.user.id },
            ...(req.user.organisation_id ? [
              { senderOrganisationId: req.user.organisation_id },
              { vendorOrganisationId: req.user.organisation_id }
            ] : [])
          ]
        };

    const enquiries = await prisma.vendorEnquiry.findMany({
      where: whereClause,
      include: { vendorOrganisation: true },
      orderBy: { createdAt: 'desc' }
    });

    const senderOrgIds = [...new Set(enquiries.map(e => e.senderOrganisationId).filter(id => id && id !== 'individual'))];
    const senderOrgs = senderOrgIds.length
      ? await prisma.organisation.findMany({ where: { id: { in: senderOrgIds } } })
      : [];
    const senderOrgMap = new Map(senderOrgs.map(o => [o.id, o]));

    const enriched = enquiries.map(e => mapEnquiry(e, senderOrgMap.get(e.senderOrganisationId) || null));
    res.json({ enquiries: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/enquiries/:id
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    const enquiry = await prisma.vendorEnquiry.findUnique({
      where: { id: req.params.id },
      include: { vendorOrganisation: true }
    });
    if (!enquiry) return res.status(404).json({ error: 'Enquiry not found' });

    const isSender = enquiry.senderUserId === req.user.id ||
      (req.user.organisation_id && enquiry.senderOrganisationId === req.user.organisation_id);
    const isRecipient = req.user.organisation_id && enquiry.vendorOrganisationId === req.user.organisation_id;
    const isAdmin = req.user.role === 'admin';

    if (!isSender && !isRecipient && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized to view this enquiry' });
    }

    const senderOrg = enquiry.senderOrganisationId && enquiry.senderOrganisationId !== 'individual'
      ? await prisma.organisation.findUnique({ where: { id: enquiry.senderOrganisationId } })
      : null;

    res.json({ enquiry: mapEnquiry(enquiry, senderOrg) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/enquiries/vendor/:vendorOrgId
router.post('/vendor/:vendorOrgId', authenticateToken, async (req, res, next) => {
  try {
    const { subject, message, requirements, budget_range, needed_by } = req.body;
    const vendorOrgId = req.params.vendorOrgId;

    const vendorOrg = await prisma.organisation.findUnique({ where: { id: vendorOrgId } });
    if (!vendorOrg) {
      return res.status(404).json({ error: 'Vendor organisation not found' });
    }

    if (!subject || !message) {
      return res.status(400).json({ error: 'Subject and message are required' });
    }

    const senderOrg = req.user.organisation_id
      ? await prisma.organisation.findUnique({ where: { id: req.user.organisation_id } })
      : null;

    const newEnquiry = await prisma.vendorEnquiry.create({
      data: {
        senderOrganisationId: req.user.organisation_id || 'individual',
        senderUserId: req.user.id,
        senderName: `${req.user.name} (${senderOrg ? senderOrg.name : 'Direct Buyer'})`,
        vendorOrganisationId: vendorOrgId,
        subject,
        message,
        requirements: requirements || '',
        budgetRange: budget_range || '',
        neededBy: needed_by || '',
        status: 'open',
        responses: []
      }
    });

    const vendorUsers = await prisma.user.findMany({ where: { organisationId: vendorOrgId } });
    if (vendorUsers.length > 0) {
      await prisma.notification.createMany({
        data: vendorUsers.map(vu => ({
          userId: vu.id,
          title: 'New Buyer Enquiry Received',
          message: `${req.user.name} sent an enquiry: "${subject}"`,
          type: 'enquiry',
          read: false,
          link: `/enquiries/${newEnquiry.id}`
        }))
      });
    }

    await logAudit(req.user.id, req.user.name, 'VENDOR_ENQUIRY_SENT', 'vendor_enquiry', newEnquiry.id, { vendorOrgId, subject });

    res.status(201).json({ message: 'Enquiry sent to vendor successfully', enquiry: mapEnquiry(newEnquiry) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/enquiries/:id/reply
router.post('/:id/reply', authenticateToken, async (req, res, next) => {
  try {
    const enquiry = await prisma.vendorEnquiry.findUnique({ where: { id: req.params.id } });
    if (!enquiry) return res.status(404).json({ error: 'Enquiry not found' });

    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Message cannot be empty' });

    const isSender = enquiry.senderUserId === req.user.id ||
      (req.user.organisation_id && enquiry.senderOrganisationId === req.user.organisation_id);
    const isRecipient = req.user.organisation_id && enquiry.vendorOrganisationId === req.user.organisation_id;
    const isAdmin = req.user.role === 'admin';

    if (!isSender && !isRecipient && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized to reply to this enquiry' });
    }

    const responses = Array.isArray(enquiry.responses) ? [...enquiry.responses] : [];
    responses.push({
      id: `reply-${Date.now()}`,
      sender_id: req.user.id,
      sender_name: req.user.name,
      message,
      created_at: new Date().toISOString()
    });

    const updated = await prisma.vendorEnquiry.update({
      where: { id: enquiry.id },
      data: {
        responses,
        status: isRecipient ? 'replied' : enquiry.status
      }
    });

    if (!isSender && enquiry.senderUserId) {
      await prisma.notification.create({
        data: {
          userId: enquiry.senderUserId,
          title: 'Reply on your Enquiry',
          message: `${req.user.name} replied to "${enquiry.subject}"`,
          type: 'enquiry',
          read: false,
          link: `/enquiries/${enquiry.id}`
        }
      });
    }

    res.json({ message: 'Reply sent', enquiry: mapEnquiry(updated) });
  } catch (err) {
    next(err);
  }
});

export default router;
