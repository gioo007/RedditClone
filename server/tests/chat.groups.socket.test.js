import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import {
  api,
  cid,
  closeClients,
  connected,
  createGroup,
  expectNone,
  join,
  makeUser,
  resetChat,
  startHarness,
  waitFor,
} from './helpers/chatHarness.js';

let harness;

const send = (group, user, body) =>
  api('POST', `/chat/conversations/${group._id}/messages`, user, { body, clientId: cid() });

before(
  async () => {
    harness = await startHarness({ sockets: true });
  },
  { timeout: 300000 }
);

after(() => harness?.stop());

beforeEach(resetChat);

afterEach(closeClients);

describe('Group sockets', () => {
  let alice;
  let bob;
  let cara;
  let dave;
  let group;

  beforeEach(async () => {
    [alice, bob, cara, dave] = await Promise.all(['alice', 'bob', 'cara', 'dave'].map(makeUser));
    group = await createGroup(alice, ['bob', 'cara', 'dave']);
    await join(group, bob);
    await join(group, cara);
  });

  it('typing reaches every other member with a name, and nobody else', async () => {
    const [a, b, c, d] = await Promise.all([alice, bob, cara, dave].map(connected));
    const received = Promise.all([waitFor(b, 'chat:typing'), waitFor(c, 'chat:typing')]);
    const silent = Promise.all([expectNone(a, 'chat:typing'), expectNone(d, 'chat:typing')]);
    a.emit('chat:typing', { conversationId: group._id, typing: true });
    const expected = {
      conversationId: group._id,
      typing: true,
      userId: alice._id,
      username: 'alice',
    };
    assert.deepEqual(await received, [expected, expected]);
    await silent;
  });

  it('a message reaches every member but not an invited person', async () => {
    const [a, b, c, d] = await Promise.all([alice, bob, cara, dave].map(connected));
    const received = Promise.all([a, b, c].map((client) => waitFor(client, 'chat:message')));
    const silent = Promise.all([expectNone(d, 'chat:message'), expectNone(d, 'chat:conversation')]);
    await send(group, alice, 'hi all');
    const [own, ...others] = await received;
    assert.deepEqual([own.message.receipt, own.message.recipientCount], ['delivered', 2]);
    for (const { message } of others) {
      assert.equal(message.body, 'hi all');
      assert.equal(message.senderUser.username, 'alice');
      assert.equal('receipt' in message, false);
    }
    await silent;
  });

  it('an invite arrives live', async () => {
    const eve = await makeUser('eve');
    const e = await connected(eve);
    const conversation = waitFor(e, 'chat:conversation');
    const unread = waitFor(e, 'chat:unread');
    await api('POST', `/chat/groups/${group._id}/invites`, alice, { usernames: ['eve'] });
    assert.equal((await conversation).conversation.status, 'pending');
    assert.deepEqual(await unread, { chats: 0, requests: 1 });
  });

  it('reading tells each sender about their own messages only', async () => {
    const fromAlice = (await send(group, alice, 'one')).body.data.message;
    const fromBob = (await send(group, bob, 'two')).body.data.message;
    const [a, b, c] = await Promise.all([alice, bob, cara].map(connected));
    const received = Promise.all([waitFor(a, 'chat:receipts'), waitFor(b, 'chat:receipts')]);
    const silent = expectNone(c, 'chat:receipts');
    await api('POST', `/chat/conversations/${group._id}/read`, cara);
    const [toAlice, toBob] = await received;
    const entry = (message) => [
      { messageId: message._id, receipt: 'sent', seenCount: 1, recipientCount: 2 },
    ];
    assert.deepEqual(toAlice.receipts, entry(fromAlice));
    assert.deepEqual(toBob.receipts, entry(fromBob));
    await silent;
  });

  it('a removed person is told, and gets no later messages', async () => {
    const b = await connected(bob);
    const removed = waitFor(b, 'chat:conversation-removed');
    await api('DELETE', `/chat/groups/${group._id}/members/${bob._id}`, alice);
    assert.deepEqual(await removed, { conversationId: group._id });
    const silent = Promise.all([expectNone(b, 'chat:message'), expectNone(b, 'chat:conversation')]);
    await send(group, alice, 'secret');
    await silent;
  });

  for (const [action, act] of [
    ['leaves', () => api('POST', `/chat/groups/${group._id}/leave`, cara)],
    ['is removed', () => api('DELETE', `/chat/groups/${group._id}/members/${cara._id}`, alice)],
  ]) {
    it(`seen counts update live when someone ${action}`, async () => {
      const { message } = (await send(group, alice, 'hi')).body.data;
      await api('POST', `/chat/conversations/${group._id}/read`, bob);
      const a = await connected(alice);
      const received = waitFor(a, 'chat:receipts');
      await act();
      assert.deepEqual((await received).receipts, [
        { messageId: message._id, receipt: 'seen', seenCount: 1, recipientCount: 1 },
      ]);
    });
  }

  it('ignoring tells the owner nothing', async () => {
    const [a, d] = await Promise.all([alice, dave].map(connected));
    const removed = waitFor(d, 'chat:conversation-removed');
    const silent = Promise.all([
      expectNone(a, 'chat:conversation'),
      expectNone(a, 'chat:conversation-removed'),
    ]);
    await api('POST', `/chat/conversations/${group._id}/ignore`, dave);
    await removed;
    await silent;
  });

  it('renaming updates members and invited people', async () => {
    const [b, d] = await Promise.all([bob, dave].map(connected));
    const received = Promise.all([
      waitFor(b, 'chat:conversation'),
      waitFor(d, 'chat:conversation'),
    ]);
    await api('PATCH', `/chat/groups/${group._id}`, alice, { name: 'Beach' });
    assert.deepEqual(
      (await received).map((p) => [p.conversation.name, p.conversation.status]),
      [
        ['Beach', 'accepted'],
        ['Beach', 'pending'],
      ]
    );
  });
});
