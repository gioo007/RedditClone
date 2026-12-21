import assert from 'node:assert/strict';
import { once } from 'node:events';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { io as connectClient } from 'socket.io-client';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { ChatImage, Conversation, Message, User } from '../../src/models/index.js';
import { closeSocket, initSocket } from '../../src/realtime/socket.js';
import {
  chatInviteRateLimiter,
  chatMessageRateLimiter,
  chatStartRateLimiter,
} from '../../src/schemas/middleware/rateLimit.js';

let origin;
let counter = 0;
let clients = [];

export const cid = () => `group-client-${(counter += 1)}`;

export async function startHarness({ sockets = false } = {}) {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri());
  await Promise.all([User.init(), Conversation.init(), Message.init(), ChatImage.init()]);
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  if (sockets) await initSocket(server);
  origin = `http://127.0.0.1:${server.address().port}`;

  async function stop() {
    try {
      await closeSocket();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    } finally {
      await mongoose.disconnect();
      await replSet.stop();
    }
  }
  return { stop };
}

export async function resetChat() {
  await Promise.all([
    ChatImage.deleteMany({}),
    Message.deleteMany({}),
    Conversation.deleteMany({}),
    User.deleteMany({}),
  ]);
  chatInviteRateLimiter.reset();
  chatMessageRateLimiter.reset();
  chatStartRateLimiter.reset();
}

export async function makeUser(username) {
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({
    _id,
    username,
    email: `${username}@example.com`,
    passwordHash: 'test_hash',
    displayName: '',
    avatarUrl: '',
  });
  const token = jwt.sign({ sub: String(_id) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
  return { _id: String(_id), username, token };
}

export async function api(method, path, user, body) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (user?.token) headers.Authorization = `Bearer ${user.token}`;
  const response = await fetch(`${origin}/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

export async function createGroup(owner, usernames, name = 'Weekend Hike') {
  const res = await api('POST', '/chat/groups', owner, { name, usernames, clientId: cid() });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.conversation;
}

export function join(group, user) {
  return api('POST', `/chat/conversations/${group._id}/accept`, user);
}

export async function connected(user) {
  const client = connectClient(origin, {
    auth: { token: user.token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  clients.push(client);
  await waitFor(client, 'connect');
  return client;
}

export function closeClients() {
  for (const client of clients) client.disconnect();
  clients = [];
}

export function waitFor(client, event, ms = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, ms);
    function handler(payload) {
      clearTimeout(timer);
      client.off(event, handler);
      resolve(payload);
    }
    client.on(event, handler);
  });
}

export function expectNone(client, event, ms = 300) {
  return new Promise((resolve, reject) => {
    function handler(payload) {
      clearTimeout(timer);
      client.off(event, handler);
      reject(new Error(`Unexpected "${event}": ${JSON.stringify(payload)}`));
    }
    const timer = setTimeout(() => {
      client.off(event, handler);
      resolve();
    }, ms);
    client.on(event, handler);
  });
}
