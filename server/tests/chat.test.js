import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { once } from 'node:events';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Conversation, Message, User } from '../src/models/index.js';
import {
  chatMessageRateLimiter,
  chatStartRateLimiter,
} from '../src/schemas/middleware/rateLimit.js';

let replSet;
let server;
let baseUrl;
let clientCounter = 0;

const cid = () => `client-${Date.now()}-${(clientCounter += 1)}`;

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
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  },
  { timeout: 300000 }
);

after(async () => {
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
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

async function makeUser(username) {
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

async function startChat(from, toUsername, body = 'hi', clientId = cid()) {
  return api('POST', '/chat/conversations', from, { username: toUsername, body, clientId });
}

async function acceptedChat(a, b) {
  const res = await startChat(a, b.username);
  const id = res.body.data.conversation._id;
  await Conversation.updateOne({ _id: id }, { $set: { status: 'accepted' } });
  return id;
}

async function unreadFor(conversationId, userId) {
  const conversation = await Conversation.findById(conversationId);
  return conversation.unreadCounts.get(String(userId)) || 0;
}

describe('Chat: start a conversation', () => {
  it('start creates a pending conversation and first message', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');

    const res = await startChat(alice, 'bob', 'hi', 'c-0000001');

    assert.equal(res.status, 201);
    const { conversation, message } = res.body.data;
    assert.equal(conversation.status, 'pending');
    assert.equal(conversation.isRequester, true);
    assert.equal(conversation.otherUser.username, 'bob');
    assert.equal(message.body, 'hi');
    assert.equal(message.clientId, 'c-0000001');
    assert.equal(message.sender, alice._id);
    assert.equal(await unreadFor(conversation._id, bob._id), 1);
  });

  it('start again returns the same conversation', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');

    const first = await startChat(alice, 'bob');
    const second = await startChat(alice, 'bob', 'another');

    assert.equal(second.status, 200);
    assert.equal(second.body.data.conversation._id, first.body.data.conversation._id);
    assert.equal(second.body.data.message, null);
    assert.equal(await Message.countDocuments(), 1);
  });

  it('start repeat with the same clientId returns the original message', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');

    const first = await startChat(alice, 'bob', 'hi', 'same-client-1');
    const repeat = await startChat(alice, 'bob', 'hi', 'same-client-1');

    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.data.message._id, first.body.data.message._id);
    assert.equal(await Message.countDocuments(), 1);
  });

  it('simultaneous starts create one conversation', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');

    const results = await Promise.all([startChat(alice, 'bob'), startChat(bob, 'alice')]);

    for (const res of results) assert.ok([200, 201].includes(res.status), String(res.status));
    assert.equal(await Conversation.countDocuments(), 1);
  });

  it('username is case-insensitive; unknown user is 404', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');

    assert.equal((await startChat(alice, 'BOB')).status, 201);
    const missing = await startChat(alice, 'nobody');
    assert.equal(missing.status, 404);
  });

  it('cannot chat with yourself', async () => {
    const alice = await makeUser('alice');
    const res = await startChat(alice, 'alice');
    assert.equal(res.status, 400);
  });

  it('requires auth', async () => {
    await makeUser('bob');
    const res = await api('POST', '/chat/conversations', null, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    assert.equal(res.status, 401);
  });
});

