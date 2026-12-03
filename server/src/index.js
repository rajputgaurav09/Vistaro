import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { CONFIG } from './config.js';
import { prisma, verifyDatabaseConnection } from './db/prisma.js';

import authRoutes from './routes/auth.js';
import opportunityRoutes from './routes/opportunities.js';
import vendorRoutes from './routes/vendors.js';
import proposalRoutes from './routes/proposals.js';
import readinessRoutes from './routes/readiness.js';
import enquiryRoutes from './routes/enquiries.js';
import serviceRoutes from './routes/services.js';
import taskRoutes from './routes/tasks.js';
import notificationRoutes from './routes/notifications.js';
import assistantRoutes from './routes/assistant.js';
import adminRoutes from './routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
app.set('trust proxy', 1);

// Security & Parsing Middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cookieParser(CONFIG.COOKIE_SECRET));

const allowedOrigins = CONFIG.CORS_ORIGIN
  .split(',')
  .map(o => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (allowedOrigins.includes('*') || allowedOrigins.includes(normalizedOrigin) || CONFIG.NODE_ENV !== 'production') {
      return callback(null, true);
    }
    return callback(new Error('CORS origin not permitted'));
  },
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// General Rate Limiter (300 requests per 15 minutes)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP address, please try again later.' }
});
app.use('/api', apiLimiter);

// Static uploads serving (safe if dir exists)
try {
  if (!fs.existsSync(CONFIG.UPLOADS_DIR)) {
    fs.mkdirSync(CONFIG.UPLOADS_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(CONFIG.UPLOADS_DIR));
} catch {
  // Ignore read-only serverless fs
}

// API Health Check (verifies live PostgreSQL connectivity)
const healthHandler = async (req, res) => {
  try {
    await verifyDatabaseConnection();
    res.json({
      status: 'ok',
      service: 'Vistaro Backend API',
      database: 'postgresql',
      connected: true,
      version: '2.0.0',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      service: 'Vistaro Backend API',
      database: 'postgresql',
      connected: false,
      error: 'Database connection check failed',
      timestamp: new Date().toISOString()
    });
  }
};
app.get('/api/health', healthHandler);
app.get('/api/v1/health', healthHandler);

// Mounted Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/opportunities', opportunityRoutes);
app.use('/api/v1/vendors', vendorRoutes);
app.use('/api/v1/proposals', proposalRoutes);
app.use('/api/v1/readiness', readinessRoutes);
app.use('/api/v1/enquiries', enquiryRoutes);
app.use('/api/v1/services', serviceRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/assistant', assistantRoutes);
app.use('/api/v1/admin', adminRoutes);

// Serve built React SPA if available, otherwise return API service status on /
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      service: 'Vistaro Backend API',
      status: 'running',
      health: '/api/health'
    });
  });
}

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);

  if (err?.code === 'P2002') {
    return res.status(409).json({
      error: 'A record with those unique details already exists.',
      code: 'CONFLICT',
      timestamp: new Date().toISOString()
    });
  }

  if (err?.code === 'P1001' || err?.name === 'PrismaClientInitializationError') {
    return res.status(503).json({
      error: 'Database service is temporarily unavailable. Please try again shortly.',
      code: 'DB_UNAVAILABLE',
      timestamp: new Date().toISOString()
    });
  }

  res.status(err.status || 500).json({
    error: err.message || 'Internal server error occurred',
    timestamp: new Date().toISOString()
  });
});

// Auto-start server only when executed directly (not when imported in tests or serverless)
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('src/index.js')) {
  verifyDatabaseConnection()
    .then(async () => {
      const [oppCount, vendorCount] = await Promise.all([
        prisma.opportunity.count(),
        prisma.vendorProfile.count()
      ]);
      app.listen(CONFIG.PORT, '0.0.0.0', () => {
        console.log(`===============================================`);
        console.log(`Vistaro Server running on http://localhost:${CONFIG.PORT}`);
        console.log(`PostgreSQL connected: ${oppCount} opportunities & ${vendorCount} vendor profiles`);
        console.log(`===============================================`);
      });
    })
    .catch((err) => {
      console.error('FATAL: Could not connect to PostgreSQL database:', err.message);
      process.exit(1);
    });
}

export default app;
