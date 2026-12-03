import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, requireRole, logAudit } from '../middleware/auth.js';
import {
  mapServiceCatalog,
  mapServiceMilestone,
  mapServiceQuote,
  mapServiceRequest
} from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/services
router.get('/', async (req, res, next) => {
  try {
    const services = await prisma.serviceCatalog.findMany({ orderBy: { id: 'asc' } });
    res.json({ services: services.map(mapServiceCatalog) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/services/requests/mine
router.get('/requests/mine', authenticateToken, async (req, res, next) => {
  try {
    const requests = await prisma.serviceRequest.findMany({
      where: { customerUserId: req.user.id },
      include: { quote: true, milestones: true },
      orderBy: { createdAt: 'desc' }
    });

    const enriched = requests.map(mapServiceRequest);
    res.json({ requests: enriched, count: enriched.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/services/requests/:id
router.get('/requests/:id', authenticateToken, async (req, res, next) => {
  try {
    const request = await prisma.serviceRequest.findUnique({
      where: { id: req.params.id },
      include: { quote: true, milestones: true }
    });
    if (!request) return res.status(404).json({ error: 'Service request not found' });

    if (req.user.role !== 'admin' && request.customerUserId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to view this service request' });
    }

    res.json({ request: mapServiceRequest(request) });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/services/:slug
router.get('/:slug', async (req, res, next) => {
  try {
    const service = await prisma.serviceCatalog.findUnique({ where: { slug: req.params.slug } });
    if (!service) return res.status(404).json({ error: 'Service offering not found' });
    res.json({ service: mapServiceCatalog(service) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/services/requests
router.post('/requests', authenticateToken, async (req, res, next) => {
  try {
    const {
      service_slug,
      service_type,
      brief_details,
      target_audience,
      preferred_dates,
      location,
      budget_range,
      assets_link,
      contact_phone,
      additional_notes
    } = req.body;

    if (!service_slug || !brief_details) {
      return res.status(400).json({ error: 'Service selection and brief details are required.' });
    }

    const catalogItem = await prisma.serviceCatalog.findUnique({ where: { slug: service_slug } });

    const newRequest = await prisma.serviceRequest.create({
      data: {
        customerUserId: req.user.id,
        customerName: req.user.name,
        customerEmail: req.user.email,
        customerPhone: contact_phone || req.user.phone || '',
        serviceType: service_type || (catalogItem ? catalogItem.name : service_slug),
        serviceSlug: service_slug,
        briefDetails: brief_details,
        targetAudience: target_audience || '',
        preferredDates: preferred_dates || '',
        location: location || '',
        budgetRange: budget_range || 'Quote requested',
        assetsLink: assets_link || '',
        additionalNotes: additional_notes || '',
        status: 'submitted',
        assignedToUserId: null,
        assignedToName: 'Unassigned',
        adminNotes: ''
      }
    });

    const admins = await prisma.user.findMany({
      where: { OR: [{ role: 'ADMIN' }, { accountRole: 'admin' }] }
    });
    if (admins.length > 0) {
      await prisma.notification.createMany({
        data: admins.map(adm => ({
          userId: adm.id,
          title: 'New Service Request',
          message: `${req.user.name} submitted a request for ${newRequest.serviceType}`,
          type: 'service_update',
          read: false,
          link: `/admin/service-requests/${newRequest.id}`
        }))
      });
    }

    await logAudit(req.user.id, req.user.name, 'SERVICE_REQUEST_SUBMITTED', 'service_request', newRequest.id, {
      service_type: newRequest.serviceType
    });

    res.status(201).json({ message: 'Service request submitted successfully', request: mapServiceRequest(newRequest) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/services/requests/:id/status
router.patch('/requests/:id/status', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const request = await prisma.serviceRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: 'Service request not found' });

    const { status, admin_notes, assigned_to_user_id, assigned_to_name } = req.body;
    const data = {};
    if (status) data.status = status;
    if (admin_notes !== undefined) data.adminNotes = admin_notes;
    if (assigned_to_user_id !== undefined) data.assignedToUserId = assigned_to_user_id;
    if (assigned_to_name !== undefined) data.assignedToName = assigned_to_name;

    const updated = await prisma.serviceRequest.update({
      where: { id: request.id },
      data
    });

    if (status && status !== request.status) {
      await prisma.notification.create({
        data: {
          userId: request.customerUserId,
          title: `Service Request Status: ${status.replace('_', ' ').toUpperCase()}`,
          message: `Your request for ${request.serviceType} is now ${status.replace('_', ' ')}.`,
          type: 'service_update',
          read: false,
          link: `/services/requests/${request.id}`
        }
      });
    }

    await logAudit(req.user.id, req.user.name, 'SERVICE_REQUEST_STATUS_UPDATED', 'service_request', request.id, req.body);

    res.json({ message: 'Request updated', request: mapServiceRequest(updated) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/services/requests/:id/quotes
router.post('/requests/:id/quotes', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const request = await prisma.serviceRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: 'Service request not found' });

    const { scope, deliverables, timeline, exclusions, price, currency, validity_date } = req.body;
    if (!scope || !price) {
      return res.status(400).json({ error: 'Scope and price are required for quotation.' });
    }

    const defaultValidity = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const quote = await prisma.serviceQuote.upsert({
      where: { serviceRequestId: request.id },
      update: {
        scope,
        deliverables: deliverables || [],
        timeline: timeline || 'To be scheduled upon confirmation',
        exclusions: exclusions || '',
        price: Number(price),
        currency: currency || 'INR',
        validityDate: validity_date || defaultValidity,
        status: 'sent',
        sentAt: new Date()
      },
      create: {
        serviceRequestId: request.id,
        scope,
        deliverables: deliverables || [],
        timeline: timeline || 'To be scheduled upon confirmation',
        exclusions: exclusions || '',
        price: Number(price),
        currency: currency || 'INR',
        validityDate: validity_date || defaultValidity,
        status: 'sent',
        sentAt: new Date(),
        acceptedAt: null
      }
    });

    await prisma.serviceRequest.update({
      where: { id: request.id },
      data: { status: 'quote_sent' }
    });

    await prisma.notification.create({
      data: {
        userId: request.customerUserId,
        title: 'Service Quote Received',
        message: `Vistaro has prepared an official quote for ${request.serviceType}. Review terms and approve.`,
        type: 'service_update',
        read: false,
        link: `/services/requests/${request.id}`
      }
    });

    await prisma.task.create({
      data: {
        userId: request.customerUserId,
        title: `Review Quote for ${request.serviceType}`,
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        status: 'todo',
        priority: 'high',
        relatedType: 'service_request',
        relatedId: request.id
      }
    });

    await logAudit(req.user.id, req.user.name, 'SERVICE_QUOTE_CREATED', 'service_quote', quote.id, { price });

    res.status(201).json({ message: 'Quote generated and sent to customer', quote: mapServiceQuote(quote) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/services/quotes/:id/decision
router.post('/quotes/:id/decision', authenticateToken, async (req, res, next) => {
  try {
    const quote = await prisma.serviceQuote.findUnique({
      where: { id: req.params.id },
      include: { serviceRequest: true }
    });
    if (!quote) return res.status(404).json({ error: 'Quote not found' });

    const request = quote.serviceRequest;
    if (!request) return res.status(404).json({ error: 'Associated service request not found' });

    if (req.user.role !== 'admin' && request.customerUserId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to decide on this quote' });
    }

    const { decision, reason } = req.body;
    if (!['accepted', 'declined'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be accepted or declined' });
    }

    const updatedQuote = await prisma.serviceQuote.update({
      where: { id: quote.id },
      data: {
        status: decision,
        acceptedAt: decision === 'accepted' ? new Date() : null,
        declineReason: reason || ''
      }
    });

    const nextRequestStatus = decision === 'accepted' ? 'accepted' : 'declined';
    await prisma.serviceRequest.update({
      where: { id: request.id },
      data: { status: nextRequestStatus }
    });

    if (decision === 'accepted') {
      await prisma.serviceMilestone.createMany({
        data: [
          {
            serviceRequestId: request.id,
            title: 'Production Brief & Timeline Alignment',
            description: 'Initial kick-off meeting and schedule lock.',
            dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            status: 'pending'
          },
          {
            serviceRequestId: request.id,
            title: 'Execution & Milestone Deliverables',
            description: 'Filming, campaign launch, or stage setup.',
            dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            status: 'pending'
          }
        ]
      });
    }

    const admins = await prisma.user.findMany({
      where: { OR: [{ role: 'ADMIN' }, { accountRole: 'admin' }] }
    });
    if (admins.length > 0) {
      await prisma.notification.createMany({
        data: admins.map(adm => ({
          userId: adm.id,
          title: `Service Quote ${decision.toUpperCase()}`,
          message: `${req.user.name} has ${decision} the quote for ${request.serviceType}`,
          type: 'service_update',
          read: false,
          link: `/admin/service-requests/${request.id}`
        }))
      });
    }

    await logAudit(req.user.id, req.user.name, 'SERVICE_QUOTE_DECISION', 'service_quote', quote.id, { decision });

    res.json({ message: `Quote marked as ${decision}`, quote: mapServiceQuote(updatedQuote) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/services/requests/:id/milestones
router.post('/requests/:id/milestones', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const { title, description, due_date } = req.body;
    if (!title) return res.status(400).json({ error: 'Milestone title is required' });

    const milestone = await prisma.serviceMilestone.create({
      data: {
        serviceRequestId: req.params.id,
        title,
        description: description || '',
        dueDate: due_date || '',
        status: 'pending'
      }
    });

    res.status(201).json({ message: 'Milestone added', milestone: mapServiceMilestone(milestone) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/services/milestones/:id
router.patch('/milestones/:id', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const milestone = await prisma.serviceMilestone.findUnique({ where: { id: req.params.id } });
    if (!milestone) return res.status(404).json({ error: 'Milestone not found' });

    const { status } = req.body;
    const data = { status };
    if (status === 'completed') {
      data.completedAt = new Date();
    }

    const updated = await prisma.serviceMilestone.update({
      where: { id: milestone.id },
      data
    });
    res.json({ message: 'Milestone updated', milestone: mapServiceMilestone(updated) });
  } catch (err) {
    next(err);
  }
});

export default router;
