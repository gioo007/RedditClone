import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../services/auth.service.js';

let io = null;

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
 * Attach Socket.IO to the HTTP server. Chat data only flows server → client; the one
 * client → server event is the short-lived "is typing" signal (see handleTyping).
 */
export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.clientUrl, credentials: true },
  });
  io.use(authenticate);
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
}

/**
 * True when the user has at least one open socket (one tab is enough).
 */
export function isUserOnline(userId) {
  if (!io || !userId) return false;
  return Boolean(io.sockets.adapter.rooms.get(userRoom(userId))?.size);
}

/**
 * Push an event to every open connection of one user (room `user:<id>`).
 * Does nothing when the socket server is not running (e.g. tests using createApp() alone).
 */
export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(userRoom(userId)).emit(event, payload);
}