describe('Chat: send messages', () => {
  it('cannot send while pending', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await startChat(alice, 'bob');
    const id = start.body.data.conversation._id;

    for (const user of [alice, bob]) {
      const res = await api('POST', `/chat/conversations/${id}/messages`, user, {
        body: 'more',
        clientId: cid(),
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'CHAT_NOT_ACCEPTED');
    }
  });

  it('send in accepted chat', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const before = await unreadFor(id, bob._id);

    const res = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'hello there',
      clientId: cid(),
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.message.body, 'hello there');
    const conversation = await Conversation.findById(id);
    assert.equal(conversation.lastMessage.body, 'hello there');
    assert.equal(await unreadFor(id, bob._id), before + 1);
  });

  it('send is idempotent', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const before = await unreadFor(id, bob._id);
    const payload = { body: 'once', clientId: cid() };

    const first = await api('POST', `/chat/conversations/${id}/messages`, alice, payload);
    const second = await api('POST', `/chat/conversations/${id}/messages`, alice, payload);

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.data.message._id, first.body.data.message._id);
    assert.equal(await Message.countDocuments({ clientId: payload.clientId }), 1);
    assert.equal(await unreadFor(id, bob._id), before + 1);
  });

  it('simultaneous identical sends store one message', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const payload = { body: 'race', clientId: cid() };

    const results = await Promise.all([
      api('POST', `/chat/conversations/${id}/messages`, alice, payload),
      api('POST', `/chat/conversations/${id}/messages`, alice, payload),
    ]);

    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    assert.equal(await Message.countDocuments({ clientId: payload.clientId }), 1);
  });

  it('clientId reused in another conversation is 409', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const carol = await makeUser('carol');
    const withBob = await acceptedChat(alice, bob);
    const withCarol = await acceptedChat(alice, carol);
    const clientId = cid();

    await api('POST', `/chat/conversations/${withBob}/messages`, alice, { body: 'a', clientId });
    const res = await api('POST', `/chat/conversations/${withCarol}/messages`, alice, {
      body: 'a',
      clientId,
    });

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'IDEMPOTENCY_CONFLICT');
  });

  it('outsider gets 404', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const carol = await makeUser('carol');
    const id = await acceptedChat(alice, bob);

    const res = await api('POST', `/chat/conversations/${id}/messages`, carol, {
      body: 'let me in',
      clientId: cid(),
    });
    assert.equal(res.status, 404);
  });

  it('validation rejects empty, too long, and missing clientId', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const path = `/chat/conversations/${id}/messages`;

    assert.equal((await api('POST', path, alice, { body: '   ', clientId: cid() })).status, 400);
    assert.equal(
      (await api('POST', path, alice, { body: 'x'.repeat(2001), clientId: cid() })).status,
      400
    );
    assert.equal((await api('POST', path, alice, { body: 'ok' })).status, 400);
    assert.equal(
      (await api('POST', path, alice, { body: 'x'.repeat(2000), clientId: cid() })).status,
      201
    );
  });

  it('rate limit rejects the 11th quick message', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const path = `/chat/conversations/${id}/messages`;

    for (let i = 0; i < 10; i += 1) {
      assert.equal(
        (await api('POST', path, alice, { body: `m${i}`, clientId: cid() })).status,
        201
      );
    }
    assert.equal((await api('POST', path, alice, { body: 'm10', clientId: cid() })).status, 429);
  });

  it('invalid messages do not use up the message rate limit', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const path = `/chat/conversations/${id}/messages`;

    for (let i = 0; i < 10; i += 1) {
      assert.equal((await api('POST', path, alice, { body: 'no client id' })).status, 400);
    }
    assert.equal((await api('POST', path, alice, { body: 'ok', clientId: cid() })).status, 201);
  });

  it('invalid start requests do not use up the start rate limit', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');

    for (let i = 0; i < 5; i += 1) {
      assert.equal(
        (await api('POST', '/chat/conversations', alice, { username: 'bob', body: 'hi' })).status,
        400
      );
    }
    assert.equal((await startChat(alice, 'bob')).status, 201);
  });
});

async function pendingChat(from, to) {
  const res = await startChat(from, to.username);
  return res.body.data.conversation._id;
}

async function send(user, id, body = 'msg') {
  return api('POST', `/chat/conversations/${id}/messages`, user, { body, clientId: cid() });
}

