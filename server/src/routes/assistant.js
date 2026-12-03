import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { ContextualAIAssistantService } from '../services/aiAssistantService.js';
import { prisma } from '../db/prisma.js';

const router = express.Router();

// POST /api/v1/assistant/messages
router.post('/messages', authenticateToken, async (req, res) => {
  try {
    const { query, context } = req.body;
    if (!query || !query.trim()) {
      return res.status(400).json({ error: 'Query message cannot be empty' });
    }

    const response = await ContextualAIAssistantService.handleUserQuery(req.user, query, context);

    let conversation = await prisma.aIConversation.findFirst({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'asc' }
    });
    if (!conversation) {
      conversation = await prisma.aIConversation.create({
        data: {
          userId: req.user.id,
          title: 'Platform Guidance Session'
        }
      });
    }

    await prisma.aIMessage.createMany({
      data: [
        {
          conversationId: conversation.id,
          sender: 'user',
          content: query
        },
        {
          conversationId: conversation.id,
          sender: 'assistant',
          content: response.reply,
          references: response.references || [],
          suggestedActions: response.suggested_actions || []
        }
      ]
    });

    res.json(response);
  } catch (err) {
    console.error('AI Assistant route error:', err);
    res.status(500).json({
      error: 'Contextual assistant is temporarily unable to process this query. Please try again.',
      fallback: true
    });
  }
});

// GET /api/v1/assistant/history
router.get('/history', authenticateToken, async (req, res, next) => {
  try {
    const conversation = await prisma.aIConversation.findFirst({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'asc' }
    });
    if (!conversation) {
      return res.json({ messages: [] });
    }

    const messages = await prisma.aIMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      take: 20
    });

    res.json({
      messages: messages.map(m => ({
        id: m.id,
        conversation_id: m.conversationId,
        sender: m.sender,
        content: m.content,
        references: m.references || [],
        suggested_actions: m.suggestedActions || [],
        created_at: m.createdAt.toISOString()
      }))
    });
  } catch (err) {
    next(err);
  }
});

export default router;
