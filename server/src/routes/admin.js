import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken, loadUserContext, requireRole } from '../middleware/auth.js';
import { mapAuditLog, mapServiceRequest } from '../db/mappers.js';

const router = express.Router();

router.use(authenticateToken, requireRole(['admin']));

// GET /api/v1/admin/stats
router.get('/stats', async (req, res, next) => {
  try {
    const [total_users, total_opportunities, total_proposals, total_service_requests, total_vendors] = await Promise.all([
      prisma.user.count(),
      prisma.opportunity.count(),
      prisma.proposal.count(),
      prisma.serviceRequest.count(),
      prisma.vendorProfile.count()
    ]);

    res.json({
      stats: {
        total_users,
        total_opportunities,
        total_proposals,
        total_service_requests,
        total_vendors
      }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/admin/service-queue
router.get('/service-queue', async (req, res, next) => {
  try {
    const { status, service_slug } = req.query;
    const where = {};
    if (status && status !== 'all') where.status = status;
    if (service_slug && service_slug !== 'all') where.serviceSlug = service_slug;

    const requests = await prisma.serviceRequest.findMany({
      where,
      include: { quote: true, milestones: true },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ requests: requests.map(mapServiceRequest), count: requests.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/admin/audit-logs
router.get('/audit-logs', async (req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      take: 50,
      orderBy: { createdAt: 'desc' }
    });
    const total = await prisma.auditLog.count();
    res.json({ logs: logs.map(mapAuditLog), count: total });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/admin/users
router.get('/users', async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    const mapped = await Promise.all(users.map(u => loadUserContext(u.id)));
    res.json({ users: mapped.filter(Boolean) });
  } catch (err) {
    next(err);
  }
});

export default router;
