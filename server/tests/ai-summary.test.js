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
  defaultGeneratePostSummary,
  fetchImageInlineData,
  isBlockedIp,
  resetAiSummaryGenerator,
  setAiSummaryGenerator,
  sniffImageMimeType,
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

  it('summarizes image posts (with and without body) and invalidates cache when the photo changes', async () => {
    const imagePost = await Post.create({
      title: 'Architecture Diagram',
      type: 'image',
      imageUrl: 'https://images.example.com/arch-v1.png',
      author: author._id,
      community: community._id,
    });

    let calls = 0;
    let receivedInput = null;
    setAiSummaryGenerator(async (input) => {
      calls += 1;
      receivedInput = input;
      return {
        text: `Image summary #${calls}: Shows the service topology.`,
        model: 'gemini-3.5-flash-lite',
      };
    });

    const firstRes = await fetch(`${baseUrl}/api/posts/${imagePost._id}/summary`, {
      method: 'POST',
      headers: authHeaders(otherUser._id),
    });
    assert.equal(firstRes.status, 200);
    const firstBody = await firstRes.json();
    assert.equal(firstBody.data.cached, false);
    assert.equal(firstBody.data.summary, 'Image summary #1: Shows the service topology.');
    assert.equal(receivedInput.type, 'image');
    assert.equal(receivedInput.imageUrl, 'https://images.example.com/arch-v1.png');
    assert.equal(calls, 1);

    // Replacing the photo clears cached aiSummary
    const patchRes = await fetch(`${baseUrl}/api/posts/${imagePost._id}`, {
      method: 'PATCH',
      headers: authHeaders(author._id),
      body: JSON.stringify({
        image: { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64') },
      }),
    });
    assert.equal(patchRes.status, 200);

    const secondRes = await fetch(`${baseUrl}/api/posts/${imagePost._id}/summary`, {
      method: 'POST',
      headers: authHeaders(otherUser._id),
    });
    assert.equal(secondRes.status, 200);
    const secondBody = await secondRes.json();
    assert.equal(secondBody.data.cached, false);
    assert.equal(secondBody.data.summary, 'Image summary #2: Shows the service topology.');
    assert.equal(receivedInput.imageData.mimeType, 'image/jpeg');
    assert.equal(calls, 2);
  });
});

