import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { once } from 'node:events';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { ChatImage, Conversation, Message, User } from '../src/models/index.js';
import { chatMessageRateLimiter } from '../src/schemas/middleware/rateLimit.js';
import { MAX_CHAT_IMAGE_BYTES } from '../src/utils/chatImage.js';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let replSet;
let server;
let baseUrl;
let counter = 0;
let alice;
let bob;
let eve;
let chatId;

const cid = () => `image-client-${(counter += 1)}`;
const picture = (data = PNG) => ({ data, width: 1, height: 1 });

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
  return { _id, token };
}

async function api(method, path, user, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

const send = (user, body) =>
  api('POST', `/chat/conversations/${chatId}/messages`, user, { clientId: cid(), ...body });
const openImage = (user, messageId, conversationId = chatId) =>
  api('GET', `/chat/conversations/${conversationId}/messages/${messageId}/image`, user);

before(
  async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([User.init(), Conversation.init(), Message.init(), ChatImage.init()]);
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
  await Promise.all([
    ChatImage.deleteMany({}),
    Message.deleteMany({}),
    Conversation.deleteMany({}),
    User.deleteMany({}),
  ]);
  chatMessageRateLimiter.reset();
  alice = await makeUser('alice');
  bob = await makeUser('bob');
  eve = await makeUser('eve');
  const chat = await Conversation.create({
    participants: [alice._id, bob._id],
    requestedBy: alice._id,
    status: 'accepted',
  });
  chatId = String(chat._id);
});

describe('Chat images', () => {
  it('sends an image without a caption and both people can open it', async () => {
    const res = await send(alice, { image: picture() });
    assert.equal(res.status, 201);
    const { message } = res.body.data;
    assert.equal(message.body, '');
    assert.deepEqual(message.image, { width: 1, height: 1 });

    for (const user of [alice, bob]) {
      const image = await openImage(user, message._id);
      assert.equal(image.status, 200);
      assert.deepEqual(image.body.data, { mimeType: 'image/png', data: PNG });
    }
  });

  it('keeps the caption, lists no image bytes, and marks the chat preview', async () => {
    await send(alice, { body: 'look', image: picture() });

    const messages = await api('GET', `/chat/conversations/${chatId}/messages`, bob);
    assert.equal(messages.body.data[0].body, 'look');
    assert.deepEqual(messages.body.data[0].image, { width: 1, height: 1 });

    const chat = await api('GET', `/chat/conversations/${chatId}`, bob);
    assert.equal(chat.body.data.lastMessage.image, true);
    assert.equal(chat.body.data.lastMessage.deleted, false);
    assert.equal(chat.body.data.unreadCount, 1);
  });

  it('hides the image from everyone else', async () => {
    const { message } = (await send(alice, { image: picture() })).body.data;
    assert.equal((await openImage(eve, message._id)).status, 404);
    assert.equal((await openImage(null, message._id)).status, 401);

    const other = await Conversation.create({
      participants: [alice._id, eve._id],
      requestedBy: alice._id,
      status: 'accepted',
    });
    assert.equal((await openImage(eve, message._id, String(other._id))).status, 404);
  });

  it('rejects files that are not images, images that are too large, and empty messages', async () => {
    const script = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
    assert.equal((await send(alice, { image: picture(script) })).status, 400);

    const tooLarge = Buffer.concat([
      Buffer.from(PNG, 'base64'),
      Buffer.alloc(MAX_CHAT_IMAGE_BYTES),
    ]).toString('base64');
    assert.equal((await send(alice, { image: picture(tooLarge) })).status, 400);

    assert.equal((await send(alice, { body: '   ' })).status, 400);
    assert.equal(await Message.countDocuments(), 0);
    assert.equal(await ChatImage.countDocuments(), 0);
  });

  it('accepts the largest allowed image', async () => {
    const start = Buffer.from(PNG, 'base64');
    const largest = Buffer.concat([start, Buffer.alloc(MAX_CHAT_IMAGE_BYTES - start.length)]);
    const res = await send(alice, { image: picture(largest.toString('base64')) });
    assert.equal(res.status, 201);
  });

  it('refuses images until the request is accepted', async () => {
    await Conversation.updateOne({ _id: chatId }, { status: 'pending' });
    const res = await send(alice, { image: picture() });
    assert.equal(res.status, 403);
    assert.equal(await ChatImage.countDocuments(), 0);
  });

  it('stores one image when the same message is retried', async () => {
    const clientId = cid();
    const [a, b] = await Promise.all([
      send(alice, { clientId, image: picture() }),
      send(alice, { clientId, image: picture() }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(await Message.countDocuments(), 1);
    assert.equal(await ChatImage.countDocuments(), 1);
  });

  it('deletes the image together with the message', async () => {
    const { message } = (await send(alice, { image: picture() })).body.data;
    const path = `/chat/conversations/${chatId}/messages/${message._id}`;
    assert.equal((await api('DELETE', path, bob)).status, 403);
    assert.equal(await ChatImage.countDocuments(), 1);

    const deleted = await api('DELETE', path, alice);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.data.message.image, null);
    assert.equal(await ChatImage.countDocuments(), 0);
    assert.equal((await openImage(bob, message._id)).status, 404);

    const chat = await api('GET', `/chat/conversations/${chatId}`, bob);
    assert.equal(chat.body.data.lastMessage.deleted, true);
  });

  it('keeps the image when the caption is edited', async () => {
    const { message } = (await send(alice, { image: picture() })).body.data;
    const edited = await api(
      'PATCH',
      `/chat/conversations/${chatId}/messages/${message._id}`,
      alice,
      { body: 'new caption' }
    );
    assert.equal(edited.body.data.message.body, 'new caption');
    assert.deepEqual(edited.body.data.message.image, { width: 1, height: 1 });
    assert.equal((await openImage(bob, message._id)).status, 200);
  });
});
