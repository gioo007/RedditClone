import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import {
  User,
  Community,
  Membership,
  Post,
} from '../src/models/index.js';

describe('Comments and Search Integration', () => {
  let replSet;
  let server;
  let baseUrl;
  let alice;
  let community;
  let post;
  let token;

  // Set up temporary database and test data
  before(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    await mongoose.connect(replSet.getUri());

    const app = createApp();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');

    baseUrl = `http://127.0.0.1:${server.address().port}`;

    alice = await User.create({
      username: 'test_alice',
      email: 'alice@example.com',
      passwordHash: 'hashed_password',
    });

    community = await Community.create({
      name: 'testcommunity',
      title: 'Test Community',
      creator: alice._id,
      memberCount: 1,
    });

    await Membership.create({
      user: alice._id,
      community: community._id,
      role: 'moderator',
    });

    post = await Post.create({
      title: 'Integration Test Post',
      type: 'text',
      content: 'Testing comments and search',
      author: alice._id,
      community: community._id,
    });

    token = jwt.sign(
      { sub: String(alice._id) },
      env.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: '15m',
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
      }
    );
  }, { timeout: 120000 });

  // Clean up after all tests
  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    await mongoose.disconnect();

    if (replSet) await replSet.stop();
  });

  // Helper function for creating comments
  async function createComment(content, parentCommentId) {
    const res = await fetch(
      `${baseUrl}/api/posts/${post._id}/comments`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content,
          parentCommentId,
        }),
      }
    );

    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);

    return body.data;
  }

  // Test 1: Create a comment
  it('creates a comment successfully', async () => {
    const comment = await createComment('Hello Reddit!');

    assert.equal(comment.content, 'Hello Reddit!');
    assert.equal(comment.depth, 0);
    assert.ok(comment._id);
  });

  // Test 2: Retrieve comments
  it('retrieves comments on a post', async () => {
    const comment = await createComment('Visible comment');

    const res = await fetch(
      `${baseUrl}/api/posts/${post._id}/comments`
    );

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.ok(Array.isArray(body.data));
    assert.ok(body.data.some((c) => c._id === comment._id));
  });

  // Test 3: Create a nested reply
  it('creates a nested reply', async () => {
    const parent = await createComment('Parent comment');

    const reply = await createComment(
      'Nested reply',
      parent._id
    );

    assert.equal(reply.content, 'Nested reply');
    assert.equal(reply.depth, 1);
    assert.equal(reply.parentComment, parent._id);
  });

  // Test 4: Edit a comment
  it('allows users to edit their own comments', async () => {
    const comment = await createComment('Original comment');

    const res = await fetch(
      `${baseUrl}/api/comments/${comment._id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content: 'Updated comment',
        }),
      }
    );

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.content, 'Updated comment');
  });

  // Test 5: Delete a comment
  it('allows users to delete their own comments', async () => {
    const comment = await createComment('Delete me');

    const res = await fetch(
      `${baseUrl}/api/comments/${comment._id}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.isDeleted, true);
  });

  // Test 6: Search for a user
  it('searches for an existing user', async () => {
    const res = await fetch(
      `${baseUrl}/api/search?q=alice&type=users`
    );

    const body = await res.json();

    assert.equal(res.status, 200);

    assert.ok(
      body.data.users.some(
        (u) => u.username === 'test_alice'
      )
    );

    assert.deepEqual(body.data.communities, []);
  });

  // Test 7: Search for a community
  it('searches for an existing community', async () => {
    const res = await fetch(
      `${baseUrl}/api/search?q=testcommunity&type=communities`
    );

    const body = await res.json();

    assert.equal(res.status, 200);

    assert.ok(
      body.data.communities.some(
        (c) => c.name === 'testcommunity'
      )
    );

    assert.deepEqual(body.data.users, []);
  });

  // Test 8: Search with no matching results
  it('returns empty results for an unknown search', async () => {
    const res = await fetch(
      `${baseUrl}/api/search?q=zzzzunknown999`
    );

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.deepEqual(body.data.users, []);
    assert.deepEqual(body.data.communities, []);
  });

  // Test 9: Case-insensitive search
  it('supports case-insensitive search', async () => {
    const res = await fetch(
      `${baseUrl}/api/search?q=ALICE&type=users`
    );

    const body = await res.json();

    assert.equal(res.status, 200);

    assert.ok(
      body.data.users.some(
        (u) => u.username === 'test_alice'
      )
    );
  });

  // Test 10: Combined search
  it('searches users and communities together', async () => {
    const res = await fetch(
      `${baseUrl}/api/search?q=test&type=all`
    );

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.ok(body.data.users.length > 0);
    assert.ok(body.data.communities.length > 0);
  });
});