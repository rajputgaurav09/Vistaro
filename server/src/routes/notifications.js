import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { mapNotification } from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/notifications
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });
    const unreadCount = notifications.filter(n => !n.read).length;
    res.json({ notifications: notifications.map(mapNotification), unread_count: unreadCount });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/notifications/:id/read
router.patch('/:id/read', authenticateToken, async (req, res, next) => {
  try {
    const notif = await prisma.notification.findUnique({ where: { id: req.params.id } });
    if (!notif) return res.status(404).json({ error: 'Notification not found' });

    if (notif.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const updated = await prisma.notification.update({
      where: { id: notif.id },
      data: { read: true }
    });
    res.json({ message: 'Marked as read', notification: mapNotification(updated) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/notifications/mark-all-read
router.post('/mark-all-read', authenticateToken, async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user.id, read: false },
      data: { read: true }
    });

    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
});

export default router;
