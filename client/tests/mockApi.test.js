import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleMockRequest, resetMockState } from '../src/api/mockAdapter.js';

describe('HivePost Frontend Mock API Adapter', () => {
  beforeEach(() => {
    resetMockState();
  });

  it('GET /health returns OpenAPI-compliant status envelope', async () => {
    const res = await handleMockRequest('/health');
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'ok');
  });

  it('GET /feed returns cursor-paginated posts', async () => {
    const page1 = await handleMockRequest('/feed?limit=1&sort=new');
    assert.equal(page1.success, true);
    assert.equal(page1.data.length, 1);
    assert.equal(page1.pagination.hasMore, true);
    assert.ok(page1.pagination.nextCursor);

    const page2 = await handleMockRequest(
      `/feed?limit=1&sort=new&cursor=${page1.pagination.nextCursor}`
    );
    assert.equal(page2.data.length, 1);
    assert.notEqual(page2.data[0]._id, page1.data[0]._id);
  });

  it('sets and removes the profile photo', async () => {
    const set = await handleMockRequest('/users/me/avatar', {
      method: 'PUT',
      body: { data: 'abc' },
    });
    assert.equal(set.data.avatarUrl, 'data:image/jpeg;base64,abc');
    const banner = await handleMockRequest('/users/me/banner', {
      method: 'PUT',
      body: { data: 'xyz' },
    });
    assert.equal(banner.data.bannerUrl, 'data:image/jpeg;base64,xyz');
    const removed = await handleMockRequest('/users/me/avatar', { method: 'DELETE' });
    assert.equal(removed.data.avatarUrl, '');
    assert.equal(removed.data.bannerUrl, 'data:image/jpeg;base64,xyz');
  });

  it('publishes an image post from a photo and rejects one without', async () => {
    const { data: hives } = await handleMockRequest('/communities');
    const path = `/communities/${hives[0].name}/posts`;
    const post = { title: 'Photo', type: 'image' };
    const created = await handleMockRequest(path, {
      method: 'POST',
      body: { ...post, image: { data: 'abc' } },
    });
    assert.equal(created.data.imageUrl, 'data:image/jpeg;base64,abc');
    await assert.rejects(
      async () => handleMockRequest(path, { method: 'POST', body: post }),
      /photo/
    );
  });

  it('PUT /posts/:id/vote updates score and userVote idempotently', async () => {
    const postId = '65f1a2b3c4d5e6f7a8b9c202';
    const upvoted = await handleMockRequest(`/posts/${postId}/vote`, {
      method: 'PUT',
      body: { value: 1 },
    });
    assert.equal(upvoted.data.score, 28);
    assert.equal(upvoted.data.userVote, 1);

    const cleared = await handleMockRequest(`/posts/${postId}/vote`, {
      method: 'PUT',
      body: { value: 0 },
    });
    assert.equal(cleared.data.score, 27);
    assert.equal(cleared.data.userVote, 0);
  });

  it('saves posts most recent first, and unsaves them', async () => {
    const first = '65f1a2b3c4d5e6f7a8b9c201';
    const second = '65f1a2b3c4d5e6f7a8b9c202';
    await handleMockRequest(`/posts/${first}/save`, { method: 'PUT' });
    await handleMockRequest(`/posts/${first}/save`, { method: 'PUT' });
    const saved = await handleMockRequest(`/posts/${second}/save`, { method: 'PUT' });
    assert.deepEqual(saved.data, { postId: second, saved: true });

    const list = await handleMockRequest('/users/me/saved');
    assert.deepEqual(
      list.data.map((post) => post._id),
      [second, first]
    );

    await handleMockRequest(`/posts/${second}/save`, { method: 'DELETE' });
    const ids = await handleMockRequest('/users/me/saved/ids');
    assert.deepEqual(ids.data, [first]);
  });

  it('POST /posts/:id/summary generates and caches AI summary', async () => {
    const postId = '65f1a2b3c4d5e6f7a8b9c201';
    const first = await handleMockRequest(`/posts/${postId}/summary`, { method: 'POST' });
    assert.equal(first.data.cached, false);
    assert.ok(first.data.summary.length > 10);

    const second = await handleMockRequest(`/posts/${postId}/summary`, { method: 'POST' });
    assert.equal(second.data.cached, true);
  });

  it('PATCH /posts/:id edits own post, sets editedAt, and clears cached AI summary', async () => {
    const postId = '65f1a2b3c4d5e6f7a8b9c202'; // authored by alice_dev
    await handleMockRequest(`/posts/${postId}/summary`, { method: 'POST' });

    const updated = await handleMockRequest(`/posts/${postId}`, {
      method: 'PATCH',
      body: { content: 'Updated explanation with atomic transactions.' },
    });

    assert.equal(updated.success, true);
    assert.equal(updated.data.content, 'Updated explanation with atomic transactions.');
    assert.ok(updated.data.editedAt);
    assert.equal(updated.data.aiSummary, null);

    // Non-author edit should fail with 403
    await assert.rejects(
      () =>
        handleMockRequest('/posts/65f1a2b3c4d5e6f7a8b9c201', {
          method: 'PATCH',
          body: { content: 'Unauthorized edit' },
        }),
      (err) => err.statusCode === 403
    );
  });

  it('POST /posts/:id/remove removes a post as community moderator', async () => {
    // alice_dev is moderator of h/reactjs, which owns post 65f1a2b3c4d5e6f7a8b9c202
    const removed = await handleMockRequest('/posts/65f1a2b3c4d5e6f7a8b9c202/remove', {
      method: 'POST',
      body: { reason: 'Duplicate thread' },
    });
    assert.equal(removed.success, true);
    assert.equal(removed.data.isRemoved, true);
    assert.equal(removed.data.removedReason, 'Duplicate thread');
    assert.equal(removed.data.content, '[removed by moderator]');

    // Non-moderator removal in h/webdev fails with 403
    await assert.rejects(
      () =>
        handleMockRequest('/posts/65f1a2b3c4d5e6f7a8b9c201/remove', {
          method: 'POST',
          body: { reason: 'Not a mod here' },
        }),
      (err) => err.statusCode === 403
    );
  });

  it('POST /communities/:name/posts creates a post, comments support parentCommentId, edit, soft-delete, and mod-remove', async () => {
    const created = await handleMockRequest('/communities/reactjs/posts', {
      method: 'POST',
      body: {
        title: 'Fresh Honeycomb Layout Tips',
        type: 'text',
        content: 'Sharing warm amber palette notes.',
      },
    });
    assert.equal(created.success, true);
    assert.equal(created.data.community.name, 'reactjs');

    const rootComment = await handleMockRequest(`/posts/${created.data._id}/comments`, {
      method: 'POST',
      body: { content: 'Looks super crisp!' },
    });
    assert.equal(rootComment.success, true);
    assert.equal(rootComment.data.post, created.data._id);

    const edited = await handleMockRequest(`/comments/${rootComment.data._id}`, {
      method: 'PATCH',
      body: { content: 'Looks super crisp and accessible!' },
    });
    assert.equal(edited.data.content, 'Looks super crisp and accessible!');
    assert.ok(edited.data.editedAt);

    const reply = await handleMockRequest(`/posts/${created.data._id}/comments`, {
      method: 'POST',
      body: { content: 'Nested reply!', parentCommentId: rootComment.data._id },
    });
    assert.equal(reply.data.parentComment, rootComment.data._id);
    assert.equal(reply.data.depth, 1);

    // Soft-delete root comment preserves thread
    const softDeleted = await handleMockRequest(`/comments/${rootComment.data._id}`, {
      method: 'DELETE',
    });
    assert.equal(softDeleted.data.isDeleted, true);
    assert.equal(softDeleted.data.content, '[deleted]');

    // Moderator removes nested reply in h/reactjs
    const modRemoved = await handleMockRequest(`/comments/${reply.data._id}/remove`, {
      method: 'POST',
      body: { reason: 'Off-topic' },
    });
    assert.equal(modRemoved.data.isRemoved, true);
    assert.equal(modRemoved.data.removedReason, 'Off-topic');
    assert.equal(modRemoved.data.content, '[removed by moderator]');

    const thread = await handleMockRequest(`/posts/${created.data._id}/comments`);
    assert.equal(thread.data.length, 2);
  });

  it('PATCH /communities/:name updates community title, description, and rules for moderator', async () => {
    const updated = await handleMockRequest('/communities/reactjs', {
      method: 'PATCH',
      body: {
        title: 'ReactJS & Hooks',
        description: 'Updated description',
        rules: [{ title: 'Be helpful', description: 'Share minimal repros.' }],
      },
    });
    assert.equal(updated.success, true);
    assert.equal(updated.data.title, 'ReactJS & Hooks');
    assert.equal(updated.data.rules.length, 1);
    assert.equal(updated.data.rules[0].title, 'Be helpful');

    // Non-moderator cannot update h/webdev
    await assert.rejects(
      () =>
        handleMockRequest('/communities/webdev', {
          method: 'PATCH',
          body: { title: 'Hijacked' },
        }),
      (err) => err.statusCode === 403
    );
  });

  it('POST /communities/:name/join and /leave return OpenAPI membership payload', async () => {
    const joined = await handleMockRequest('/communities/beekeeping/join', { method: 'POST' });
    assert.equal(joined.success, true);
    assert.equal(joined.data.communityName, 'beekeeping');
    assert.equal(joined.data.isMember, true);
    assert.equal(typeof joined.data.memberCount, 'number');

    const left = await handleMockRequest('/communities/beekeeping/leave', { method: 'POST' });
    assert.equal(left.success, true);
    assert.equal(left.data.isMember, false);
  });

  it('GET /search returns matching hives, users, and posts', async () => {
    const res = await handleMockRequest('/search?q=honey');
    assert.equal(res.success, true);
    assert.ok(Array.isArray(res.data.communities));
    assert.ok(Array.isArray(res.data.users));
    assert.ok(Array.isArray(res.data.posts));
    assert.ok(res.data.posts.length >= 1);
  });

  it('PATCH /users/me updates current profile fields', async () => {
    const res = await handleMockRequest('/users/me', {
      method: 'PATCH',
      body: { displayName: 'Alice Bee', bio: 'Keeper of honey-gold UIs' },
    });
    assert.equal(res.success, true);
    assert.equal(res.data.displayName, 'Alice Bee');
    assert.equal(res.data.bio, 'Keeper of honey-gold UIs');
  });
});