describe('Chat: requests', () => {
  it('requests folder shows pending requests to the recipient only', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    await pendingChat(alice, bob);

    const bobRequests = await api('GET', '/chat/conversations?folder=requests', bob);
    const bobChats = await api('GET', '/chat/conversations?folder=chats', bob);
    const aliceChats = await api('GET', '/chat/conversations', alice);

    assert.equal(bobRequests.body.data.length, 1);
    assert.equal(bobRequests.body.data[0].otherUser.username, 'alice');
    assert.equal(bobChats.body.data.length, 0);
    assert.equal(aliceChats.body.data.length, 1);
    assert.equal(aliceChats.body.data[0].status, 'pending');
    assert.equal(aliceChats.body.data[0].isRequester, true);
  });

  it('accept moves the request into chats and allows sending', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);

    const res = await api('POST', `/chat/conversations/${id}/accept`, bob);

    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'accepted');
    assert.equal(res.body.data.unreadCount, 0);
    const bobChats = await api('GET', '/chat/conversations?folder=chats', bob);
    assert.equal(bobChats.body.data.length, 1);
    assert.equal((await send(alice, id)).status, 201);
    assert.equal((await send(bob, id)).status, 201);
  });

  it('only the recipient can accept or ignore', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);

    assert.equal((await api('POST', `/chat/conversations/${id}/accept`, alice)).status, 403);
    assert.equal((await api('POST', `/chat/conversations/${id}/ignore`, alice)).status, 403);
    assert.equal((await api('POST', `/chat/conversations/${id}/accept`, bob)).status, 200);
    assert.equal((await api('POST', `/chat/conversations/${id}/accept`, bob)).status, 400);
  });

  it('ignore hides the request from the recipient only', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);

    const ignored = await api('POST', `/chat/conversations/${id}/ignore`, bob);
    assert.equal(ignored.status, 200);

    assert.equal(
      (await api('GET', '/chat/conversations?folder=requests', bob)).body.data.length,
      0
    );
    assert.equal((await api('GET', '/chat/conversations?folder=chats', bob)).body.data.length, 0);
    assert.equal((await api('GET', '/chat/conversations/with/alice', bob)).status, 404);

    const aliceChats = await api('GET', '/chat/conversations', alice);
    assert.equal(aliceChats.body.data.length, 1);
    assert.equal(aliceChats.body.data[0].status, 'pending');
    assert.equal((await api('GET', '/chat/conversations/with/bob', alice)).status, 200);

    assert.equal((await api('POST', `/chat/conversations/${id}/accept`, bob)).status, 400);
  });

  it('recipient can read a pending request messages', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);

    const res = await api('GET', `/chat/conversations/${id}/messages`, bob);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 1);
    assert.equal(res.body.data[0].body, 'hi');
  });
});

describe('Chat: unread and read state', () => {
  it('unread summary follows requests, messages and reads', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);

    assert.deepEqual((await api('GET', '/chat/unread', bob)).body.data, { chats: 0, requests: 1 });

    await api('POST', `/chat/conversations/${id}/accept`, bob);
    await send(alice, id, 'one');
    await send(alice, id, 'two');
    assert.deepEqual((await api('GET', '/chat/unread', bob)).body.data, { chats: 2, requests: 0 });

    const read = await api('POST', `/chat/conversations/${id}/read`, bob);
    assert.equal(read.status, 200);
    assert.equal(read.body.data.unreadCount, 0);
    assert.deepEqual((await api('GET', '/chat/unread', bob)).body.data, { chats: 0, requests: 0 });
  });
});

