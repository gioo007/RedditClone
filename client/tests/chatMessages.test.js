import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyOptimisticReaction,
  applyReceipts,
  groupReactions,
  markDeleted,
  mergeLatestPage,
  mergeMessages,
  newClientId,
} from '../src/utils/chatMessages.js';

const msg = (id, clientId, createdAt, extra = {}) => ({ _id: id, clientId, createdAt, ...extra });

describe('mergeMessages', () => {
  it('dedupes by _id', () => {
    const m = msg('m1', 'c1', '2026-01-01T00:00:01Z');
    assert.equal(mergeMessages([m], [m]).length, 1);
  });

  it('replaces an optimistic message by clientId', () => {
    const optimistic = msg('tmp-c1', 'c1', '2026-01-01T00:00:05Z', { pending: true });
    const real = msg('m1', 'c1', '2026-01-01T00:00:01Z');
    const merged = mergeMessages([optimistic], [real]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]._id, 'm1');
    assert.equal(merged[0].pending, undefined);
  });

  it('keeps the real message when a late optimistic one arrives', () => {
    const real = msg('m1', 'c1', '2026-01-01T00:00:01Z');
    const optimistic = msg('tmp-c1', 'c1', '2026-01-01T00:00:05Z', { pending: true });
    const merged = mergeMessages([real], [optimistic]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]._id, 'm1');
  });

  it('sorts oldest first, by createdAt then _id', () => {
    const merged = mergeMessages(
      [msg('b', 'c2', '2026-01-01T00:00:02Z'), msg('c', 'c3', '2026-01-01T00:00:02Z')],
      [msg('a', 'c1', '2026-01-01T00:00:01Z')]
    );
    assert.deepEqual(
      merged.map((m) => m._id),
      ['a', 'b', 'c']
    );
  });

  it('keeps optimistic messages after real ones sent at the same moment', () => {
    const merged = mergeMessages(
      [msg('tmp-c9', 'c9', '2026-01-01T00:00:03Z', { pending: true })],
      [msg('m1', 'c1', '2026-01-01T00:00:02Z')]
    );
    assert.deepEqual(
      merged.map((m) => m._id),
      ['m1', 'tmp-c9']
    );
  });

  it('does not mutate its inputs', () => {
    const existing = Object.freeze([Object.freeze(msg('m2', 'c2', '2026-01-01T00:00:02Z'))]);
    const incoming = Object.freeze([Object.freeze(msg('m1', 'c1', '2026-01-01T00:00:01Z'))]);
    const merged = mergeMessages(existing, incoming);
    assert.equal(merged.length, 2);
    assert.equal(existing.length, 1);
  });
});

describe('newClientId', () => {
  it('returns unique ids long enough for the API (8-64 characters)', () => {
    const a = newClientId();
    const b = newClientId();
    assert.notEqual(a, b);
    assert.ok(a.length >= 8 && a.length <= 64);
  });
});

describe('mergeLatestPage', () => {
  const m1 = msg('m1', 'c1', '2026-01-01T00:00:01Z');
  const m2 = msg('m2', 'c2', '2026-01-01T00:00:02Z');
  const m3 = msg('m3', 'c3', '2026-01-01T00:00:03Z');
  const m9 = msg('m9', 'c9', '2026-01-01T00:00:09Z');

  it('merges and keeps the older cursor when the page overlaps what is shown', () => {
    const result = mergeLatestPage([m1, m2], [m2, m3], { nextCursor: 'n', olderCursor: 'old' });
    assert.deepEqual(
      result.messages.map((m) => m._id),
      ['m1', 'm2', 'm3']
    );
    assert.equal(result.olderCursor, 'old');
  });

  it('merges and keeps the older cursor when the page is the whole history', () => {
    const result = mergeLatestPage([m1], [m1, m3], { nextCursor: null, olderCursor: null });
    assert.deepEqual(
      result.messages.map((m) => m._id),
      ['m1', 'm3']
    );
    assert.equal(result.olderCursor, null);
  });

  it('replaces the shown messages when a full page does not reach them (a gap)', () => {
    const result = mergeLatestPage([m1, m2], [m9], { nextCursor: 'n9', olderCursor: 'old' });
    assert.deepEqual(
      result.messages.map((m) => m._id),
      ['m9']
    );
    assert.equal(result.olderCursor, 'n9');
  });

  it('keeps unsent messages when it replaces the list', () => {
    const failed = msg('tmp-cx', 'cx', '2026-01-01T00:00:05Z', { failed: true });
    const result = mergeLatestPage([m1, failed], [m9], { nextCursor: 'n9', olderCursor: null });
    assert.deepEqual(
      result.messages.map((m) => m._id),
      ['tmp-cx', 'm9']
    );
  });
});

