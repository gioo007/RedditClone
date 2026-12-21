import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { closeSocket, initSocket } from './realtime/socket.js';

async function startServer() {
  if (env.nodeEnv === 'production' && Buffer.byteLength(env.jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 bytes in production');
  }

  await connectDB();

  const server = app.listen(env.port, () => {
    console.log(`[server] Express API listening on http://localhost:${env.port}/api`);
    console.log(`[server] Swagger UI available at http://localhost:${env.port}/api/docs`);
  });

  // Socket.IO shares the HTTP server and port with Express (path /socket.io).
  // With REDIS_URL set it also joins the other backend servers through Redis.
  await initSocket(server);

  const shutdown = async (signal) => {
    console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);
    // Closing Socket.IO also closes the HTTP server it is attached to.
    await closeSocket();
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err?.name || 'Error');
  process.exit(1);
});
