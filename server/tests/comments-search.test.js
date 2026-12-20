import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import {
  createCommentBodySchema,
  voteCommentBodySchema,
} from '../src/schemas/comment.schema.js';
import { formatComment } from '../src/services/commentService.js';
import { escapeRegex } from '../src/services/searchService.js';
import { encodeCursor } from '../src/utils/pagination.js';

const VALID_ID = '65f1a2b3c4d5e6f7a8b9c001';

describe('Comments & Search Backend Routes and Helpers', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('formatComment preserves active content and masks deleted/removed comments', () => {
    const base = {
      _id: VALID_ID,
      post: '65f1a2b3c4d5e6f7a8b9c201',
      community: '65f1a2b3c4d5e6f7a8b9c101',
      author: { _id: VALID_ID, username: 'alice', displayName: 'Alice', avatarUrl: '' },
      parentComment: null,
      depth: 0,
      content: 'Hello world',
      score: 3,
      upvoteCount: 4,
      downvoteCount: 1,
      isDeleted: false,
      isRemoved: false,
      removedReason: null,
      editedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const active = formatComment(base, 1);
    assert.equal(active.content, 'Hello world');
    assert.equal(active.userVote, 1);
    assert.equal(active.author.username, 'alice');

    const deleted = formatComment({ ...base, isDeleted: true }, 0);
    assert.equal(deleted.content, '[deleted]');
    assert.equal(deleted.author.username, '[deleted]');

    const removed = formatComment({ ...base, isRemoved: true, removedReason: 'Spam' }, 0);
    assert.equal(removed.content, '[removed by moderator]');
    assert.equal(removed.removedReason, 'Spam');
  });

  it('escapeRegex neutralizes regex metacharacters', () => {
    assert.equal(escapeRegex('c++ (test).*[0]'), 'c\\+\\+ \\(test\\)\\.\\*\\[0\\]');
  });

  it('GET /api/posts/:id/comments rejects invalid ObjectId and invalid sort', async () => {
    const badId = await fetch(`${baseUrl}/api/posts/not-an-id/comments`);
    assert.equal(badId.status, 400);

    const badSort = await fetch(`${baseUrl}/api/posts/${VALID_ID}/comments?sort=invalid`);
    assert.equal(badSort.status, 400);
  });

  it('POST /api/posts/:id/comments requires auth and validates body schema', async () => {
    const unauth = await fetch(`${baseUrl}/api/posts/${VALID_ID}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Hi' }),
    });
    assert.equal(unauth.status, 401);

    const badToken = await fetch(`${baseUrl}/api/posts/${VALID_ID}/comments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({ content: 'Hi' }),
    });
    assert.equal(badToken.status, 401);

    const parsedEmpty = createCommentBodySchema.safeParse({ content: '   ' });
    assert.equal(parsedEmpty.success, false);
  });

  it('PUT /api/comments/:id/vote requires auth and rejects out-of-range values', async () => {
    const unauth = await fetch(`${baseUrl}/api/comments/${VALID_ID}/vote`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: 1 }),
    });
    assert.equal(unauth.status, 401);

    const parsedInvalid = voteCommentBodySchema.safeParse({ value: 2 });
    assert.equal(parsedInvalid.success, false);
  });

  it('GET /api/search validates q, type, limit, and cursor', async () => {
    const missingQ = await fetch(`${baseUrl}/api/search`);
    assert.equal(missingQ.status, 400);

    const blankQ = await fetch(`${baseUrl}/api/search?q=%20%20%20`);
    assert.equal(blankQ.status, 400);

    const badType = await fetch(`${baseUrl}/api/search?q=web&type=posts`);
    assert.equal(badType.status, 400);

    const badLimit = await fetch(`${baseUrl}/api/search?q=web&limit=99`);
    assert.equal(badLimit.status, 400);

    const badCursor = await fetch(`${baseUrl}/api/search?q=web&type=communities&cursor=!!!`);
    assert.equal(badCursor.status, 400);

    const nanCursor = encodeCursor({ value: 'not-a-number', id: VALID_ID });
    const badCursorVal = await fetch(
      `${baseUrl}/api/search?q=web&type=communities&cursor=${encodeURIComponent(nanCursor)}`
    );
    assert.equal(badCursorVal.status, 400);
  });
});
