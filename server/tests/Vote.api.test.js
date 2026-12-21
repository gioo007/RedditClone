import assert from 'node:assert/strict';
import { before, after, beforeEach, describe, it } from 'node:test';
import { once } from 'node:events';

import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Vote, Post, Comment, User } from '../src/models/index.js';

let replSet;
let server;
let baseUrl;

const newId = () => new mongoose.Types.ObjectId();

before(
  async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: {
        count: 1,
        storageEngine: 'wiredTiger',
      },
    });

    await mongoose.connect(replSet.getUri());

    await Vote.init();
    await Post.init();
    await Comment.init();
    await User.init();
    await Vote.createIndexes();

    const app = createApp();

    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');

    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  },
  { timeout: 300000 }
);

after(async () => {
  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }
  } finally {
    await mongoose.disconnect();

    if (replSet) {
      await replSet.stop();
    }
  }
});

beforeEach(async () => {
  await Vote.deleteMany({});
  await Post.deleteMany({});
  await Comment.deleteMany({});
  await User.deleteMany({});
});

async function makeTarget(Model, overrides = {}) {
  const _id = newId();

  await Model.collection.insertOne({
    _id,
    score: 0,
    upvoteCount: 0,
    downvoteCount: 0,
    ...overrides,
  });

  return _id;
}

async function makeUser() {
  const _id = newId();
  const suffix = String(_id).slice(-8);

  await User.collection.insertOne({
    _id,
    username: `voter_${suffix}`,
    email: `voter_${suffix}@example.com`,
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

async function sendVote(path, value, user) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (user?.token) {
    headers.Authorization = `Bearer ${user.token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ value }),
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}

function expectVote(result, targetId, targetType, value) {
  assert.equal(result.status, 200);

  assert.deepEqual(result.body, {
    success: true,
    data: {
      targetId: String(targetId),
      targetType,
      score: value,
      upvoteCount: value === 1 ? 1 : 0,
      downvoteCount: value === -1 ? 1 : 0,
      userVote: value,
    },
  });
}

function expectError(result, status, code) {
  assert.equal(result.status, status);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error.code, code);
  assert.equal(typeof result.body.error.message, 'string');
}

describe(
  'Voting System - HTTP Integration Tests',
  {
    timeout: 300000,
  },
  () => {
    it('Upvotes a post through the HTTP endpoint', async () => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      const result = await sendVote(`/posts/${postId}/vote`, 1, user);

      expectVote(result, postId, 'Post', 1);
    });

    it('Repeated upvotes are idempotent', async () => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      await sendVote(`/posts/${postId}/vote`, 1, user);

      const result = await sendVote(`/posts/${postId}/vote`, 1, user);

      expectVote(result, postId, 'Post', 1);

      assert.equal(
        await Vote.countDocuments({
          user: user._id,
          targetId: postId,
          targetType: 'Post',
        }),
        1
      );
    });

    it('Switches an upvote to a downvote', async () => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      await sendVote(`/posts/${postId}/vote`, 1, user);

      const result = await sendVote(`/posts/${postId}/vote`, -1, user);

      expectVote(result, postId, 'Post', -1);
    });

    it('Removes an existing vote', async () => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      await sendVote(`/posts/${postId}/vote`, 1, user);

      const result = await sendVote(`/posts/${postId}/vote`, 0, user);

      expectVote(result, postId, 'Post', 0);

      assert.equal(await Vote.countDocuments({ targetId: postId }), 0);
    });

    it('Votes on a comment through the HTTP endpoint', async () => {
      const commentId = await makeTarget(Comment);

      const result = await sendVote(`/comments/${commentId}/vote`, -1, await makeUser());

      expectVote(result, commentId, 'Comment', -1);
    });

    it('Rejects unauthenticated voting requests', async () => {
      const postId = await makeTarget(Post);

      const result = await sendVote(`/posts/${postId}/vote`, 1);

      expectError(result, 401, 'UNAUTHORIZED');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Rejects invalid vote values', async () => {
      const postId = await makeTarget(Post);

      const result = await sendVote(`/posts/${postId}/vote`, 5, await makeUser());

      expectError(result, 400, 'VALIDATION_ERROR');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Rejects invalid target IDs', async () => {
      const result = await sendVote('/posts/invalid-id/vote', 1, await makeUser());

      expectError(result, 400, 'VALIDATION_ERROR');
    });

    it('Returns 404 for a nonexistent post', async () => {
      const result = await sendVote(`/posts/${newId()}/vote`, 1, await makeUser());

      expectError(result, 404, 'NOT_FOUND');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Returns 404 for a nonexistent comment', async () => {
      const result = await sendVote(`/comments/${newId()}/vote`, 1, await makeUser());

      expectError(result, 404, 'NOT_FOUND');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Returns 404 when voting on a deleted post', async () => {
      const postId = await makeTarget(Post, { isDeleted: true });

      const result = await sendVote(`/posts/${postId}/vote`, 1, await makeUser());

      expectError(result, 404, 'NOT_FOUND');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Returns 404 when voting on a removed comment', async () => {
      const commentId = await makeTarget(Comment, { isRemoved: true });

      const result = await sendVote(`/comments/${commentId}/vote`, 1, await makeUser());

      expectError(result, 404, 'NOT_FOUND');

      assert.equal(await Vote.countDocuments({}), 0);
    });

    it('Applies exact deltas for 0 -> +1, +1 -> 0, 0 -> -1, and -1 -> +1 switches', async () => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      let result = await sendVote(`/posts/${postId}/vote`, 1, user);
      assert.equal(result.body.data.score, 1);
      assert.equal(result.body.data.upvoteCount, 1);
      assert.equal(result.body.data.downvoteCount, 0);

      result = await sendVote(`/posts/${postId}/vote`, 0, user);
      assert.equal(result.body.data.score, 0);
      assert.equal(result.body.data.upvoteCount, 0);
      assert.equal(result.body.data.downvoteCount, 0);

      result = await sendVote(`/posts/${postId}/vote`, -1, user);
      assert.equal(result.body.data.score, -1);
      assert.equal(result.body.data.upvoteCount, 0);
      assert.equal(result.body.data.downvoteCount, 1);

      result = await sendVote(`/posts/${postId}/vote`, 1, user);
      assert.equal(result.body.data.score, 1);
      assert.equal(result.body.data.upvoteCount, 1);
      assert.equal(result.body.data.downvoteCount, 0);
    });

    it('Returns Vary: Authorization on optionalAuth endpoints', async () => {
      const response = await fetch(`${baseUrl}/posts`);
      assert.equal(response.status, 200);
      const vary = response.headers.get('vary') || '';
      assert.match(vary, /authorization/i);
    });

    it('Aborts vote commit when target is concurrently deleted before step 6', async (t) => {
      const postId = await makeTarget(Post);
      const user = await makeUser();

      const original = Vote.findOneAndUpdate.bind(Vote);
      const mock = t.mock.method(Vote, 'findOneAndUpdate', async (filter, update, options) => {
        const voteDoc = await original(filter, update, options);
        await Post.collection.updateOne(
          { _id: postId },
          { $set: { isDeleted: true } },
          { session: options?.session }
        );
        return voteDoc;
      });

      try {
        const result = await sendVote(`/posts/${postId}/vote`, 1, user);
        expectError(result, 404, 'NOT_FOUND');
        assert.equal(await Vote.countDocuments({ targetId: postId }), 0);
        const post = await Post.collection.findOne({ _id: postId });
        assert.equal(post.score, 0);
      } finally {
        mock.mock.restore();
      }
    });
  }
);
