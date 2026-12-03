import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const requireEnv = (name) => {
  const val = process.env[name];
  if (!val || !val.trim()) {
    throw new Error(`Missing required environment variable: ${name}. Check server/.env configuration.`);
  }
  return val.trim();
};

export const CONFIG = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT) || 5000,
  JWT_SECRET: requireEnv('JWT_SECRET'),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  COOKIE_SECRET: requireEnv('COOKIE_SECRET'),
  CORS_ORIGIN: process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:5173',
  UPLOADS_DIR: path.join(__dirname, '..', 'uploads'),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || process.env.AI_API_KEY || null,
  DATABASE_URL: requireEnv('DATABASE_URL')
};
