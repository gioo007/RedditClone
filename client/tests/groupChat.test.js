import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  conversationTitle,
  groupChanges,
  groupErrorText,
  isGroup,
  memberCountText,
  peopleQuery,
  rankPeople,
  seenByText,
  showsSender,
  typingText,
} from '../src/utils/groupChat.js';

describe('group chat helpers', () => {
  it('cleans up what was typed in the people search', () => {
    assert.equal(peopleQuery('  G '), 'g');
    assert.equal(peopleQuery('u/Gio'), 'gio');
    assert.equal(peopleQuery('/u/gio'), 'gio');
    assert.equal(peopleQuery('@gio'), 'gio');
    assert.equal(peopleQuery(' u/ '), '');
  });

  it('lists usernames starting with the search first and hides people already there', () => {
    const user = (username, displayName = '') => ({ _id: `id-${username}`, username, displayName });
    const users = [user('omar', 'Greg'), user('magy'), user('gio'), user('gamal'), user('george')];
    const names = (hiddenIds) => rankPeople(users, 'g', hiddenIds).map((u) => u.username);
    assert.deepEqual(names([]), ['gamal', 'george', 'gio', 'magy', 'omar']);
    assert.deepEqual(names(['id-gio', 'id-omar']), ['gamal', 'george', 'magy']);
  });

  it('describes who is typing', () => {
    assert.equal(typingText([]), '');
    assert.equal(typingText(['omar']), 'u/omar is typing…');
    assert.equal(typingText(['omar', 'sara']), 'u/omar and u/sara are typing…');
    assert.equal(typingText(['omar', 'sara', 'lee']), 'Several people are typing…');
  });

  it('says how many have seen a message only while some have not', () => {
    assert.equal(seenByText({ seenCount: 0, recipientCount: 3 }), '');
    assert.equal(seenByText({ seenCount: 2, recipientCount: 3 }), 'Seen by 2 of 3');
    assert.equal(seenByText({ seenCount: 3, recipientCount: 3 }), '');
    assert.equal(seenByText({ receipt: 'seen' }), '');
  });

  it('names a conversation', () => {
    assert.equal(conversationTitle({ type: 'group', name: 'Hike' }), 'Hike');
    assert.equal(conversationTitle({ type: 'direct', otherUser: { username: 'bob' } }), 'u/bob');
    assert.equal(conversationTitle({ otherUser: null }), 'u/unknown');
    assert.equal(isGroup({ type: 'group' }), true);
    assert.equal(isGroup({ type: 'direct' }), false);
    assert.equal(isGroup(null), false);
  });

  it('counts members', () => {
    assert.equal(memberCountText(1), '1 member');
    assert.equal(memberCountText(4), '4 members');
  });

  it('shows a sender when the person or the day changes, never for my own', () => {
    const at = (sender, createdAt) => ({ sender, createdAt });
    const first = at('bob', '2026-01-01T12:00:00');
    assert.equal(showsSender(first, undefined, 'me'), true);
    assert.equal(showsSender(at('bob', '2026-01-01T12:01:00'), first, 'me'), false);
    assert.equal(showsSender(at('cara', '2026-01-01T12:01:00'), first, 'me'), true);
    assert.equal(showsSender(at('bob', '2026-01-02T12:00:00'), first, 'me'), true);
    assert.equal(showsSender(at('me', '2026-01-01T12:01:00'), first, 'me'), false);
  });
});

describe('groupChanges', () => {
  const users = (...usernames) => usernames.map((username) => ({ username }));
  const group = { name: 'Hike', members: users('me', 'bob'), invited: users('cara', 'dave') };

  it('finds nothing to change in a group that matches', () => {
    const changes = groupChanges(group, { name: 'Hike', usernames: ['bob', 'cara', 'dave'] });
    assert.deepEqual(changes, { rename: false, invite: [], cancel: [] });
  });

  it('finds the edits made before retrying', () => {
    const changes = groupChanges(group, { name: 'Beach', usernames: ['bob', 'cara', 'lee'] });
    assert.deepEqual(changes, { rename: true, invite: ['lee'], cancel: users('dave') });
  });
});

describe('groupErrorText', () => {
  it('uses the server explanation when there is one', () => {
    const unknown = { statusCode: 404, message: 'User not found: ghost' };
    assert.equal(groupErrorText(unknown, 'slow down'), 'User not found: ghost');
    const invalid = {
      statusCode: 400,
      message: 'Validation failed',
      details: [{ field: 'name', message: 'Group name is required' }],
    };
    assert.equal(groupErrorText(invalid, 'slow down'), 'Group name is required');
  });

  it('has its own text for limits and unexpected failures', () => {
    assert.equal(groupErrorText({ statusCode: 429, message: 'x' }, 'slow down'), 'slow down');
    assert.equal(
      groupErrorText({ statusCode: 500, message: 'x' }, 'slow down'),
      'Something went wrong. Please try again.'
    );
  });
});
