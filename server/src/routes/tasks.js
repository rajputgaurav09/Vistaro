import express from 'express';
import { prisma } from '../db/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { mapTask } from '../db/mappers.js';

const router = express.Router();

// GET /api/v1/tasks
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const tasks = await prisma.task.findMany({
      where: { userId: req.user.id },
      orderBy: { dueDate: 'asc' }
    });
    res.json({ tasks: tasks.map(mapTask), count: tasks.length });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/tasks
router.post('/', authenticateToken, async (req, res, next) => {
  try {
    const { title, due_date, priority, related_type, related_id } = req.body;
    if (!title) return res.status(400).json({ error: 'Title is required' });

    const task = await prisma.task.create({
      data: {
        userId: req.user.id,
        title,
        dueDate: due_date ? new Date(due_date) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: 'todo',
        priority: priority || 'medium',
        relatedType: related_type || null,
        relatedId: related_id || null
      }
    });

    res.status(201).json({ message: 'Task created', task: mapTask(task) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/tasks/:id
router.patch('/:id', authenticateToken, async (req, res, next) => {
  try {
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!task) return res.status(404).json({ error: 'Task not found' });

    if (task.userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized to modify this task' });
    }

    const { status, title, due_date, priority } = req.body;
    const data = {};
    if (status) data.status = status;
    if (title) data.title = title;
    if (due_date) data.dueDate = new Date(due_date);
    if (priority) data.priority = priority;

    const updated = await prisma.task.update({
      where: { id: task.id },
      data
    });
    res.json({ message: 'Task updated', task: mapTask(updated) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/tasks/:id
router.delete('/:id', authenticateToken, async (req, res, next) => {
  try {
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!task) return res.status(404).json({ error: 'Task not found' });

    if (task.userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized to delete this task' });
    }

    await prisma.task.delete({ where: { id: task.id } });
    res.json({ message: 'Task deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