describe('markDeleted', () => {
  it('blanks one message and flags it deleted, leaving the rest alone', () => {
    const a = msg('m1', 'c1', '2026-01-01T00:00:01Z', { body: 'keep' });
    const b = msg('m2', 'c2', '2026-01-01T00:00:02Z', { body: 'secret' });
    const result = markDeleted([a, b], 'm2');
    assert.equal(result[0], a);
    assert.equal(result[1].deleted, true);
    assert.equal(result[1].body, '');
  });

  it('returns the same list when the message is not shown', () => {
    const list = [msg('m1', 'c1', '2026-01-01T00:00:01Z')];
    assert.equal(markDeleted(list, 'zzz'), list);
  });
});

describe('mergeMessages with an edited message', () => {
  it('replaces the shown message with the edited one', () => {
    const before = msg('m1', 'c1', '2026-01-01T00:00:01Z', { body: 'helo' });
    const after = { ...before, body: 'hello', edited: true };
    const merged = mergeMessages([before], [after]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].body, 'hello');
    assert.equal(merged[0].edited, true);
  });

  it('updates replyTo.body on loaded replies when the parent message is edited', () => {
    const parent = msg('m1', 'c1', '2026-01-01T00:00:01Z', { body: 'helo' });
    const reply = msg('m2', 'c2', '2026-01-01T00:00:02Z', {
      body: 'replying',
      replyTo: { _id: 'm1', sender: 'u1', body: 'helo', image: false, deleted: false },
    });
    const edited = { ...parent, body: 'hello', editedAt: '2026-01-01T00:00:03Z' };
    const merged = mergeMessages([parent, reply], [edited]);
    assert.equal(merged[0].body, 'hello');
    assert.equal(merged[1].replyTo.body, 'hello');
  });
});

describe('applyReceipts', () => {
  const mine = (id, receipt) => msg(id, `c-${id}`, '2026-01-01T00:00:01Z', { receipt });

  it('moves ticks forward', () => {
    const result = applyReceipts(
      [mine('m1', 'sent'), mine('m2', 'delivered')],
      [
        { messageId: 'm1', receipt: 'delivered' },
        { messageId: 'm2', receipt: 'seen' },
      ]
    );
    assert.deepEqual(
      result.map((m) => m.receipt),
      ['delivered', 'seen']
    );
  });

  it('never moves ticks backwards (a late "delivered" after "seen")', () => {
    const result = applyReceipts([mine('m1', 'seen')], [{ messageId: 'm1', receipt: 'delivered' }]);
    assert.equal(result[0].receipt, 'seen');
  });

  it('returns the same list when nothing shown changes', () => {
    const list = [mine('m1', 'seen')];
    assert.equal(applyReceipts(list, [{ messageId: 'zzz', receipt: 'seen' }]), list);
  });
});

describe('mergeMessages keeps the newest ticks', () => {
  it('a late send response ("sent") does not undo a live "seen"', () => {
    const live = msg('m1', 'c1', '2026-01-01T00:00:01Z', { receipt: 'seen' });
    const late = msg('m1', 'c1', '2026-01-01T00:00:01Z', { receipt: 'sent' });
    assert.equal(mergeMessages([live], [late])[0].receipt, 'seen');
  });

  it('an edited message keeps the newer ticks too', () => {
    const live = msg('m1', 'c1', '2026-01-01T00:00:01Z', { receipt: 'seen', body: 'a' });
    const edited = msg('m1', 'c1', '2026-01-01T00:00:01Z', {
      receipt: 'delivered',
      body: 'b',
      edited: true,
    });
    const [merged] = mergeMessages([live], [edited]);
    assert.equal(merged.body, 'b');
    assert.equal(merged.receipt, 'seen');
  });
});

