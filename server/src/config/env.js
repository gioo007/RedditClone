import dotenv from 'dotenv';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  instanceId: process.env.INSTANCE_ID || os.hostname(),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/reddit_clone',
  dbMaxPoolSize: Number(process.env.DB_MAX_POOL_SIZE) || 15,
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'development-only-secret-not-for-production'),
  jwtIssuer: process.env.JWT_ISSUER || 'reddit-clone-api',
  jwtAudience: process.env.JWT_AUDIENCE || 'reddit-clone-client',
  refreshTokenCookieName: 'reddit_clone_refresh',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gemini-2.5-flash',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
};
