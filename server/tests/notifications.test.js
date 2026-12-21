import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { io as connectClient } from 'socket.io-client';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Comment, Community, Notification, Post, User, Vote } from '../src/models/index.js';
import { closeSocket, initSocket } from '../src/realtime/socket.js';
import { extractMentions } from '../src/services/notification.service.js';

describe('extractMentions', () => {
  it('finds u/ and /u/ mentions once each, ignoring case', () => {
    assert.deepEqual(extractMentions('Hi u/Alice and /u/bob_1, (u/alice)! u/carol.'), [
      'alice',
      'bob_1',
      'carol',
    ]);
  });

  it('ignores links, other words and names that are too short or long', () => {
    const long = 'a'.repeat(31);
    assert.deepEqual(extractMentions(`https://x.app/u/alice menu/bob u/ab u/${long} @carol`), []);
  });

  it('caps the number of people one text can notify', () => {
    const text = Array.from({ length: 30 }, (_, i) => `u/user_${i}`).join(' ');
    assert.equal(extractMentions(text).length, 10);
  });
});

describe('Notifications', () => {
  let replSet;
  let server;
  let origin;
  let clients = [];
  let alice;
  let bob;
  let carol;
  let post;

  function tokenFor(user) {
    return jwt.sign({ sub: String(user._id) }, env.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: '15m',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    });
  }

  async function call(method, path, user, body) {
    const res = await fetch(`${origin}/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  async function comment(user, content, parentCommentId = null) {
    const res = await call('POST', `/posts/${post._id}/comments`, user, {
      content,
      parentCommentId,
    });
    assert.equal(res.status, 201);
    return res.body.data;
  }

  const inbox = async (user) => (await call('GET', '/notifications', user)).body;

  async function connect(user) {
    const client = connectClient(origin, {
      auth: { token: tokenFor(user) },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    clients.push(client);
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }

  function nextEvent(client, event) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 3000);
      client.once(event, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      await mongoose.connect(replSet.getUri());
      await Promise.all(
        [User, Community, Post, Comment, Vote, Notification].map((Model) => Model.init())
      );
      server = createApp().listen(0, '127.0.0.1');
      await once(server, 'listening');
      await initSocket(server, { redisUrl: '' });
      origin = `http://127.0.0.1:${server.address().port}`;
    },
    { timeout: 300000 }
  );

  after(async () => {
    await closeSocket();
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all(
      [User, Community, Post, Comment, Vote, Notification].map((Model) => Model.deleteMany({}))
    );
    [alice, bob, carol] = await User.create(
      ['alice', 'bob', 'carol'].map((username) => ({
        username,
        email: `${username}@example.com`,
        passwordHash: 'x',
      }))
    );
    const community = await Community.create({ name: 'webdev', creator: alice._id });
    post = await Post.create({ title: 'Hello', author: alice._id, community: community._id });
  });

  afterEach(() => {
    clients.forEach((client) => client.disconnect());
    clients = [];
  });

  it('requires sign-in', async () => {
    assert.equal((await call('GET', '/notifications')).status, 401);
    assert.equal((await call('POST', '/notifications/read-all')).status, 401);
  });

  it('tells the post author about a comment, and a commenter about a reply', async () => {
    const top = await comment(bob, 'Nice post');
    const reply = await comment(carol, 'Agreed', top._id);

    const forAlice = await inbox(alice);
    assert.equal(forAlice.unreadCount, 1);
    assert.equal(forAlice.data.length, 1);
    const [n] = forAlice.data;
    assert.equal(n.type, 'reply');
    assert.equal(n.target, 'post');
    assert.equal(n.read, false);
    assert.equal(n.actor.username, 'bob');
    assert.deepEqual(n.post, { _id: String(post._id), title: 'Hello', communityName: 'webdev' });
    assert.equal(n.commentId, top._id);

    const forBob = await inbox(bob);
    assert.equal(forBob.data.length, 1);
    assert.equal(forBob.data[0].target, 'comment');
    assert.equal(forBob.data[0].actor.username, 'carol');
    assert.equal(forBob.data[0].commentId, reply._id);
  });

  it('never notifies people about their own activity', async () => {
    const top = await comment(alice, 'My own post, u/alice');
    await comment(alice, 'My own comment', top._id);
    assert.equal((await inbox(alice)).data.length, 0);
  });

  it('sends one notification when a reply also mentions its recipient', async () => {
    await comment(bob, 'Hey u/alice and u/carol and u/nobody_here');
    const forAlice = await inbox(alice);
    assert.deepEqual(
      forAlice.data.map((n) => n.type),
      ['reply']
    );
    const forCarol = await inbox(carol);
    assert.equal(forCarol.data[0].type, 'mention');
    assert.equal(forCarol.data[0].target, 'comment');
  });

  it('notifies mentions in new posts, and only newly added ones on edits', async () => {
    const created = await call('POST', '/communities/webdev/posts', alice, {
      title: 'Shout-out',
      type: 'text',
      content: 'Thanks u/bob',
    });
    assert.equal(created.status, 201);
    const id = created.body.data._id;
    assert.equal((await inbox(bob)).data[0].target, 'post');

    await call('PATCH', `/posts/${id}`, alice, { content: 'Thanks u/bob and u/carol' });
    assert.equal((await inbox(bob)).data.length, 1);
    assert.equal((await inbox(carol)).data.length, 1);

    const own = await comment(alice, 'Hello');
    await call('PATCH', `/comments/${own._id}`, alice, { content: 'Hello u/bob' });
    assert.equal((await inbox(bob)).data.length, 2);
  });

  it('celebrates an upvote milestone once, even if votes move back and forth', async () => {
    await Post.updateOne({ _id: post._id }, { upvoteCount: 9, score: 9 });
    await call('PUT', `/posts/${post._id}/vote`, bob, { value: 1 });
    await call('PUT', `/posts/${post._id}/vote`, bob, { value: 0 });
    await call('PUT', `/posts/${post._id}/vote`, bob, { value: 1 });
    await call('PUT', `/posts/${post._id}/vote`, carol, { value: 1 });

    const { data } = await inbox(alice);
    assert.equal(data.length, 1);
    assert.equal(data[0].type, 'milestone');
    assert.equal(data[0].milestone, 10);
    assert.equal(data[0].actor, null);
  });

  it('respects the settings, which stay private', async () => {
    const saved = await call('PATCH', '/users/me', alice, {
      notificationPrefs: { replies: false },
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.data.notificationPrefs, {
      replies: false,
      upvotes: true,
      mentions: true,
    });
    const bad = await call('PATCH', '/users/me', alice, { notificationPrefs: { replies: 'no' } });
    assert.equal(bad.status, 400);

    await comment(bob, 'Nice post');
    assert.equal((await inbox(alice)).data.length, 0);
    await comment(bob, 'Nice post, u/alice');
    assert.equal((await inbox(alice)).data[0].type, 'mention');

    const profile = await call('GET', '/users/alice', bob);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.data.notificationPrefs, undefined);
  });

  it('marks one or all as read, for the owner only', async () => {
    await comment(bob, 'One');
    await comment(bob, 'Two');
    await comment(bob, 'Three');
    const [first] = (await inbox(alice)).data;

    assert.equal((await call('POST', `/notifications/${first._id}/read`, bob)).status, 404);
    assert.equal((await call('POST', '/notifications/nope/read', alice)).status, 400);

    const one = await call('POST', `/notifications/${first._id}/read`, alice);
    assert.deepEqual(one.body.data, { unreadCount: 2 });
    const again = await call('POST', `/notifications/${first._id}/read`, alice);
    assert.deepEqual(again.body.data, { unreadCount: 2 });

    const all = await call('POST', '/notifications/read-all', alice);
    assert.deepEqual(all.body.data, { unreadCount: 0 });
    assert.ok((await inbox(alice)).data.every((n) => n.read));
  });

  it('paginates newest first', async () => {
    const ids = [];
    for (const text of ['One', 'Two', 'Three']) ids.unshift((await comment(bob, text))._id);
    const page1 = (await call('GET', '/notifications?limit=2', alice)).body;
    assert.equal(page1.pagination.hasMore, true);
    const cursor = page1.pagination.nextCursor;
    const page2 = (await call('GET', `/notifications?limit=2&cursor=${cursor}`, alice)).body;
    assert.equal(page2.pagination.hasMore, false);
    assert.deepEqual(
      [...page1.data, ...page2.data].map((n) => n.commentId),
      ids
    );
  });

  it('withdraws notifications when the comment or post goes away', async () => {
    const top = await comment(bob, 'Spam');
    await call('DELETE', `/comments/${top._id}`, bob);
    assert.equal((await inbox(alice)).data.length, 0);

    const abuse = await comment(bob, 'Rude to u/carol');
    assert.equal((await inbox(carol)).data.length, 1);
    await call('POST', `/comments/${abuse._id}/remove`, alice, {});
    assert.equal((await inbox(carol)).data.length, 0);

    await comment(bob, 'Hello u/carol');
    assert.equal((await inbox(carol)).unreadCount, 1);
    await call('DELETE', `/posts/${post._id}`, alice);
    assert.equal((await inbox(carol)).unreadCount, 0);
  });

  it('pushes new, read and withdrawn notifications live to the recipient only', async () => {
    const aliceTab = await connect(alice);
    const bobTab = await connect(bob);
    let leaked = false;
    bobTab.on('notification:new', () => {
      leaked = true;
    });

    const arrived = nextEvent(aliceTab, 'notification:new');
    const top = await comment(bob, 'Live!');
    const event = await arrived;
    assert.equal(event.unreadCount, 1);
    assert.equal(event.notification.actor.username, 'bob');
    assert.equal(event.notification.commentId, top._id);

    const read = nextEvent(aliceTab, 'notification:read');
    await call('POST', `/notifications/${event.notification._id}/read`, alice);
    assert.deepEqual(await read, { id: event.notification._id, unreadCount: 0 });

    const refresh = nextEvent(aliceTab, 'notification:refresh');
    await call('DELETE', `/comments/${top._id}`, bob);
    await refresh;
    assert.equal(leaked, false);
  });
});
