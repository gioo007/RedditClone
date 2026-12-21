import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { once } from 'node:events';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { io as connectClient } from 'socket.io-client';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Conversation, Message, User } from '../src/models/index.js';
import { closeSocket, initSocket } from '../src/realtime/socket.js';
import {
  chatMessageRateLimiter,
  chatStartRateLimiter,
} from '../src/schemas/middleware/rateLimit.js';

let replSet;
let server;
let origin;
let baseUrl;
let clients = [];
let counter = 0;

const cid = () => `sock-${Date.now()}-${(counter += 1)}`;

before(
  async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await User.init();
    await Conversation.init();
    await Message.init();

    server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    initSocket(server);
    origin = `http://127.0.0.1:${server.address().port}`;
    baseUrl = `${origin}/api`;
  },
  { timeout: 300000 }
);

after(async () => {
  try {
    await closeSocket();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  } finally {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  }
});

beforeEach(async () => {
  await Message.deleteMany({});
  await Conversation.deleteMany({});
  await User.deleteMany({});
  chatMessageRateLimiter.reset();
  chatStartRateLimiter.reset();
});

afterEach(() => {
  for (const client of clients) client.disconnect();
  clients = [];
});

async function makeUser(username) {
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

async function api(method, path, user, body) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (user?.token) headers.Authorization = `Bearer ${user.token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

function open(token) {
  const client = connectClient(origin, {
    auth: token === undefined ? {} : { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  clients.push(client);
  return client;
}

async function connected(user) {
  const client = open(user.token);
  await waitFor(client, 'connect');
  return client;
}

function waitFor(client, event, ms = 2000) {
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

function expectNone(client, event, ms = 300) {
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

async function acceptedChat(a, b) {
  const res = await api('POST', '/chat/conversations', a, {
    username: b.username,
    body: 'hi',
    clientId: cid(),
  });
  const id = res.body.data.conversation._id;
  await Conversation.updateOne({ _id: id }, { $set: { status: 'accepted' } });
  return id;
}

describe('Chat sockets: authentication', () => {
  it('rejects a connection without a token', async () => {
    const client = open(undefined);
    const err = await waitFor(client, 'connect_error');
    assert.equal(err.message, 'unauthorized');
  });

  it('rejects an invalid token', async () => {
    const client = open('not-a-real-token');
    const err = await waitFor(client, 'connect_error');
    assert.equal(err.message, 'unauthorized');
  });

  it('rejects a token for a user that no longer exists', async () => {
    const ghost = await makeUser('ghost');
    await User.deleteOne({ _id: ghost._id });
    const client = open(ghost.token);
    const err = await waitFor(client, 'connect_error');
    assert.equal(err.message, 'unauthorized');
  });
});

describe('Chat sockets: delivery', () => {
  it('start chat notifies both users', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const bobConversation = waitFor(bobSocket, 'chat:conversation');
    const bobUnread = waitFor(bobSocket, 'chat:unread');
    const aliceConversation = waitFor(aliceSocket, 'chat:conversation');

    await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });

    assert.equal((await bobConversation).conversation.isRequester, false);
    assert.deepEqual(await bobUnread, { chats: 0, requests: 1 });
    assert.equal((await aliceConversation).conversation.isRequester, true);
  });

  it('message reaches both participants, not an outsider', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const carol = await makeUser('carol');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);
    const carolSocket = await connected(carol);

    const forAlice = waitFor(aliceSocket, 'chat:message');
    const forBob = waitFor(bobSocket, 'chat:message');
    const forCarol = expectNone(carolSocket, 'chat:message', 500);
    const clientId = cid();

    await api('POST', `/chat/conversations/${id}/messages`, alice, { body: 'yo', clientId });

    const [a, b] = await Promise.all([forAlice, forBob, forCarol]);
    assert.equal(a.conversationId, id);
    assert.equal(a.message._id, b.message._id);
    assert.equal(b.message.clientId, clientId);
    assert.equal(b.message.body, 'yo');
  });

  it('two sockets for the same user both receive', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const tab1 = await connected(bob);
    const tab2 = await connected(bob);

    const both = Promise.all([waitFor(tab1, 'chat:message'), waitFor(tab2, 'chat:message')]);
    await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'both tabs',
      clientId: cid(),
    });

    const [m1, m2] = await both;
    assert.equal(m1.message._id, m2.message._id);
  });

  it('idempotent repeat emits nothing', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const bobSocket = await connected(bob);
    const payload = { body: 'once', clientId: cid() };

    const first = waitFor(bobSocket, 'chat:message');
    await api('POST', `/chat/conversations/${id}/messages`, alice, payload);
    await first;

    const none = expectNone(bobSocket, 'chat:message');
    const repeat = await api('POST', `/chat/conversations/${id}/messages`, alice, payload);
    assert.equal(repeat.status, 200);
    await none;
  });

  it('ignore emits nothing to the requester', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    const id = start.body.data.conversation._id;
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const none = expectNone(aliceSocket, 'chat:conversation');
    const bobSees = waitFor(bobSocket, 'chat:conversation');
    await api('POST', `/chat/conversations/${id}/ignore`, bob);

    assert.equal((await bobSees).conversation.status, 'ignored');
    await none;
  });

  it('accept notifies the requester', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    const id = start.body.data.conversation._id;
    const aliceSocket = await connected(alice);

    const aliceSees = waitFor(aliceSocket, 'chat:conversation');
    await api('POST', `/chat/conversations/${id}/accept`, bob);

    assert.equal((await aliceSees).conversation.status, 'accepted');
  });
});

describe('Chat sockets: deleted messages', () => {
  it('tells both people which message was deleted', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'oops',
      clientId: cid(),
    });
    const messageId = sent.body.data.message._id;
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const aliceSees = waitFor(aliceSocket, 'chat:message-deleted');
    const bobSees = waitFor(bobSocket, 'chat:message-deleted');
    await api('DELETE', `/chat/conversations/${id}/messages/${messageId}`, alice);

    assert.deepEqual(await bobSees, { conversationId: id, messageId });
    assert.deepEqual(await aliceSees, { conversationId: id, messageId });
  });

  it('a repeated delete announces nothing', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'oops',
      clientId: cid(),
    });
    const path = `/chat/conversations/${id}/messages/${sent.body.data.message._id}`;
    await api('DELETE', path, alice);
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:message-deleted');
    await api('DELETE', path, alice);
    await none;
  });
});

describe('Chat sockets: typing', () => {
  it('relays typing to the other person, and not back to the sender', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const none = expectNone(aliceSocket, 'chat:typing');
    const bobSees = waitFor(bobSocket, 'chat:typing');
    aliceSocket.emit('chat:typing', { conversationId: id, typing: true });

    assert.deepEqual(await bobSees, { conversationId: id, typing: true });
    await none;
  });

  it('relays "stopped typing" even right after "typing"', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const seen = [];
    bobSocket.on('chat:typing', (p) => seen.push(p.typing));
    aliceSocket.emit('chat:typing', { conversationId: id, typing: true });
    aliceSocket.emit('chat:typing', { conversationId: id, typing: false });
    await new Promise((resolve) => setTimeout(resolve, 400));

    assert.deepEqual(seen, [true, false]);
  });

  it('drops a flood of "typing" events', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    let count = 0;
    bobSocket.on('chat:typing', () => (count += 1));
    for (let i = 0; i < 20; i += 1) {
      aliceSocket.emit('chat:typing', { conversationId: id, typing: true });
    }
    await new Promise((resolve) => setTimeout(resolve, 500));

    assert.equal(count, 1);
  });

  it('ignores typing in a chat that is not accepted', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    const id = start.body.data.conversation._id;
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:typing');
    aliceSocket.emit('chat:typing', { conversationId: id, typing: true });
    await none;
  });

  it('ignores typing from someone outside the conversation', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const carol = await makeUser('carol');
    const id = await acceptedChat(alice, bob);
    const carolSocket = await connected(carol);
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:typing');
    carolSocket.emit('chat:typing', { conversationId: id, typing: true });
    await none;
  });

  it('ignores malformed typing events without crashing', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:typing');
    aliceSocket.emit('chat:typing');
    aliceSocket.emit('chat:typing', 'nope');
    aliceSocket.emit('chat:typing', { conversationId: 'bad', typing: true });
    aliceSocket.emit('chat:typing', { conversationId: id, typing: 'yes' });
    await none;

    const bobSees = waitFor(bobSocket, 'chat:typing');
    aliceSocket.emit('chat:typing', { conversationId: id, typing: true });
    assert.equal((await bobSees).typing, true);
  });
});

describe('Chat sockets: edited messages', () => {
  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'helo',
      clientId: cid(),
    });
    return { alice, bob, id, messageId: sent.body.data.message._id };
  }

  it('sends the edited message to both people', async () => {
    const { alice, bob, id, messageId } = await setup();
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const aliceSees = waitFor(aliceSocket, 'chat:message-updated');
    const bobSees = waitFor(bobSocket, 'chat:message-updated');
    await api('PATCH', `/chat/conversations/${id}/messages/${messageId}`, alice, {
      body: 'hello',
    });

    for (const seen of [await aliceSees, await bobSees]) {
      assert.equal(seen.conversationId, id);
      assert.equal(seen.message._id, messageId);
      assert.equal(seen.message.body, 'hello');
      assert.equal(seen.message.edited, true);
    }
  });

  it('saving the same text announces nothing', async () => {
    const { alice, bob, id, messageId } = await setup();
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:message-updated');
    const res = await api('PATCH', `/chat/conversations/${id}/messages/${messageId}`, alice, {
      body: 'helo',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.message.edited, false);
    await none;
  });
});

describe('Chat sockets: delivered time', () => {
  async function sendAndInfo(online) {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    if (online) await connected(bob);
    const sent = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'hi',
      clientId: cid(),
    });
    const messageId = sent.body.data.message._id;
    return (await api('GET', `/chat/conversations/${id}/messages/${messageId}`, alice)).body.data
      .info;
  }

  it('is set at once when the other person is connected', async () => {
    assert.ok((await sendAndInfo(true)).deliveredAt);
  });

  it('stays empty while the other person is offline', async () => {
    assert.equal((await sendAndInfo(false)).deliveredAt, null);
  });
});

describe('Chat sockets: live seen ticks', () => {
  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    return { alice, bob, id };
  }
  const send = (user, id, body = 'hi') =>
    api('POST', `/chat/conversations/${id}/messages`, user, { body, clientId: cid() });

  it('a message to someone online is "delivered" at once, for the sender only', async () => {
    const { alice, bob, id } = await setup();
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const aliceGets = waitFor(aliceSocket, 'chat:message');
    const bobGets = waitFor(bobSocket, 'chat:message');
    const res = await send(alice, id);

    assert.equal(res.body.data.message.receipt, 'delivered');
    assert.equal((await aliceGets).message.receipt, 'delivered');
    assert.equal('receipt' in (await bobGets).message, false);
  });

  it('tells the sender live when the other person loads the chat (delivered)', async () => {
    const { alice, bob, id } = await setup();
    const messageId = (await send(alice, id)).body.data.message._id;
    const aliceSocket = await connected(alice);

    const aliceGets = waitFor(aliceSocket, 'chat:receipts');
    await api('GET', `/chat/conversations/${id}/messages`, bob);

    const payload = await aliceGets;
    assert.equal(payload.conversationId, id);
    assert.equal(payload.receipts.length, 2);
    assert.ok(payload.receipts.every((r) => r.receipt === 'delivered'));
    assert.ok(payload.receipts.some((r) => r.messageId === messageId));
  });

  it('tells the sender live when the other person reads (seen), only once', async () => {
    const { alice, bob, id } = await setup();
    const first = (await send(alice, id, 'one')).body.data.message._id;
    const second = (await send(alice, id, 'two')).body.data.message._id;
    const aliceSocket = await connected(alice);

    const aliceGets = waitFor(aliceSocket, 'chat:receipts');
    await api('POST', `/chat/conversations/${id}/read`, bob);
    const payload = await aliceGets;
    assert.equal(payload.conversationId, id);
    assert.equal(payload.receipts.length, 3);
    assert.ok(payload.receipts.every((r) => r.receipt === 'seen'));
    for (const messageId of [first, second]) {
      assert.ok(payload.receipts.some((r) => r.messageId === messageId));
    }

    const none = expectNone(aliceSocket, 'chat:receipts');
    await api('POST', `/chat/conversations/${id}/read`, bob);
    await none;
  });

  it('the reader is not sent receipts for the other person’s messages', async () => {
    const { alice, bob, id } = await setup();
    await send(alice, id);
    const bobSocket = await connected(bob);

    const none = expectNone(bobSocket, 'chat:receipts');
    await api('POST', `/chat/conversations/${id}/read`, bob);
    await none;
  });
});

describe('Chat sockets: replies and reactions', () => {
  it('delivers populated replyTo on chat:message and broadcasts reactions via chat:message-updated', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const aliceSocket = await connected(alice);
    const bobSocket = await connected(bob);

    const first = (
      await api('POST', `/chat/conversations/${id}/messages`, alice, {
        body: 'Parent text',
        clientId: cid(),
      })
    ).body.data.message;

    const aliceReplyEvent = waitFor(aliceSocket, 'chat:message');
    const bobReplyEvent = waitFor(bobSocket, 'chat:message');
    const replyRes = await api('POST', `/chat/conversations/${id}/messages`, bob, {
      body: 'Child reply',
      replyTo: first._id,
      clientId: cid(),
    });
    assert.equal(replyRes.status, 201);

    const [aMsg, bMsg] = await Promise.all([aliceReplyEvent, bobReplyEvent]);
    assert.equal(aMsg.message.replyTo._id, first._id);
    assert.equal(aMsg.message.replyTo.body, 'Parent text');
    assert.equal(bMsg.message.replyTo._id, first._id);

    const aliceReactEvent = waitFor(aliceSocket, 'chat:message-updated');
    const bobReactEvent = waitFor(bobSocket, 'chat:message-updated');
    await api('PUT', `/chat/conversations/${id}/messages/${first._id}/reaction`, bob, {
      emoji: '🔥',
    });

    const [aUpdated, bUpdated] = await Promise.all([aliceReactEvent, bobReactEvent]);
    assert.deepEqual(aUpdated.message.reactions, [{ user: bob._id, emoji: '🔥' }]);
    assert.deepEqual(bUpdated.message.reactions, [{ user: bob._id, emoji: '🔥' }]);
    assert.ok(aUpdated.message.receipt);
    assert.equal('receipt' in bUpdated.message, false);
  });

  it('editing or deleting in an ignored chat emits nothing to the ignoring recipient (H7)', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'original',
      clientId: cid(),
    });
    const id = start.body.data.conversation._id;
    const msgId = start.body.data.message._id;
    await api('POST', `/chat/conversations/${id}/ignore`, bob);

    const bobSocket = await connected(bob);
    const noEdit = expectNone(bobSocket, 'chat:message-updated');
    const noDel = expectNone(bobSocket, 'chat:message-deleted');
    const noConv = expectNone(bobSocket, 'chat:conversation');

    const edited = await api('PATCH', `/chat/conversations/${id}/messages/${msgId}`, alice, {
      body: 'edited',
    });
    assert.equal(edited.status, 200);
    const deleted = await api('DELETE', `/chat/conversations/${id}/messages/${msgId}`, alice);
    assert.equal(deleted.status, 200);

    await Promise.all([noEdit, noDel, noConv]);
  });
});
