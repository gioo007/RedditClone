import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { setShuttingDown } from './controllers/health.controller.js';
import { closeSocket, initSocket } from './realtime/socket.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function startServer() {
  if (env.nodeEnv === 'production' && Buffer.byteLength(env.jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 bytes in production');
  }

  await connectDB();

  const server = app.listen(env.port, () => {
    console.log(
      `[server:${env.instanceId}] Express API listening on http://localhost:${env.port}/api`
    );
    console.log(
      `[server:${env.instanceId}] Swagger UI available at http://localhost:${env.port}/api/docs`
    );
  });

  // Keep slightly above Nginx's default 60s upstream idle timeout to prevent 502 races.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Socket.IO shares the HTTP server and port with Express (path /socket.io).
  // With REDIS_URL set it also joins the other backend servers through Redis.
  await initSocket(server);

  let isClosing = false;
  const shutdown = async (signal) => {
    if (isClosing) return;
    isClosing = true;
    setShuttingDown(true);
    console.log(`\n[server:${env.instanceId}] Received ${signal}. Shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error(
        `[server:${env.instanceId}] Forced exit after ${SHUTDOWN_TIMEOUT_MS}ms timeout.`
      );
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }

    try {
      // Closing Socket.IO also closes the HTTP server it is attached to.
      await closeSocket();
      await disconnectDB();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err?.name || 'Error', err?.message || '');
  process.exit(1);
});
