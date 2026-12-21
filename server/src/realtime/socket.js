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
const ADAPTER_REQUESTS_TIMEOUT_MS = 2000;

function userRoom(userId) {
  return `user:${userId}`;
}

async function authenticate(socket, next) {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) throw new Error('missing token');
    const payload = verifyAccessToken(token);
    if (!mongoose.isValidObjectId(payload.sub)) throw new Error('invalid user id');
    const user = await User.findById(payload.sub).select('_id username');
    if (!user) throw new Error('unknown user');
    socket.data.userId = String(user._id);
    socket.data.username = user.username;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
}

const TYPING_REPEAT_MS = 1000;
const EVENT_WINDOW_MS = 1000;
const MAX_EVENTS_PER_WINDOW = 10;

function handleTyping(socket) {
  const { userId, username } = socket.data;
  const lastTyping = new Map();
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
      .select('type participants')
      .lean();
    if (!conversation) return;

    lastTyping.set(conversationId, { typing, at: Date.now() });
    const payload = { conversationId, typing };
    if (conversation.type === 'group') Object.assign(payload, { userId, username });
    for (const id of conversation.participants.map(String)) {
      if (id !== userId) emitToUser(id, 'chat:typing', payload);
    }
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

async function useRedisAdapter(server, redisUrl) {
  const pubClient = new Redis(redisUrl);
  const subClient = pubClient.duplicate();
  redisClients = [pubClient, subClient];
  for (const client of redisClients) {
    client.on('error', (err) => console.error('[socket] Redis error:', err?.message || err));
  }
  const ready = Promise.all(
    redisClients.map((c) =>
      c.status === 'ready' ? null : new Promise((resolve) => c.once('ready', resolve))
    )
  );
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(
      () => reject(new Error('Redis not reachable for the Socket.IO adapter')),
      REDIS_READY_TIMEOUT_MS
    );
    timeoutId.unref();
  });
  try {
    await Promise.race([ready, timeout]);
  } catch (err) {
    redisClients = [];
    await Promise.all([
      pubClient.quit().catch(() => pubClient.disconnect()),
      subClient.quit().catch(() => subClient.disconnect()),
    ]);
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
  server.adapter(
    createAdapter(pubClient, subClient, { requestsTimeout: ADAPTER_REQUESTS_TIMEOUT_MS })
  );
  console.log('[socket] Using the Redis adapter (multi-server chat)');
}

export async function initSocket(httpServer, { redisUrl = env.redisUrl } = {}) {
  io = new Server(httpServer, {
    cors: { origin: env.clientOrigins, credentials: true },
  });
  io.use(authenticate);
  if (redisUrl) await useRedisAdapter(io, redisUrl);
  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.userId));
    handleTyping(socket);
  });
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

export async function isUserOnline(userId) {
  if (!io || !userId) return false;
  try {
    const sockets = await io.in(userRoom(userId)).fetchSockets();
    return sockets.length > 0;
  } catch {
    return false;
  }
}

export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(userRoom(userId)).emit(event, payload);
}
