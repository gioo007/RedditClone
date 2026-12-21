import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupInfoSections, messageInfoRows } from '../src/utils/messageInfo.js';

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

describe('groupInfoSections', () => {
  const person = (username, deliveredAt, readAt) => ({ user: { username }, deliveredAt, readAt });
  const summary = (sections) =>
    sections.map((s) => [s.label, s.people.map((p) => [p.user.username, p.lines])]);

  it('groups people by how far the message got, with one line per time', () => {
    const sections = groupInfoSections(
      [person('dave', null, null), person('cara', 'T2', null), person('bob', 'T2', 'T3')],
      format
    );
    assert.deepEqual(summary(sections), [
      [
        'Seen',
        [
          [
            'bob',
            [
              { label: 'Seen', value: 'at T3' },
              { label: 'Delivered', value: 'at T2' },
            ],
          ],
        ],
      ],
      ['Delivered', [['cara', [{ label: 'Delivered', value: 'at T2' }]]]],
      ['Not delivered yet', [['dave', []]]],
    ]);
  });

  it('leaves out empty sections', () => {
    const sections = groupInfoSections([person('cara', 'T2', null)], format);
    assert.deepEqual(
      sections.map((s) => s.label),
      ['Delivered']
    );
    assert.deepEqual(groupInfoSections([], format), []);
  });
});
