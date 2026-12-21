import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupInfoRows, messageInfoRows } from '../src/utils/messageInfo.js';

const format = (value) => `at ${value}`;

describe('messageInfoRows', () => {
  it('shows sent, and says when it is not delivered or seen yet', () => {
    const rows = messageInfoRows({ sentAt: 'T1', deliveredAt: null, readAt: null }, format);
    assert.deepEqual(rows, [
      { label: 'Sent', value: 'at T1', done: true },
      { label: 'Delivered', value: 'Not delivered yet', done: false },
      { label: 'Seen', value: 'Not seen yet', done: false },
    ]);
  });

  it('shows the delivered and seen times once they exist', () => {
    const rows = messageInfoRows({ sentAt: 'T1', deliveredAt: 'T2', readAt: 'T3' }, format);
    assert.deepEqual(
      rows.map((r) => [r.label, r.value, r.done]),
      [
        ['Sent', 'at T1', true],
        ['Delivered', 'at T2', true],
        ['Seen', 'at T3', true],
      ]
    );
  });

  it('adds an Edited row only for edited messages', () => {
    const plain = messageInfoRows({ sentAt: 'T1', editedAt: null }, format);
    assert.equal(
      plain.some((r) => r.label === 'Edited'),
      false
    );
    const edited = messageInfoRows({ sentAt: 'T1', editedAt: 'T4' }, format);
    assert.deepEqual(edited.at(-1), { label: 'Edited', value: 'at T4', done: true });
  });
});

describe('groupInfoRows', () => {
  it('has one row per person between Sent and Edited', () => {
    const rows = groupInfoRows(
      {
        sentAt: 'T1',
        editedAt: 'T4',
        recipients: [
          { user: { username: 'bob' }, deliveredAt: 'T2', readAt: 'T3' },
          { user: { username: 'cara' }, deliveredAt: 'T2', readAt: null },
          { user: { username: 'dave' }, deliveredAt: null, readAt: null },
        ],
      },
      format
    );
    assert.deepEqual(rows, [
      { label: 'Sent', value: 'at T1', done: true },
      { label: 'u/bob', value: 'Seen at T3', done: true },
      { label: 'u/cara', value: 'Delivered at T2', done: false },
      { label: 'u/dave', value: 'Not delivered yet', done: false },
      { label: 'Edited', value: 'at T4', done: true },
    ]);
  });
});
