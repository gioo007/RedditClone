import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleMockRequest, resetMockState } from '../src/api/mockAdapter.js';
import { buildCommentTree, countDescendants } from '../src/utils/commentTree.js';

describe('Comment tree builder & mock comment/search flows', () => {
  beforeEach(() => {
    resetMockState();
  });

  it('buildCommentTree nests replies under parents while preserving order', () => {
    const flat = [
      { _id: '1', parentComment: null, content: 'Root 1' },
      { _id: '2', parentComment: '1', content: 'Child 1a' },
      { _id: '3', parentComment: '2', content: 'Grandchild 1a-i' },
      { _id: '4', parentComment: '1', content: 'Child 1b' },
      { _id: '5', parentComment: null, content: 'Root 2' },
    ];

    const tree = buildCommentTree(flat);
    assert.equal(tree.length, 2);
    assert.equal(tree[0]._id, '1');
    assert.equal(tree[0].children.length, 2);
    assert.equal(tree[0].children[0]._id, '2');
    assert.equal(tree[0].children[0].children[0]._id, '3');
    assert.equal(tree[0].children[1]._id, '4');
    assert.equal(countDescendants(tree[0]), 3);
    assert.equal(tree[1]._id, '5');
  });

  it('mock adapter supports creating, editing, soft-deleting, and removing comments', async () => {
    const postId = '65f1a2b3c4d5e6f7a8b9c201';
    const created = await handleMockRequest(`/posts/${postId}/comments`, {
      method: 'POST',
      body: { content: 'New reply', parentCommentId: '65f1a2b3c4d5e6f7a8b9c301' },
    });
    assert.equal(created.data.depth, 1);

    const edited = await handleMockRequest(`/comments/${created.data._id}`, {
      method: 'PATCH',
      body: { content: 'Edited reply' },
    });
    assert.equal(edited.data.content, 'Edited reply');
    assert.ok(edited.data.editedAt);

    const deleted = await handleMockRequest(`/comments/${created.data._id}`, {
      method: 'DELETE',
    });
    assert.equal(deleted.data.isDeleted, true);
    assert.equal(deleted.data.content, '[deleted]');

    // 65f1a2b3c4d5e6f7a8b9c303 belongs to h/reactjs, which default user alice_dev moderates
    const removed = await handleMockRequest(`/comments/65f1a2b3c4d5e6f7a8b9c303/remove`, {
      method: 'POST',
      body: { reason: 'Off-topic' },
    });
    assert.equal(removed.data.isRemoved, true);
    assert.equal(removed.data.removedReason, 'Off-topic');
  });

  it('mock adapter supports typed paginated search', async () => {
    const all = await handleMockRequest('/search?q=e&type=all&limit=5');
    assert.ok(all.data.communities.length >= 1);
    assert.ok(all.data.users.length >= 1);

    const page1 = await handleMockRequest('/search?q=e&type=communities&limit=1');
    assert.equal(page1.data.users.length, 0);
    assert.equal(page1.data.communities.length, 1);
    assert.equal(page1.pagination.hasMore, true);

    const page2 = await handleMockRequest(
      `/search?q=e&type=communities&limit=1&cursor=${page1.pagination.nextCursor}`
    );
    assert.equal(page2.data.communities.length, 1);
    assert.notEqual(page2.data.communities[0]._id, page1.data.communities[0]._id);
  });
});
