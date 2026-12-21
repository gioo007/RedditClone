/**
 * Chat across two backend processes that share MongoDB and Redis, like the two-server
 * Docker setup (server-1 / server-2 behind Nginx). Alice is connected to server A and
 * Bob to server B; events must still reach the other person.
 *
 * Needs a Redis server: set TEST_REDIS_URL (CI provides one). Skipped otherwise.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { after, afterEach, before, describe, it } from 'node:test';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { io as connectClient } from 'socket.io-client';

import { env } from '../src/config/env.js';
import { Conversation, User } from '../src/models/index.js';

const REDIS_URL = process.env.TEST_REDIS_URL;
const SERVER_ENTRY = fileURLToPath(new URL('../src/index.js', import.meta.url));

let replSet;
const servers = [];
let clients = [];
let counter = 0;
const cid = () => `redis-${Date.now()}-${(counter += 1)}`;

async function freePort() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function startServer(mongoUri) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      MONGODB_URI: mongoUri,
      REDIS_URL,
      JWT_SECRET: env.jwtSecret,
      JWT_ISSUER: env.jwtIssuer,
      JWT_AUDIENCE: env.jwtAudience,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  servers.push(child);

  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${output}`);
    try {
      const res = await fetch(`${origin}/api/health`);
      if (res.ok) return origin;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`server did not start:\n${output}`);
}

async function makeUser(base) {
  const username = `${base}${(counter += 1)}`;
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({
    _id,
    username,
    email: `${username}@example.com`,
    passwordHash: 'test_hash',
  });
  const token = jwt.sign({ sub: String(_id) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
  return { _id: String(_id), username, token };
}

async function api(origin, method, path, user, body) {
  const headers = { Accept: 'application/json', Authorization: `Bearer ${user.token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${origin}/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

async function connected(origin, user) {
  const client = connectClient(origin, {
    auth: { token: user.token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  clients.push(client);
  await once(client, 'connect');
  return client;
}

function waitFor(client, event, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${event}"`)), ms);
    client.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe(
  'Chat across two servers (Redis adapter)',
  { skip: !REDIS_URL && 'TEST_REDIS_URL not set' },
  () => {
    let serverA;
    let serverB;

    before(
      async () => {
        replSet = await MongoMemoryReplSet.create({
          replSet: { count: 1, storageEngine: 'wiredTiger' },
        });
        const uri = replSet.getUri('reddit_clone_redis_test');
        await mongoose.connect(uri);
        [serverA, serverB] = await Promise.all([startServer(uri), startServer(uri)]);
      },
      { timeout: 300000 }
    );

    after(async () => {
      for (const child of servers) child.kill();
      await mongoose.disconnect();
      if (replSet) await replSet.stop();
    });

    afterEach(() => {
      for (const client of clients) client.disconnect();
      clients = [];
    });

    async function acceptedChat(a, b) {
      const res = await api(serverA, 'POST', '/chat/conversations', a, {
        username: b.username,
        body: 'hi',
        clientId: cid(),
      });
      const id = res.body.data.conversation._id;
      await Conversation.updateOne({ _id: id }, { $set: { status: 'accepted' } });
      return id;
    }

    it('a message sent through server A reaches Bob connected to server B', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const id = await acceptedChat(alice, bob);
      const bobSocket = await connected(serverB, bob);

      const bobGets = waitFor(bobSocket, 'chat:message');
      await api(serverA, 'POST', `/chat/conversations/${id}/messages`, alice, {
        body: 'across servers',
        clientId: cid(),
      });

      assert.equal((await bobGets).message.body, 'across servers');
    });

    it('a chat request started on server A updates Bob’s badge on server B', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const bobSocket = await connected(serverB, bob);

      const badge = waitFor(bobSocket, 'chat:unread');
      await api(serverA, 'POST', '/chat/conversations', alice, {
        username: bob.username,
        body: 'hello',
        clientId: cid(),
      });

      assert.deepEqual(await badge, { chats: 0, requests: 1 });
    });

    it('typing on server A is shown to Bob on server B', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const id = await acceptedChat(alice, bob);
      const aliceSocket = await connected(serverA, alice);
      const bobSocket = await connected(serverB, bob);

      const bobSees = waitFor(bobSocket, 'chat:typing');
      aliceSocket.emit('chat:typing', { conversationId: id, typing: true });

      assert.deepEqual(await bobSees, { conversationId: id, typing: true });
    });

    it('Bob online on server B makes Alice’s message "delivered" on server A', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const id = await acceptedChat(alice, bob);
      await connected(serverB, bob);

      const res = await api(serverA, 'POST', `/chat/conversations/${id}/messages`, alice, {
        body: 'are you there?',
        clientId: cid(),
      });

      assert.equal(res.body.data.message.receipt, 'delivered');
    });

    it('Bob reading on server B turns Alice’s ticks to seen on server A', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const id = await acceptedChat(alice, bob);
      const aliceSocket = await connected(serverA, alice);

      const seen = waitFor(aliceSocket, 'chat:receipts');
      await api(serverB, 'POST', `/chat/conversations/${id}/read`, bob);

      assert.ok((await seen).receipts.every((r) => r.receipt === 'seen'));
    });
  }
);
