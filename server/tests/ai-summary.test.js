import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Community, Post, User } from '../src/models/index.js';
import { aiSummaryRateLimiter } from '../src/schemas/middleware/rateLimit.js';
import {
  MAX_SUMMARY_INPUT_CHARS,
  resetAiSummaryGenerator,
  setAiSummaryGenerator,
} from '../src/services/ai.service.js';

function authHeaders(userId) {
  const token = jwt.sign({ sub: String(userId) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

describe('AI Post Summarization (B5)', () => {
  let replSet;
  let server;
  let baseUrl;
  let author;
  let otherUser;
  let community;

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: {
          count: 1,
          storageEngine: 'wiredTiger',
        },
      });

      await mongoose.connect(replSet.getUri());
      await Promise.all([User.createIndexes(), Community.createIndexes(), Post.createIndexes()]);

      const app = createApp();
      server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;

      [author, otherUser] = await User.create([
        {
          username: 'ai_author',
          email: 'ai_author@example.com',
          passwordHash: 'hashed_pw_1',
        },
        {
          username: 'ai_reader',
          email: 'ai_reader@example.com',
          passwordHash: 'hashed_pw_2',
        },
      ]);

      community = await Community.create({
        name: 'AIEngineering',
        title: 'AI Engineering',
        creator: author._id,
      });
    },
    { timeout: 300000 }
  );

  afterEach(() => {
    resetAiSummaryGenerator();
    aiSummaryRateLimiter.reset();
  });

  after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
    } finally {
      await mongoose.disconnect();
      if (replSet) {
        await replSet.stop();
      }
    }
  });

  it('rejects unauthenticated requests (401), invalid ObjectIds (400), and missing posts (404)', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();

    const unauth = await fetch(`${baseUrl}/api/posts/${fakeId}/summary`, {
      method: 'POST',
    });
    assert.equal(unauth.status, 401);

    const badId = await fetch(`${baseUrl}/api/posts/not-an-id/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(badId.status, 400);

    const missing = await fetch(`${baseUrl}/api/posts/${fakeId}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(missing.status, 404);
  });

  it('rejects empty text posts, deleted posts, and moderator-removed posts with 400', async () => {
    const [emptyPost, deletedPost, removedPost] = await Post.create([
      {
        title: 'Title only text post',
        type: 'text',
        content: '   ',
        author: author._id,
        community: community._id,
      },
      {
        title: 'Deleted post',
        type: 'text',
        content: 'Body text here',
        author: author._id,
        community: community._id,
        isDeleted: true,
      },
      {
        title: 'Removed post',
        type: 'text',
        content: 'Body text here',
        author: author._id,
        community: community._id,
        isRemoved: true,
      },
    ]);

    for (const post of [emptyPost, deletedPost, removedPost]) {
      const res = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
        method: 'POST',
        headers: authHeaders(author._id),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error.code, 'VALIDATION_ERROR');
    }
  });

  it('generates summary, caches on Post, serves cached hits without re-calling AI, and regenerates after edit', async () => {
    const post = await Post.create({
      title: 'Compound Cursors in MongoDB',
      type: 'text',
      content: 'Offset pagination shifts items in live feeds. Compound cursors solve this cleanly.',
      author: author._id,
      community: community._id,
    });

    let calls = 0;
    setAiSummaryGenerator(async (input) => {
      calls += 1;
      assert.equal(input.communityName, 'AIEngineering');
      return {
        text: `Summary #${calls}: Compound cursors prevent feed drift.`,
        model: 'gemini-2.5-flash',
      };
    });

    // First call: cache miss
    const firstRes = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(otherUser._id),
    });
    assert.equal(firstRes.status, 200);
    const firstBody = await firstRes.json();
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.data.postId, String(post._id));
    assert.equal(firstBody.data.summary, 'Summary #1: Compound cursors prevent feed drift.');
    assert.equal(firstBody.data.model, 'gemini-2.5-flash');
    assert.equal(firstBody.data.cached, false);
    assert.ok(firstBody.data.generatedAt);
    assert.equal(calls, 1);

    // Second call: cache hit (AI generator is NOT invoked again)
    const secondRes = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(secondRes.status, 200);
    const secondBody = await secondRes.json();
    assert.equal(secondBody.data.summary, 'Summary #1: Compound cursors prevent feed drift.');
    assert.equal(secondBody.data.cached, true);
    assert.equal(calls, 1);

    // Edit post body -> invalidates cached aiSummary -> next call regenerates
    const editRes = await fetch(`${baseUrl}/api/posts/${post._id}`, {
      method: 'PATCH',
      headers: authHeaders(author._id),
      body: JSON.stringify({
        content: 'Updated article adding index benchmark comparisons.',
      }),
    });
    assert.equal(editRes.status, 200);

    const thirdRes = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(otherUser._id),
    });
    assert.equal(thirdRes.status, 200);
    const thirdBody = await thirdRes.json();
    assert.equal(thirdBody.data.summary, 'Summary #2: Compound cursors prevent feed drift.');
    assert.equal(thirdBody.data.cached, false);
    assert.equal(calls, 2);
  });

  it('truncates very long posts before sending to AI and supports link posts', async () => {
    const longContent = 'A'.repeat(MAX_SUMMARY_INPUT_CHARS + 5000);
    const longPost = await Post.create({
      title: 'Very Long Post',
      type: 'text',
      content: longContent,
      author: author._id,
      community: community._id,
    });

    let receivedInput = null;
    setAiSummaryGenerator(async (input) => {
      receivedInput = input;
      return { text: 'Truncated summary output.', model: 'gemini-2.5-flash' };
    });

    const longRes = await fetch(`${baseUrl}/api/posts/${longPost._id}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(longRes.status, 200);
    assert.equal(receivedInput.truncated, true);
    assert.ok(receivedInput.content.includes('[Content truncated due to length]'));
    assert.ok(receivedInput.content.length < longContent.length);

    // Link post without text content summarizes cleanly using title + linkUrl
    const linkPost = await Post.create({
      title: 'MDN Fetch API Guide',
      type: 'link',
      linkUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API',
      author: author._id,
      community: community._id,
    });

    const linkRes = await fetch(`${baseUrl}/api/posts/${linkPost._id}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(linkRes.status, 200);
    assert.equal(
      receivedInput.linkUrl,
      'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API'
    );
  });

  it('maps upstream AI failures to 502 AI_SERVICE_ERROR without saving bad cache', async () => {
    const post = await Post.create({
      title: 'Upstream Failure Test',
      type: 'text',
      content: 'Some valid body content that triggers an upstream outage.',
      author: author._id,
      community: community._id,
    });

    setAiSummaryGenerator(async () => {
      throw new Error('ECONNRESET upstream');
    });

    const res = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'AI_SERVICE_ERROR');

    const stored = await Post.findById(post._id).lean();
    assert.equal(stored.aiSummary, null);
  });

  it('enforces per-user rate limiting (429 RATE_LIMITED) without blocking other users', async () => {
    const post = await Post.create({
      title: 'Rate Limit Test Post',
      type: 'text',
      content: 'Body text for testing per-user rate limits.',
      author: author._id,
      community: community._id,
    });

    setAiSummaryGenerator(async () => ({
      text: 'Quick cached summary.',
      model: 'gemini-2.5-flash',
    }));

    // Exhaust author's 10 requests in window
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
        method: 'POST',
        headers: authHeaders(author._id),
      });
      assert.equal(res.status, 200);
    }

    // 11th request by author is rate-limited
    const limited = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(author._id),
    });
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));
    const limitedBody = await limited.json();
    assert.equal(limitedBody.error.code, 'RATE_LIMITED');

    // Different user is unaffected
    const otherRes = await fetch(`${baseUrl}/api/posts/${post._id}/summary`, {
      method: 'POST',
      headers: authHeaders(otherUser._id),
    });
    assert.equal(otherRes.status, 200);
  });
});
