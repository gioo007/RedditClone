import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './schemas/middleware/error.js';
import apiRoutes from './routes/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const openApiPath = path.resolve(__dirname, '../../docs/openapi.yaml');
const openApiSpec = YAML.parse(fs.readFileSync(openApiPath, 'utf8'));

export function createApp({ registerExtraRoutes } = {}) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: env.clientOrigins,
      credentials: true,
    })
  );

  if (env.nodeEnv !== 'test') {
    app.use(morgan(':method :status :response-time ms'));
  }

  if (env.nodeEnv !== 'production') {
    app.use((_req, res, next) => {
      res.setHeader('X-Instance-Id', env.instanceId);
      next();
    });
  }

  app.use(express.json({ limit: '1mb' }));

  if (env.nodeEnv !== 'production') {
    app.get('/api/openapi.json', (_req, res) => {
      res.status(200).json(openApiSpec);
    });
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  app.use('/api', apiRoutes);
  if (typeof registerExtraRoutes === 'function') {
    registerExtraRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
