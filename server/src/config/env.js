import dotenv from 'dotenv';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export function parseClientOrigins(rawClientUrl) {
  const origins = (rawClientUrl || 'http://localhost:5173')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        return new URL(entry).origin;
      } catch {
        return entry;
      }
    });

  return origins.length > 0 ? origins : ['http://localhost:5173'];
}

const clientOrigins = parseClientOrigins(process.env.CLIENT_URL);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  instanceId: process.env.INSTANCE_ID || os.hostname(),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/reddit_clone',
  dbMaxPoolSize: Number(process.env.DB_MAX_POOL_SIZE) || 15,
  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'development-only-secret-not-for-production'),
  jwtIssuer: process.env.JWT_ISSUER || 'reddit-clone-api',
  jwtAudience: process.env.JWT_AUDIENCE || 'reddit-clone-client',
  refreshTokenCookieName: 'reddit_clone_refresh',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gemini-2.5-flash',
  aiFallbackModels: (process.env.AI_FALLBACK_MODELS ?? 'gemini-2.5-flash-lite')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean),
  clientUrl: clientOrigins[0],
  clientOrigins,
  // Optional. Set when more than one backend runs (Docker server-1/server-2) so chat
  // events reach users connected to the other server. Empty = single server, in memory.
  redisUrl: process.env.REDIS_URL || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpSecure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  mailFrom:
    process.env.MAIL_FROM || process.env.SMTP_USER || 'HivePost <no-reply@hivepost.local>',
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  feedbackNotifyEmail: (process.env.FEEDBACK_NOTIFY_EMAIL || '').trim(),
  feedbackWebhookUrl: (process.env.FEEDBACK_WEBHOOK_URL || '').trim(),
};