describe('mergeLatestPage after accepting an invite', () => {
  it('keeps the way to older messages when a live message arrived before the first page', () => {
    const live = msg('m2', 'c2', '2026-01-01T00:00:02Z');
    const page = [live, msg('m1', 'c1', '2026-01-01T00:00:01Z')];
    const result = mergeLatestPage([live], page, {
      nextCursor: 'older',
      olderCursor: null,
      firstPage: true,
    });
    assert.equal(result.olderCursor, 'older');
    assert.deepEqual(
      result.messages.map((m) => m._id),
      ['m1', 'm2']
    );
  });
});

describe('group seen counts', () => {
  const at = '2026-01-01T00:00:01Z';
  const seen = (seenCount, receipt = 'sent') =>
    msg('m1', 'c1', at, { receipt, seenCount, recipientCount: 3 });

  it('a counts-only change updates the message', () => {
    const receipts = [{ messageId: 'm1', receipt: 'sent', seenCount: 2, recipientCount: 3 }];
    const [updated] = applyReceipts([seen(1)], receipts);
    assert.deepEqual([updated.receipt, updated.seenCount], ['sent', 2]);
  });

  it('a late, older update never lowers the count', () => {
    const shown = [seen(2)];
    const late = [{ messageId: 'm1', receipt: 'sent', seenCount: 1, recipientCount: 3 }];
    assert.equal(applyReceipts(shown, late), shown);
    assert.equal(mergeMessages(shown, [seen(1)])[0].seenCount, 2);
  });

  it('a change in who counts replaces the numbers', () => {
    const merged = mergeMessages([seen(2)], [{ ...seen(1), recipientCount: 2 }]);
    assert.deepEqual([merged[0].seenCount, merged[0].recipientCount], [1, 2]);
  });
});

describe('markDeleted with replies and reactions', () => {
  it('clears reactions and updates child replyTo snapshots pointing to the deleted message', () => {
    const parent = msg('m1', 'c1', '2026-01-01T00:00:01Z', {
      body: 'Original',
      reactions: [{ user: 'u1', emoji: '❤️' }],
    });
    const child = msg('m2', 'c2', '2026-01-01T00:00:02Z', {
      body: 'Reply',
      replyTo: { _id: 'm1', sender: 'u1', body: 'Original', image: false, deleted: false },
    });
    const unrelated = msg('m3', 'c3', '2026-01-01T00:00:03Z', { body: 'Other' });

    const next = markDeleted([parent, child, unrelated], 'm1');
    assert.equal(next[0].deleted, true);
    assert.deepEqual(next[0].reactions, []);
    assert.deepEqual(next[1].replyTo, {
      _id: 'm1',
      sender: 'u1',
      body: '',
      image: false,
      deleted: true,
    });
    assert.equal(next[2], unrelated);
  });
});

describe('groupReactions and applyOptimisticReaction', () => {
  it('groups reactions by emoji and marks whether the viewer reacted', () => {
    const groups = groupReactions(
      [
        { user: 'u1', emoji: '❤️' },
        { user: 'u2', emoji: '🔥' },
        { user: 'u3', emoji: '❤️' },
      ],
      'u3'
    );
    assert.deepEqual(groups, [
      { emoji: '❤️', count: 2, reactedByMe: true },
      { emoji: '🔥', count: 1, reactedByMe: false },
    ]);
  });

  it('adds, replaces, toggles off, and clears a single reaction per user', () => {
    const list = [
      msg('m1', 'c1', '2026-01-01T00:00:01Z', { reactions: [{ user: 'u2', emoji: '👍' }] }),
    ];
    const added = applyOptimisticReaction(list, 'm1', 'u1', '❤️');
    assert.deepEqual(added[0].reactions, [
      { user: 'u2', emoji: '👍' },
      { user: 'u1', emoji: '❤️' },
    ]);

    const replaced = applyOptimisticReaction(added, 'm1', 'u1', '🔥');
    assert.deepEqual(replaced[0].reactions, [
      { user: 'u2', emoji: '👍' },
      { user: 'u1', emoji: '🔥' },
    ]);

    const toggled = applyOptimisticReaction(replaced, 'm1', 'u1', '🔥');
    assert.deepEqual(toggled[0].reactions, [{ user: 'u2', emoji: '👍' }]);

    const cleared = applyOptimisticReaction(replaced, 'm1', 'u1', null);
    assert.deepEqual(cleared[0].reactions, [{ user: 'u2', emoji: '👍' }]);
  });
});