describe('Chat: lists and history', () => {
  it('list is sorted by latest message and paginates', async () => {
    const alice = await makeUser('alice');
    const others = [await makeUser('bob'), await makeUser('carol'), await makeUser('dave')];
    const ids = [];
    for (const other of others) ids.push(await acceptedChat(alice, other));
    await send(alice, ids[0], 'bump bob to the top');

    const page1 = await api('GET', '/chat/conversations?limit=2', alice);
    assert.equal(page1.status, 200);
    assert.deepEqual(
      page1.body.data.map((c) => c.otherUser.username),
      ['bob', 'dave']
    );
    assert.equal(page1.body.pagination.hasMore, true);

    const cursor = encodeURIComponent(page1.body.pagination.nextCursor);
    const page2 = await api('GET', `/chat/conversations?limit=2&cursor=${cursor}`, alice);
    assert.deepEqual(
      page2.body.data.map((c) => c.otherUser.username),
      ['carol']
    );
    assert.equal(page2.body.pagination.hasMore, false);
  });

  it('history returns newest first with a cursor', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    for (let i = 1; i <= 4; i += 1) await send(alice, id, `m${i}`);

    const seen = [];
    let cursor = '';
    for (let page = 0; page < 3; page += 1) {
      const res = await api(
        'GET',
        `/chat/conversations/${id}/messages?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        alice
      );
      assert.equal(res.status, 200);
      seen.push(...res.body.data.map((m) => m.body));
      cursor = res.body.pagination.nextCursor;
    }

    assert.deepEqual(seen, ['m4', 'm3', 'm2', 'm1', 'hi']);
    assert.equal(cursor, null);
  });

  it('get one conversation and find by username', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);

    const one = await api('GET', `/chat/conversations/${id}`, bob);
    assert.equal(one.status, 200);
    assert.equal(one.body.data.otherUser.username, 'alice');

    const found = await api('GET', '/chat/conversations/with/ALICE', bob);
    assert.equal(found.status, 200);
    assert.equal(found.body.data._id, id);

    await makeUser('carol');
    assert.equal((await api('GET', '/chat/conversations/with/carol', bob)).status, 404);
    assert.equal((await api('GET', '/chat/conversations/with/nobody', bob)).status, 404);
  });
});

describe('Chat: access and validation', () => {
  it('outsider gets 404 everywhere', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const carol = await makeUser('carol');
    const id = await pendingChat(alice, bob);

    for (const [method, path] of [
      ['GET', `/chat/conversations/${id}`],
      ['GET', `/chat/conversations/${id}/messages`],
      ['POST', `/chat/conversations/${id}/accept`],
      ['POST', `/chat/conversations/${id}/ignore`],
      ['POST', `/chat/conversations/${id}/read`],
    ]) {
      const res = await api(method, path, carol);
      assert.equal(res.status, 404, `${method} ${path}`);
    }
    assert.equal((await api('GET', '/chat/conversations/with/alice', carol)).status, 404);
  });

  it('malformed id is 400', async () => {
    const alice = await makeUser('alice');
    const res = await api('GET', '/chat/conversations/not-an-id', alice);
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  it('bad folder is 400', async () => {
    const alice = await makeUser('alice');
    assert.equal((await api('GET', '/chat/conversations?folder=spam', alice)).status, 400);
  });

  it('list endpoints require auth', async () => {
    assert.equal((await api('GET', '/chat/conversations')).status, 401);
    assert.equal((await api('GET', '/chat/unread')).status, 401);
  });
});

describe('Chat: starting again after ignoring', () => {
  it('the recipient who ignored can start again, which becomes a new request from them', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);
    await api('POST', `/chat/conversations/${id}/ignore`, bob);

    const res = await startChat(bob, 'alice', 'sorry, hi!');

    assert.equal(res.status, 201);
    assert.equal(res.body.data.conversation._id, id);
    assert.equal(res.body.data.conversation.status, 'pending');
    assert.equal(res.body.data.conversation.isRequester, true);
    assert.equal(res.body.data.message.body, 'sorry, hi!');

    const aliceRequests = await api('GET', '/chat/conversations?folder=requests', alice);
    assert.equal(aliceRequests.body.data.length, 1);
    assert.equal(aliceRequests.body.data[0].lastMessage.body, 'sorry, hi!');
    assert.deepEqual((await api('GET', '/chat/unread', alice)).body.data, {
      chats: 0,
      requests: 1,
    });

    const accepted = await api('POST', `/chat/conversations/${id}/accept`, alice);
    assert.equal(accepted.status, 200);
    assert.equal((await send(bob, id, 'now we talk')).status, 201);
  });

  it('the ignored requester starting again changes nothing', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);
    await api('POST', `/chat/conversations/${id}/ignore`, bob);

    const res = await startChat(alice, 'bob', 'hello again?');

    assert.equal(res.status, 200);
    assert.equal(res.body.data.message, null);
    assert.equal(res.body.data.conversation.status, 'pending');
    assert.equal(
      (await api('GET', '/chat/conversations?folder=requests', bob)).body.data.length,
      0
    );
  });
});

describe('Chat: deleting messages', () => {
  const del = (user, id, messageId) =>
    api('DELETE', `/chat/conversations/${id}/messages/${messageId}`, user);

  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    return { alice, bob, id };
  }

  it('the sender deletes their message for everyone and its text is erased', async () => {
    const { alice, bob, id } = await setup();
    const sent = (await send(alice, id, 'secret')).body.data.message;

    const res = await del(alice, id, sent._id);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.message.deleted, true);
    assert.equal(res.body.data.message.body, '');

    for (const viewer of [alice, bob]) {
      const history = (await api('GET', `/chat/conversations/${id}/messages`, viewer)).body.data;
      const shown = history.find((m) => m._id === sent._id);
      assert.equal(shown.deleted, true);
      assert.equal(shown.body, '');
    }
    assert.equal((await Message.findById(sent._id)).body, '');
  });

  it('only the sender can delete: the other person gets 403 and the message stays', async () => {
    const { alice, bob, id } = await setup();
    const sent = (await send(alice, id, 'keep me')).body.data.message;

    assert.equal((await del(bob, id, sent._id)).status, 403);
    assert.equal((await Message.findById(sent._id)).body, 'keep me');
  });

  it('outsiders get 404, and so does a message that is not in this conversation', async () => {
    const { alice, bob, id } = await setup();
    const carol = await makeUser('carol');
    const sent = (await send(alice, id, 'hi')).body.data.message;
    const otherId = await acceptedChat(alice, carol);
    const elsewhere = (await send(alice, otherId, 'other chat')).body.data.message;

    assert.equal((await del(carol, id, sent._id)).status, 404);
    assert.equal((await del(alice, id, elsewhere._id)).status, 404);
    assert.equal((await del(alice, id, '0123456789abcdef01234567')).status, 404);
    assert.equal((await del(alice, id, 'not-an-id')).status, 400);
    assert.equal((await del(bob, id, 'not-an-id')).status, 400);
  });

  it('deleting twice is fine', async () => {
    const { alice, id } = await setup();
    const sent = (await send(alice, id, 'oops')).body.data.message;
    assert.equal((await del(alice, id, sent._id)).status, 200);
    assert.equal((await del(alice, id, sent._id)).status, 200);
  });

  it('deleting the latest message blanks the chat-list preview', async () => {
    const { alice, bob, id } = await setup();
    await send(alice, id, 'first');
    const last = (await send(alice, id, 'second')).body.data.message;

    await del(alice, id, last._id);

    const view = (await api('GET', `/chat/conversations/${id}`, bob)).body.data;
    assert.equal(view.lastMessage.deleted, true);
    assert.equal(view.lastMessage.body, '');
  });

  it('deleting an older message leaves the preview alone', async () => {
    const { alice, bob, id } = await setup();
    const first = (await send(alice, id, 'first')).body.data.message;
    await send(alice, id, 'second');

    await del(alice, id, first._id);

    const view = (await api('GET', `/chat/conversations/${id}`, bob)).body.data;
    assert.equal(view.lastMessage.body, 'second');
    assert.equal(view.lastMessage.deleted, false);
  });
});

describe('Chat: editing messages', () => {
  const edit = (user, id, messageId, body) =>
    api('PATCH', `/chat/conversations/${id}/messages/${messageId}`, user, { body });

  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = (await send(alice, id, 'helo')).body.data.message;
    return { alice, bob, id, sent };
  }

  it('the sender edits their message and both see the new text marked edited', async () => {
    const { alice, bob, id, sent } = await setup();

    const res = await edit(alice, id, sent._id, 'hello');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.message.body, 'hello');
    assert.equal(res.body.data.message.edited, true);

    const history = (await api('GET', `/chat/conversations/${id}/messages`, bob)).body.data;
    const shown = history.find((m) => m._id === sent._id);
    assert.equal(shown.body, 'hello');
    assert.equal(shown.edited, true);
  });

  it('a message that was never edited is not marked edited', async () => {
    const { alice, sent } = await setup();
    assert.equal(sent.edited, false);
    assert.ok(alice);
  });

  it('only the sender can edit', async () => {
    const { bob, id, sent } = await setup();
    assert.equal((await edit(bob, id, sent._id, 'hacked')).status, 403);
    assert.equal((await Message.findById(sent._id)).body, 'helo');
  });

  it('outsiders and unknown messages get 404', async () => {
    const { id, sent, alice } = await setup();
    const carol = await makeUser('carol');
    assert.equal((await edit(carol, id, sent._id, 'x')).status, 404);
    assert.equal((await edit(alice, id, '0123456789abcdef01234567', 'x')).status, 404);
  });

  it('a deleted message cannot be edited', async () => {
    const { alice, id, sent } = await setup();
    await api('DELETE', `/chat/conversations/${id}/messages/${sent._id}`, alice);
    assert.equal((await edit(alice, id, sent._id, 'back again')).status, 400);
    assert.equal((await Message.findById(sent._id)).body, '');
  });

  it('rejects an empty or too-long edit', async () => {
    const { alice, id, sent } = await setup();
    assert.equal((await edit(alice, id, sent._id, '   ')).status, 400);
    assert.equal((await edit(alice, id, sent._id, 'x'.repeat(2001))).status, 400);
  });

  it('editing the latest message updates the chat-list preview', async () => {
    const { alice, bob, id, sent } = await setup();
    await edit(alice, id, sent._id, 'hello');
    const view = (await api('GET', `/chat/conversations/${id}`, bob)).body.data;
    assert.equal(view.lastMessage.body, 'hello');
  });

  it('editing an older message leaves the preview alone', async () => {
    const { alice, bob, id, sent } = await setup();
    await send(alice, id, 'newer');
    await edit(alice, id, sent._id, 'hello');
    const view = (await api('GET', `/chat/conversations/${id}`, bob)).body.data;
    assert.equal(view.lastMessage.body, 'newer');
  });
});

describe('Chat: message info (sent, delivered, seen)', () => {
  const info = (user, id, messageId) =>
    api('GET', `/chat/conversations/${id}/messages/${messageId}`, user);

  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = (await send(alice, id, 'hello')).body.data.message;
    return { alice, bob, id, sent };
  }

  it('a fresh message is sent but not yet delivered or seen', async () => {
    const { alice, id, sent } = await setup();
    const res = await info(alice, id, sent._id);
    assert.equal(res.status, 200);
    assert.ok(res.body.data.info.sentAt);
    assert.equal(res.body.data.info.deliveredAt, null);
    assert.equal(res.body.data.info.readAt, null);
  });

  it('it counts as delivered once the other person loads the conversation', async () => {
    const { alice, bob, id, sent } = await setup();
    await api('GET', `/chat/conversations/${id}/messages`, bob);

    const { info: shown } = (await info(alice, id, sent._id)).body.data;
    assert.ok(shown.deliveredAt);
    assert.equal(shown.readAt, null);
  });

  it('loading your own history does not mark your own messages delivered', async () => {
    const { alice, id, sent } = await setup();
    await api('GET', `/chat/conversations/${id}/messages`, alice);
    assert.equal((await info(alice, id, sent._id)).body.data.info.deliveredAt, null);
  });

  it('it counts as seen (and delivered) when the other person marks the chat read', async () => {
    const { alice, bob, id, sent } = await setup();
    await api('POST', `/chat/conversations/${id}/read`, bob);

    const { info: shown } = (await info(alice, id, sent._id)).body.data;
    assert.ok(shown.readAt);
    assert.ok(shown.deliveredAt);
  });

  it('messages sent after reading stay unseen', async () => {
    const { alice, bob, id } = await setup();
    await api('POST', `/chat/conversations/${id}/read`, bob);
    const later = (await send(alice, id, 'later')).body.data.message;
    assert.equal((await info(alice, id, later._id)).body.data.info.readAt, null);
  });

  it('accepting a request counts as seeing the request message', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const start = await startChat(alice, 'bob');
    const id = start.body.data.conversation._id;
    const first = start.body.data.message;
    await api('POST', `/chat/conversations/${id}/accept`, bob);

    assert.ok((await info(alice, id, first._id)).body.data.info.readAt);
  });

  it('shows when a message was edited', async () => {
    const { alice, id, sent } = await setup();
    await api('PATCH', `/chat/conversations/${id}/messages/${sent._id}`, alice, { body: 'hi' });
    assert.ok((await info(alice, id, sent._id)).body.data.info.editedAt);
  });

  it('only the sender can see it: the other person gets 403, outsiders and unknown ids 404', async () => {
    const { bob, id, sent, alice } = await setup();
    const carol = await makeUser('carol');
    assert.equal((await info(bob, id, sent._id)).status, 403);
    assert.equal((await info(carol, id, sent._id)).status, 404);
    assert.equal((await info(alice, id, '0123456789abcdef01234567')).status, 404);
    assert.equal((await info(alice, id, 'not-an-id')).status, 400);
  });

  it('the history never includes delivered or seen times', async () => {
    const { alice, id } = await setup();
    const history = (await api('GET', `/chat/conversations/${id}/messages`, alice)).body.data;
    assert.equal('readAt' in history[0], false);
    assert.equal('deliveredAt' in history[0], false);
  });
});

describe('Chat: seen ticks (receipt on your own messages)', () => {
  async function setup() {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);
    const sent = (await send(alice, id, 'hello')).body.data.message;
    return { alice, bob, id, sent };
  }
  const historyOf = async (user, id) =>
    (await api('GET', `/chat/conversations/${id}/messages`, user)).body.data;

  it('a new message comes back with receipt "sent" for its sender', async () => {
    const { sent } = await setup();
    assert.equal(sent.receipt, 'sent');
  });

  it('only the sender sees a receipt on their messages', async () => {
    const { bob, id } = await setup();
    const [shown] = await historyOf(bob, id);
    assert.equal('receipt' in shown, false);
  });

  it('goes sent → delivered → seen in the sender’s history', async () => {
    const { alice, bob, id } = await setup();
    assert.equal((await historyOf(alice, id))[0].receipt, 'sent');
    await historyOf(bob, id);
    assert.equal((await historyOf(alice, id))[0].receipt, 'delivered');
    await api('POST', `/chat/conversations/${id}/read`, bob);
    assert.equal((await historyOf(alice, id))[0].receipt, 'seen');
  });

  it('an edit keeps the receipt', async () => {
    const { alice, bob, id, sent } = await setup();
    await api('POST', `/chat/conversations/${id}/read`, bob);
    const res = await api('PATCH', `/chat/conversations/${id}/messages/${sent._id}`, alice, {
      body: 'hello!',
    });
    assert.equal(res.body.data.message.receipt, 'seen');
  });
});

describe('Chat: replies and reactions', () => {
  it('sends a reply with compact replyTo snapshot and updates snapshot when parent is deleted', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);

    const parentRes = await api('POST', `/chat/conversations/${id}/messages`, alice, {
      body: 'Original message',
      clientId: cid(),
    });
    assert.equal(parentRes.status, 201);
    const parent = parentRes.body.data.message;

    const replyRes = await api('POST', `/chat/conversations/${id}/messages`, bob, {
      body: 'Replying to you!',
      replyTo: parent._id,
      clientId: cid(),
    });
    assert.equal(replyRes.status, 201);
    assert.deepEqual(replyRes.body.data.message.replyTo, {
      _id: parent._id,
      sender: alice._id,
      body: 'Original message',
      image: false,
      deleted: false,
    });

    // Reject replying to a message from another conversation
    const carol = await makeUser('carol');
    const otherId = await acceptedChat(alice, carol);
    const crossRes = await api('POST', `/chat/conversations/${otherId}/messages`, alice, {
      body: 'Cross-chat reply',
      replyTo: parent._id,
      clientId: cid(),
    });
    assert.equal(crossRes.status, 404);

    // Deleting parent updates child replyTo snapshot in message history
    await api('DELETE', `/chat/conversations/${id}/messages/${parent._id}`, alice);
    const history = (await api('GET', `/chat/conversations/${id}/messages`, bob)).body.data;
    const child = history.find((m) => m._id === replyRes.body.data.message._id);
    assert.deepEqual(child.replyTo, {
      _id: parent._id,
      sender: alice._id,
      body: '',
      image: false,
      deleted: true,
    });
  });

  it('enforces 1 emoji per user per message, supports toggle/replace/null, and clears on delete', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await acceptedChat(alice, bob);

    const sent = (
      await api('POST', `/chat/conversations/${id}/messages`, alice, {
        body: 'React to me',
        clientId: cid(),
      })
    ).body.data.message;

    // Invalid emoji rejected
    const bad = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, bob, {
      emoji: '🦄',
    });
    assert.equal(bad.status, 400);

    // Bob adds ❤️
    const r1 = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, bob, {
      emoji: '❤️',
    });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.body.data.message.reactions, [{ user: bob._id, emoji: '❤️' }]);

    // Alice also adds ❤️ (both coexist)
    const r2 = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, alice, {
      emoji: '❤️',
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.data.message.reactions.length, 2);

    // Bob switches to 🔥 (replaces his ❤️, keeps Alice's ❤️)
    const r3 = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, bob, {
      emoji: '🔥',
    });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.body.data.message.reactions, [
      { user: bob._id, emoji: '🔥' },
      { user: alice._id, emoji: '❤️' },
    ]);

    // Bob taps 🔥 again → toggles off
    const r4 = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, bob, {
      emoji: '🔥',
    });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.body.data.message.reactions, [{ user: alice._id, emoji: '❤️' }]);

    // Alice sends null → removes her reaction
    const r5 = await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, alice, {
      emoji: null,
    });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.body.data.message.reactions, []);

    // Add a reaction, then delete message → reactions cleared and further reactions rejected
    await api('PUT', `/chat/conversations/${id}/messages/${sent._id}/reaction`, bob, {
      emoji: '👍',
    });
    const del = await api('DELETE', `/chat/conversations/${id}/messages/${sent._id}`, alice);
    assert.equal(del.status, 200);
    assert.deepEqual(del.body.data.message.reactions, []);

    const afterDelete = await api(
      'PUT',
      `/chat/conversations/${id}/messages/${sent._id}/reaction`,
      bob,
      { emoji: '👍' }
    );
    assert.equal(afterDelete.status, 400);

    // Replying to a deleted message is rejected (H10)
    const replyToDeleted = await api('POST', `/chat/conversations/${id}/messages`, bob, {
      body: 'Trying to reply',
      replyTo: sent._id,
      clientId: cid(),
    });
    assert.equal(replyToDeleted.status, 400);
  });

  it('accepting an ignored request returns 400 without marking messages seen (H7)', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const id = await pendingChat(alice, bob);
    await api('POST', `/chat/conversations/${id}/ignore`, bob);

    const acceptRes = await api('POST', `/chat/conversations/${id}/accept`, bob);
    assert.equal(acceptRes.status, 400);

    const msgs = await api('GET', `/chat/conversations/${id}/messages`, alice);
    assert.equal(msgs.body.data[0].receipt, 'sent');
  });
});
