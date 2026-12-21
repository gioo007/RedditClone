import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleMockRequest, resetMockState } from '../src/api/mockAdapter.js';
import {
  addNotification,
  applyRead,
  mergeOlder,
  notificationLink,
  notificationText,
} from '../src/utils/notifications.js';

const post = { _id: 'p1', title: 'Hello', communityName: 'webdev' };

describe('notification wording and links', () => {
  it('describes each kind', () => {
    const text = (n) => notificationText({ post, ...n });
    assert.equal(text({ type: 'reply', target: 'post' }), 'commented on your post in h/webdev');
    assert.equal(text({ type: 'reply', target: 'comment' }), 'replied to your comment in h/webdev');
    assert.equal(
      text({ type: 'mention', target: 'comment' }),
      'mentioned you in a comment in h/webdev'
    );
    assert.equal(
      text({ type: 'milestone', target: 'post', milestone: 50 }),
      'Your post reached 50 upvotes in h/webdev'
    );
  });

  it('links to the comment when there is one', () => {
    assert.equal(notificationLink({ post, commentId: 'c1' }), '/post/p1#comment-c1');
    assert.equal(notificationLink({ post, commentId: null }), '/post/p1');
  });
});

describe('notification feed updates', () => {
  const feed = {
    items: [
      { _id: 'b', read: false },
      { _id: 'a', read: false },
    ],
    unreadCount: 2,
    nextCursor: 'x',
  };

  it('adds a new one on top, without repeating it', () => {
    const event = { notification: { _id: 'c', read: false }, unreadCount: 3 };
    const next = addNotification(addNotification(feed, event), event);
    assert.deepEqual(
      next.items.map((n) => n._id),
      ['c', 'b', 'a']
    );
    assert.equal(next.unreadCount, 3);
  });

  it('marks one or all read', () => {
    const one = applyRead(feed, { id: 'a', unreadCount: 1 });
    assert.deepEqual(
      one.items.map((n) => n.read),
      [false, true]
    );
    const all = applyRead(feed, { id: null, unreadCount: 0 });
    assert.ok(all.items.every((n) => n.read));
  });

  it('appends older ones without repeats', () => {
    const next = mergeOlder(feed, { data: [{ _id: 'a' }, { _id: 'z' }], pagination: {} });
    assert.deepEqual(
      next.items.map((n) => n._id),
      ['b', 'a', 'z']
    );
    assert.equal(next.nextCursor, null);
  });
});

describe('mock notifications', () => {
  beforeEach(() => resetMockState());

  it('lists them and marks them read', async () => {
    const list = await handleMockRequest('/notifications?limit=2');
    assert.equal(list.data.length, 2);
    assert.equal(list.pagination.hasMore, true);
    assert.equal(list.unreadCount, 2);

    const one = await handleMockRequest(`/notifications/${list.data[0]._id}/read`, {
      method: 'POST',
    });
    assert.deepEqual(one.data, { unreadCount: 1 });
    const all = await handleMockRequest('/notifications/read-all', { method: 'POST' });
    assert.deepEqual(all.data, { unreadCount: 0 });
  });

  it('stores notification settings one switch at a time', async () => {
    await handleMockRequest('/users/me', {
      method: 'PATCH',
      body: { notificationPrefs: { replies: false } },
    });
    const res = await handleMockRequest('/users/me', {
      method: 'PATCH',
      body: { notificationPrefs: { mentions: false } },
    });
    assert.deepEqual(res.data.notificationPrefs, {
      replies: false,
      upvotes: true,
      mentions: false,
    });
  });
});