describe('AI Service Multimodal Image Support', () => {
  // Minimal valid 1x1 PNG bytes
  const SAMPLE_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );

  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  it('sniffs image MIME types and blocks private/loopback/metadata IP addresses', () => {
    assert.equal(sniffImageMimeType(SAMPLE_PNG), 'image/png');
    assert.equal(sniffImageMimeType(Buffer.from('not an image at all')), null);

    assert.equal(isBlockedIp('127.0.0.1'), true);
    assert.equal(isBlockedIp('10.0.0.5'), true);
    assert.equal(isBlockedIp('172.16.0.1'), true);
    assert.equal(isBlockedIp('192.168.1.10'), true);
    assert.equal(isBlockedIp('169.254.169.254'), true);
    assert.equal(isBlockedIp('::1'), true);
    assert.equal(isBlockedIp('0:0:0:0:0:0:0:1'), true);
    assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);
    assert.equal(isBlockedIp('::127.0.0.1'), true);
    assert.equal(isBlockedIp('::169.254.169.254'), true);
    assert.equal(isBlockedIp('64:ff9b::169.254.169.254'), true);
    assert.equal(isBlockedIp('2002:7f00:0001::1'), true);
    assert.equal(isBlockedIp('2001::1'), true);
    assert.equal(isBlockedIp('100::1'), true);
    assert.equal(isBlockedIp('fc00::1'), true);
    assert.equal(isBlockedIp('fe80::1'), true);

    assert.equal(isBlockedIp('93.184.216.34'), false);
    assert.equal(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
  });

  it('fetches image bytes as inlineData, follows safe redirects, and blocks unsafe URLs/payloads', async () => {
    const requestedUrls = [];
    const mockFetch = async (url) => {
      requestedUrls.push(url);
      if (url === 'https://cdn.example.com/redirect.png') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example.com/final.png' },
        });
      }
      if (url === 'https://cdn.example.com/final.png') {
        return new Response(SAMPLE_PNG, {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        });
      }
      if (url === 'https://cdn.example.com/page.html') {
        return new Response('<html>not an image</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const result = await fetchImageInlineData('https://cdn.example.com/redirect.png', {
      fetchImpl: mockFetch,
      lookupImpl: publicLookup,
    });
    assert.deepEqual(requestedUrls, [
      'https://cdn.example.com/redirect.png',
      'https://cdn.example.com/final.png',
    ]);
    assert.equal(result.mimeType, 'image/png');
    assert.equal(result.data, SAMPLE_PNG.toString('base64'));

    // Rejects non-image HTML responses
    const htmlResult = await fetchImageInlineData('https://cdn.example.com/page.html', {
      fetchImpl: mockFetch,
      lookupImpl: publicLookup,
    });
    assert.equal(htmlResult, null);

    // Rejects oversized images
    const tooLarge = await fetchImageInlineData('https://cdn.example.com/final.png', {
      fetchImpl: mockFetch,
      lookupImpl: publicLookup,
      maxBytes: 10,
    });
    assert.equal(tooLarge, null);

    // Rejects private/metadata URLs without calling fetch
    let fetchCalled = false;
    const blocked = await fetchImageInlineData('http://169.254.169.254/latest/meta-data/', {
      fetchImpl: async () => {
        fetchCalled = true;
        return new Response(SAMPLE_PNG, { status: 200 });
      },
      lookupImpl: publicLookup,
    });
    assert.equal(blocked, null);
    assert.equal(fetchCalled, false);
  });

  it('sends inlineData to Gemini for image posts, ignores thought parts, and retries text-only on HTTP 400', async () => {
    const prevKey = env.aiApiKey;
    const prevModel = env.aiModel;
    env.aiApiKey = 'test-key';
    env.aiModel = 'gemini-3.5-flash-lite';

    try {
      const geminiBodies = [];
      const mockFetch = async (url, options = {}) => {
        if (url === 'https://cdn.example.com/photo.png') {
          return new Response(SAMPLE_PNG, {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        if (url.includes(':generateContent')) {
          geminiBodies.push(JSON.parse(options.body));
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      { thought: true, text: 'Internal reasoning should not leak.' },
                      { text: 'The attached image shows a red pixel square.' },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(null, { status: 404 });
      };

      const res = await defaultGeneratePostSummary(
        {
          title: 'Look at this',
          type: 'image',
          content: '',
          imageUrl: 'https://cdn.example.com/photo.png',
          communityName: 'pics',
        },
        { fetchImpl: mockFetch, lookupImpl: publicLookup }
      );

      assert.equal(res.text, 'The attached image shows a red pixel square.');
      assert.equal(geminiBodies.length, 1);
      const sentParts = geminiBodies[0].contents[0].parts;
      assert.equal(sentParts.length, 2);
      assert.equal(sentParts[1].inlineData.mimeType, 'image/png');
      assert.equal(sentParts[1].inlineData.data, SAMPLE_PNG.toString('base64'));

      // If Gemini rejects the image with HTTP 400, retry once without inlineData
      const retryBodies = [];
      const retryFetch = async (url, options = {}) => {
        if (url === 'https://cdn.example.com/corrupt.png') {
          return new Response(SAMPLE_PNG, {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        if (url.includes(':generateContent')) {
          const parsed = JSON.parse(options.body);
          retryBodies.push(parsed);
          if (retryBodies.length === 1) {
            return new Response(JSON.stringify({ error: { code: 400 } }), { status: 400 });
          }
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: 'Fallback metadata summary.' }] } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(null, { status: 404 });
      };

      const retryRes = await defaultGeneratePostSummary(
        {
          title: 'Corrupt image test',
          type: 'image',
          content: 'Caption explaining the chart.',
          imageUrl: 'https://cdn.example.com/corrupt.png',
          communityName: 'data',
        },
        { fetchImpl: retryFetch, lookupImpl: publicLookup }
      );
      assert.equal(retryRes.text, 'Fallback metadata summary.');
      assert.equal(retryBodies.length, 2);
      assert.equal(retryBodies[0].contents[0].parts.length, 2);
      assert.equal(retryBodies[1].contents[0].parts.length, 1);
    } finally {
      env.aiApiKey = prevKey;
      env.aiModel = prevModel;
    }
  });

  it('falls back to configured fallback model when primary model returns 429 or 404', async () => {
    const prevKey = env.aiApiKey;
    const prevModel = env.aiModel;
    const prevFallbacks = env.aiFallbackModels;
    env.aiApiKey = 'test-key';
    env.aiModel = 'gemini-2.5-flash';
    env.aiFallbackModels = ['gemini-2.5-flash-lite'];

    try {
      const requestedModels = [];
      const mockFetch = async (url) => {
        const match = url.match(/models\/([^:]+):generateContent/);
        if (match) requestedModels.push(decodeURIComponent(match[1]));
        if (requestedModels.length === 1) {
          return new Response(JSON.stringify({ error: { code: 429 } }), { status: 429 });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Summary from fallback model.' }] } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      };

      const res = await defaultGeneratePostSummary(
        { title: 'Fallback test', type: 'text', content: 'Some content' },
        { fetchImpl: mockFetch, lookupImpl: publicLookup }
      );
      assert.equal(res.text, 'Summary from fallback model.');
      assert.equal(res.model, 'gemini-2.5-flash-lite');
      assert.deepEqual(requestedModels, ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
    } finally {
      env.aiApiKey = prevKey;
      env.aiModel = prevModel;
      env.aiFallbackModels = prevFallbacks;
    }
  });

  it('falls back on timeout and surfaces distinct HTTP status codes and Gemini error messages', async () => {
    const prevKey = env.aiApiKey;
    const prevModel = env.aiModel;
    const prevFallbacks = env.aiFallbackModels;
    env.aiApiKey = 'test-key';
    env.aiModel = 'gemini-3.6-flash';
    env.aiFallbackModels = ['gemini-3.5-flash-lite'];

    try {
      // Timeout on primary model falls back cleanly to secondary model
      let calls = 0;
      const timeoutThenOkFetch = async () => {
        calls += 1;
        if (calls === 1) {
          const err = new Error('The operation was aborted due to timeout');
          err.name = 'TimeoutError';
          throw err;
        }
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Recovered after timeout.' }] } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      };

      const recovered = await defaultGeneratePostSummary(
        { title: 'Timeout recovery', type: 'text', content: 'Valid content' },
        { fetchImpl: timeoutThenOkFetch, lookupImpl: publicLookup }
      );
      assert.equal(recovered.text, 'Recovered after timeout.');
      assert.equal(recovered.model, 'gemini-3.5-flash-lite');

      // Upstream 429 surfaces HTTP 429 + Gemini message instead of generic 502
      env.aiFallbackModels = [];
      await assert.rejects(
        () =>
          defaultGeneratePostSummary(
            { title: 'Quota test', type: 'text', content: 'Valid content' },
            {
              fetchImpl: async () =>
                new Response(
                  JSON.stringify({
                    error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' },
                  }),
                  { status: 429, headers: { 'content-type': 'application/json' } }
                ),
              lookupImpl: publicLookup,
            }
          ),
        (err) =>
          err.statusCode === 429 &&
          err.code === 'AI_UPSTREAM_RATE_LIMITED' &&
          err.message.includes('Quota exceeded')
      );

      // Upstream 403 surfaces HTTP 503 AI_AUTH_ERROR + Gemini message
      await assert.rejects(
        () =>
          defaultGeneratePostSummary(
            { title: 'Auth test', type: 'text', content: 'Valid content' },
            {
              fetchImpl: async () =>
                new Response(
                  JSON.stringify({
                    error: { code: 403, status: 'PERMISSION_DENIED', message: 'API key invalid' },
                  }),
                  { status: 403, headers: { 'content-type': 'application/json' } }
                ),
              lookupImpl: publicLookup,
            }
          ),
        (err) =>
          err.statusCode === 503 &&
          err.code === 'AI_AUTH_ERROR' &&
          err.message.includes('API key invalid')
      );
    } finally {
      env.aiApiKey = prevKey;
      env.aiModel = prevModel;
      env.aiFallbackModels = prevFallbacks;
    }
  });
});
