import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Community, Post, SavedPost, User } from '../src/models/index.js';

function tokenFor(userId) {
  return jwt.sign({ sub: String(userId) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
}

describe('Saved posts', () => {
  let replSet;
  let server;
  let baseUrl;
  let alice;
  let bob;
  let community;

  async function call(method, path, user) {
    const res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers: user ? { Authorization: `Bearer ${tokenFor(user._id)}` } : {},
    });
    return { status: res.status, body: await res.json() };
  }

  function createPost(title, extra = {}) {
    return Post.create({ title, author: bob._id, community: community._id, ...extra });
  }

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      await mongoose.connect(replSet.getUri());
      await Promise.all([User.init(), Community.init(), Post.init(), SavedPost.init()]);

      server = createApp().listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    },
    { timeout: 300000 }
  );

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Community.deleteMany({}),
      Post.deleteMany({}),
      SavedPost.deleteMany({}),
    ]);
    [alice, bob] = await User.create([
      { username: 'alice', email: 'alice@example.com', passwordHash: 'x' },
      { username: 'bob', email: 'bob@example.com', passwordHash: 'x' },
    ]);
    community = await Community.create({ name: 'webdev', creator: bob._id });
  });

  it('requires sign-in on every endpoint', async () => {
    const post = await createPost('Hello');
    assert.equal((await call('PUT', `/posts/${post._id}/save`)).status, 401);
    assert.equal((await call('DELETE', `/posts/${post._id}/save`)).status, 401);
    assert.equal((await call('GET', '/users/me/saved')).status, 401);
    assert.equal((await call('GET', '/users/me/saved/ids')).status, 401);
  });

  it('saves and unsaves idempotently', async () => {
    const post = await createPost('Hello');
    const id = String(post._id);

    for (let i = 0; i < 2; i += 1) {
      const res = await call('PUT', `/posts/${id}/save`, alice);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { postId: id, saved: true });
    }
    assert.equal(await SavedPost.countDocuments(), 1);

    for (let i = 0; i < 2; i += 1) {
      const res = await call('DELETE', `/posts/${id}/save`, alice);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { postId: id, saved: false });
    }
    assert.equal(await SavedPost.countDocuments(), 0);
  });

  it('stores one record when the same save arrives many times at once', async () => {
    const post = await createPost('Hello');
    const results = await Promise.all(
      Array.from({ length: 10 }, () => call('PUT', `/posts/${post._id}/save`, alice))
    );
    assert.ok(results.every((res) => res.status === 200));
    assert.equal(await SavedPost.countDocuments(), 1);
  });

  it('rejects malformed ids and missing, deleted or removed posts', async () => {
    const deleted = await createPost('Deleted', { isDeleted: true });
    const removed = await createPost('Removed', { isRemoved: true });
    assert.equal((await call('PUT', '/posts/nope/save', alice)).status, 400);
    assert.equal(
      (await call('PUT', `/posts/${new mongoose.Types.ObjectId()}/save`, alice)).status,
      404
    );
    assert.equal((await call('PUT', `/posts/${deleted._id}/save`, alice)).status, 404);
    assert.equal((await call('PUT', `/posts/${removed._id}/save`, alice)).status, 404);
  });

  it('lists most recently saved first, as full posts, private to each user', async () => {
    const older = await createPost('Older post');
    const newer = await createPost('Newer post');
    await call('PUT', `/posts/${newer._id}/save`, alice);
    await call('PUT', `/posts/${older._id}/save`, alice);

    const list = await call('GET', '/users/me/saved', alice);
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.data.map((p) => p.title),
      ['Older post', 'Newer post']
    );
    assert.equal(list.body.data[0].author.username, 'bob');
    assert.equal(list.body.data[0].community.name, 'webdev');
    assert.equal(list.body.data[0].userVote, 0);

    const ids = await call('GET', '/users/me/saved/ids', alice);
    assert.deepEqual(ids.body.data, [String(older._id), String(newer._id)]);

    assert.deepEqual((await call('GET', '/users/me/saved', bob)).body.data, []);
    assert.deepEqual((await call('GET', '/users/me/saved/ids', bob)).body.data, []);
  });

  it('paginates without gaps and hides posts deleted or removed after saving', async () => {
    const posts = [];
    for (let i = 0; i < 6; i += 1) {
      const post = await createPost(`Post ${i}`);
      posts.push(post);
      await call('PUT', `/posts/${post._id}/save`, alice);
    }
    await Post.updateOne({ _id: posts[4]._id }, { isDeleted: true });
    await Post.updateOne({ _id: posts[2]._id }, { isRemoved: true });

    const page1 = await call('GET', '/users/me/saved?limit=2', alice);
    assert.deepEqual(
      page1.body.data.map((p) => p.title),
      ['Post 5', 'Post 3']
    );
    assert.equal(page1.body.pagination.hasMore, true);

    const cursor = page1.body.pagination.nextCursor;
    const page2 = await call('GET', `/users/me/saved?limit=2&cursor=${cursor}`, alice);
    assert.deepEqual(
      page2.body.data.map((p) => p.title),
      ['Post 1', 'Post 0']
    );
    assert.deepEqual(page2.body.pagination, { nextCursor: null, hasMore: false, limit: 2 });

    const ids = await call('GET', '/users/me/saved/ids', alice);
    assert.equal(ids.body.data.length, 4);
  });
});
