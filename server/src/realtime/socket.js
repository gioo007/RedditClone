import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../services/auth.service.js';

let io = null;
let redisClients = [];

const REDIS_READY_TIMEOUT_MS = 15000;
// fetchSockets() asks every server; don't hold a message up long if one is slow.
const ADAPTER_REQUESTS_TIMEOUT_MS = 2000;

function userRoom(userId) {
  return `user:${userId}`;
}

/**
 * Handshake check: the client sends its access token in `auth.token`.
 * The token is checked once, when the connection opens; reconnects send a fresh one.
 */
async function authenticate(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) throw new Error('missing token');
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub).select('_id');
    if (!user) throw new Error('unknown user');
    socket.data.userId = String(user._id);
    next();
  } catch {
    next(new Error('unauthorized'));
  }
}

const TYPING_REPEAT_MS = 1000; // at most one "typing" per conversation per second
const EVENT_WINDOW_MS = 1000;
const MAX_EVENTS_PER_WINDOW = 10; // anything beyond this from one socket is dropped unread

/**
 * "Is typing" is the one thing clients send over the socket. It is never stored: the
 * server checks the sender is in an accepted conversation and forwards it to the other
 * person. Events from one socket are handled in order, so "stopped" never overtakes
 * "typing", and floods are dropped before they reach the database.
 */
function handleTyping(socket) {
  const userId = socket.data.userId;
  const lastTyping = new Map(); // conversationId -> { typing, at }
  let queue = Promise.resolve();
  let windowStart = 0;
  let windowCount = 0;

  async function relay({ conversationId, typing }) {
    const previous = lastTyping.get(conversationId);
    if (typing && previous?.typing && Date.now() - previous.at < TYPING_REPEAT_MS) return;
    if (!typing && !previous?.typing) return;

    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: userId,
      status: 'accepted',
    })
      .select('participants')
      .lean();
    if (!conversation) return;

    lastTyping.set(conversationId, { typing, at: Date.now() });
    const otherId = conversation.participants.map(String).find((id) => id !== userId);
    emitToUser(otherId, 'chat:typing', { conversationId, typing });
  }

  socket.on('chat:typing', (payload) => {
    const now = Date.now();
    if (now - windowStart >= EVENT_WINDOW_MS) {
      windowStart = now;
      windowCount = 0;
    }
    windowCount += 1;
    if (windowCount > MAX_EVENTS_PER_WINDOW) return;

    const conversationId = payload?.conversationId;
    const typing = payload?.typing;
    if (!mongoose.isValidObjectId(conversationId) || typeof typing !== 'boolean') return;

    queue = queue
      .then(() => relay({ conversationId: String(conversationId), typing }))
      .catch(() => {});
  });
}

/**
 * Several backends (Docker server-1/server-2) share chat events through Redis
 * pub/sub: an emit on one server reaches sockets connected to any server. Startup
 * fails if Redis isn't reachable, rather than running with chat half broken.
 */
async function useRedisAdapter(server, redisUrl) {
  const pubClient = new Redis(redisUrl);
  const subClient = pubClient.duplicate();
  redisClients = [pubClient, subClient];
  for (const client of redisClients) {
    // ioredis reconnects by itself; log instead of crashing on a dropped connection.
    client.on('error', (err) => console.error('[socket] Redis error:', err?.message || err));
  }
  // Wait for 'ready' only: ioredis retries failed connections itself (e.g. Redis still
  // starting), so an early 'error' is not a reason to give up before the timeout.
  const ready = Promise.all(
    redisClients.map((c) =>
      c.status === 'ready' ? null : new Promise((resolve) => c.once('ready', resolve))
    )
  );
  const timeout = new Promise((_, reject) => {
    setTimeout(
      () => reject(new Error('Redis not reachable for the Socket.IO adapter')),
      REDIS_READY_TIMEOUT_MS
    ).unref();
  });
  await Promise.race([ready, timeout]);
  server.adapter(
    createAdapter(pubClient, subClient, { requestsTimeout: ADAPTER_REQUESTS_TIMEOUT_MS })
  );
  console.log('[socket] Using the Redis adapter (multi-server chat)');
}

/**
 * Attach Socket.IO to the HTTP server. Chat data only flows server → client; the one
 * client → server event is the short-lived "is typing" signal (see handleTyping).
 * With `redisUrl` (REDIS_URL) events are shared with the other backend servers.
 */
export async function initSocket(httpServer, { redisUrl = env.redisUrl } = {}) {
  io = new Server(httpServer, {
    cors: { origin: env.clientOrigins, credentials: true },
  });
  io.use(authenticate);
  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.userId));
    handleTyping(socket);
  });
  if (redisUrl) await useRedisAdapter(io, redisUrl);
  return io;
}

export async function closeSocket() {
  if (!io) return;
  const server = io;
  io = null;
  server.disconnectSockets(true);
  await new Promise((resolve) => {
    server.close(() => resolve());
  });
  const clients = redisClients;
  redisClients = [];
  await Promise.all(clients.map((c) => c.quit().catch(() => c.disconnect())));
}

/**
 * True when the user has at least one open socket (one tab is enough) on any server.
 * With the Redis adapter this asks the other servers too.
 */
export async function isUserOnline(userId) {
  if (!io || !userId) return false;
  try {
    const sockets = await io.in(userRoom(userId)).fetchSockets();
    return sockets.length > 0;
  } catch {
    return false; // another server didn't answer in time: treat as not delivered yet
  }
}

/**
 * Push an event to every open connection of one user (room `user:<id>`).
 * Does nothing when the socket server is not running (e.g. tests using createApp() alone).
 */
export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(userRoom(userId)).emit(event, payload);
}
