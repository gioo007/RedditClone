import { getDbStatus } from '../config/db.js';
import { env } from '../config/env.js';

let shuttingDown = false;

export function setShuttingDown(value) {
  shuttingDown = Boolean(value);
}

export function isShuttingDown() {
  return shuttingDown;
}

export function getHealth(_req, res) {
  const statusCode = shuttingDown ? 503 : 200;
  res.status(statusCode).json({
    success: !shuttingDown,
    data: {
      status: shuttingDown ? 'draining' : 'ok',
      database: getDbStatus(),
      instance: env.instanceId,
      timestamp: new Date().toISOString(),
    },
  });
}

export function getReadiness(_req, res) {
  const database = getDbStatus();
  const ready = !shuttingDown && database === 'connected';
  res.status(ready ? 200 : 503).json({
    success: ready,
    data: {
      status: shuttingDown ? 'draining' : ready ? 'ready' : 'unavailable',
      database,
      instance: env.instanceId,
      timestamp: new Date().toISOString(),
    },
  });
}
