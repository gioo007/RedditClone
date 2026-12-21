import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { ChatImage, Conversation, Message } from '../src/models/index.js';
import {
  api,
  cid,
  createGroup,
  join,
  makeUser,
  resetChat,
  startHarness,
} from './helpers/chatHarness.js';

let harness;

const conversationOf = (group, user) => api('GET', `/chat/conversations/${group._id}`, user);
const names = (users) => users.map((u) => u.username);

before(
  async () => {
    harness = await startHarness();
  },
  { timeout: 300000 }
);

after(() => harness?.stop());

beforeEach(resetChat);

describe('Groups: creating', () => {
  it('creates a group with the creator as owner and only member', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    const res = await api('POST', '/chat/groups', alice, {
      name: '  Weekend Hike ',
      usernames: ['BOB', 'bob'],
      clientId: cid(),
    });
    assert.equal(res.status, 201);
    const group = res.body.data.conversation;
    assert.equal(group.type, 'group');
    assert.equal(group.name, 'Weekend Hike');
    assert.equal(group.status, 'accepted');
    assert.equal(group.owner.username, 'alice');
    assert.equal(group.memberCount, 1);
    assert.deepEqual(names(group.members), ['alice']);
    assert.deepEqual(names(group.invited), ['bob']);
    assert.equal(group.otherUser, null);
  });

  it('a retry with the same clientId returns the same group', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    const body = { name: 'Hike', usernames: ['bob'], clientId: cid() };
    const results = await Promise.all([1, 2].map(() => api('POST', '/chat/groups', alice, body)));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    assert.equal(await Conversation.countDocuments(), 1);
  });

  it('an unknown username creates nothing and is named in the error', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    const res = await api('POST', '/chat/groups', alice, {
      name: 'Hike',
      usernames: ['bob', 'ghost'],
      clientId: cid(),
    });
    assert.equal(res.status, 404);
    assert.match(res.body.error.message, /ghost/);
    assert.equal(await Conversation.countDocuments(), 0);
  });

  it('rejects bad input', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    const many = Array.from({ length: 20 }, (_, i) => `friend${i}`);
    const cases = [
      { name: '   ', usernames: ['bob'] },
      { name: 'x'.repeat(51), usernames: ['bob'] },
      { name: 'Hike', usernames: [] },
      { name: 'Hike', usernames: many },
      { name: 'Hike', usernames: ['bob', 'Alice'] },
    ];
    for (const body of cases) {
      const res = await api('POST', '/chat/groups', alice, { ...body, clientId: cid() });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(await Conversation.countDocuments(), 0);
  });
});

describe('Groups: who can see what', () => {
  it('an invited person sees only the invite', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const group = await createGroup(alice, ['bob']);

    const res = await conversationOf(group, bob);
    assert.equal(res.status, 200);
    const invite = res.body.data;
    assert.equal(invite.status, 'pending');
    assert.equal(invite.isRequester, false);
    assert.equal(invite.name, 'Weekend Hike');
    assert.equal(invite.owner.username, 'alice');
    assert.equal(invite.memberCount, 1);
    assert.equal(invite.lastMessage, null);
    assert.equal(invite.unreadCount, 0);
    assert.equal('members' in invite, false);
    assert.equal('invited' in invite, false);
    assert.equal((await api('GET', `/chat/conversations/${group._id}/messages`, bob)).status, 404);
  });

  it('outsiders get 404', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    const eve = await makeUser('eve');
    const group = await createGroup(alice, ['bob']);
    assert.equal((await conversationOf(group, eve)).status, 404);
    assert.equal((await api('GET', `/chat/conversations/${group._id}/messages`, eve)).status, 404);
  });

  it('a group appears in the list next to a chat without a type', async () => {
    const alice = await makeUser('alice');
    await makeUser('bob');
    await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    await Conversation.collection.updateMany({}, { $unset: { type: '' } });
    await createGroup(alice, ['bob']);
    const list = await api('GET', '/chat/conversations', alice);
    assert.deepEqual(
      list.body.data.map((c) => c.type),
      ['group', 'direct']
    );
  });
});

describe('Groups: answering an invite', () => {
  let alice;
  let bob;
  let group;
  const unread = async (user) => (await api('GET', '/chat/unread', user)).body.data;
  const folder = async (user, name) =>
    (await api('GET', `/chat/conversations?folder=${name}`, user)).body.data;
  const ignore = (user) => api('POST', `/chat/conversations/${group._id}/ignore`, user);

  beforeEach(async () => {
    alice = await makeUser('alice');
    bob = await makeUser('bob');
    group = await createGroup(alice, ['bob']);
  });

  it('the invite is in Requests and not in Chats', async () => {
    assert.deepEqual(
      (await folder(bob, 'requests')).map((c) => c._id),
      [group._id]
    );
    assert.deepEqual(await folder(bob, 'chats'), []);
    assert.deepEqual(await folder(alice, 'requests'), []);
  });

  it('accepting makes a member with nothing unread and removes the invite', async () => {
    assert.deepEqual(await unread(bob), { chats: 0, requests: 1 });
    const res = await join(group, bob);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'accepted');
    assert.deepEqual(names(res.body.data.members), ['alice', 'bob']);
    assert.equal(res.body.data.unreadCount, 0);
    assert.deepEqual(await unread(bob), { chats: 0, requests: 0 });
    assert.equal((await folder(bob, 'chats')).length, 1);
    assert.deepEqual((await conversationOf(group, alice)).body.data.invited, []);
  });

  it('ignoring hides the invite, and the owner still sees "invited"', async () => {
    assert.equal((await ignore(bob)).status, 200);
    assert.deepEqual(await folder(bob, 'requests'), []);
    assert.deepEqual(await unread(bob), { chats: 0, requests: 0 });
    assert.equal((await conversationOf(group, bob)).status, 404);
    assert.equal((await join(group, bob)).status, 404);
    assert.deepEqual(names((await conversationOf(group, alice)).body.data.invited), ['bob']);
  });

  it('invites are dated and sorted by when they were sent, not by group activity', async () => {
    const day = (n) => new Date(Date.UTC(2026, 0, n));
    const carol = await makeUser('carol');
    const quiet = await createGroup(alice, ['bob'], 'Quiet');
    await api('POST', '/chat/conversations', carol, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    const setDates = (filter, active, invited) =>
      Conversation.updateOne(filter, {
        $set: {
          lastMessageAt: day(active),
          ...(invited && { 'invites.0.createdAt': day(invited) }),
        },
      });
    await setDates({ _id: group._id }, 28, 10);
    await setDates({ _id: quiet._id }, 1, 20);
    await setDates({ requestedBy: carol._id }, 15);

    const list = (cursor = '') =>
      api('GET', `/chat/conversations?folder=requests&limit=2${cursor}`, bob);
    const first = (await list()).body;
    const second = (await list(`&cursor=${first.pagination.nextCursor}`)).body;
    assert.deepEqual(
      [...first.data, ...second.data].map((c) => [c.name || c.otherUser.username, c.lastMessageAt]),
      [
        ['Quiet', day(20).toISOString()],
        ['carol', day(15).toISOString()],
        ['Weekend Hike', day(10).toISOString()],
      ]
    );
    assert.equal(second.pagination.hasMore, false);
    assert.equal((await conversationOf(group, bob)).body.data.lastMessageAt, day(10).toISOString());
  });

  it('a member cannot accept or ignore', async () => {
    assert.equal((await join(group, alice)).status, 400);
    assert.equal((await ignore(alice)).status, 400);
  });

  it('a two-member group is separate from the one-to-one chat of that pair', async () => {
    await join(group, bob);
    assert.equal((await api('GET', '/chat/conversations/with/bob', alice)).status, 404);
    const direct = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    assert.equal(direct.status, 201);
    assert.notEqual(direct.body.data.conversation._id, group._id);
  });
});

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const messagesPath = (group) => `/chat/conversations/${group._id}/messages`;
const send = (group, user, body, extra = {}) =>
  api('POST', messagesPath(group), user, { body, clientId: cid(), ...extra });
const read = (group, user) => api('POST', `/chat/conversations/${group._id}/read`, user);
const history = async (group, user) => (await api('GET', messagesPath(group), user)).body.data;
const receiptOf = (m) => [m.receipt, m.seenCount, m.recipientCount];

async function groupOfThree() {
  const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
  const group = await createGroup(alice, ['bob', 'cara']);
  await join(group, bob);
  await join(group, cara);
  return { alice, bob, cara, group };
}

describe('Groups: messages and receipts', () => {
  it('counts who has seen a message, and is "seen" only when everyone has', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    const sent = (await send(group, alice, 'Saturday?')).body.data.message;
    assert.deepEqual(receiptOf(sent), ['sent', 0, 2]);

    await read(group, bob);
    let [mine] = await history(group, alice);
    assert.deepEqual(receiptOf(mine), ['sent', 1, 2]);

    await history(group, cara);
    [mine] = await history(group, alice);
    assert.deepEqual(receiptOf(mine), ['delivered', 1, 2]);

    await read(group, cara);
    [mine] = await history(group, alice);
    assert.deepEqual(receiptOf(mine), ['seen', 2, 2]);

    const [theirs] = await history(group, bob);
    assert.equal(theirs.senderUser.username, 'alice');
    assert.equal('receipt' in theirs, false);
    assert.equal('seenCount' in theirs, false);
  });

  it('messages sent alone stay "sent" after a new member reads them', async () => {
    const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    assert.equal((await send(group, alice, 'hello?')).status, 201);
    await join(group, bob);
    assert.equal((await history(group, bob)).length, 1);
    await read(group, bob);
    const [mine] = await history(group, alice);
    assert.deepEqual(receiptOf(mine), ['sent', 0, 0]);
  });

  it('unread goes up for every other member', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    await send(group, alice, 'hi');
    const counts = await Promise.all(
      [alice, bob, cara].map(async (u) => (await conversationOf(group, u)).body.data.unreadCount)
    );
    assert.deepEqual(counts, [0, 1, 1]);
  });

  it('one read marks messages from several senders', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    await send(group, alice, 'one');
    await send(group, bob, 'two');
    await read(group, cara);
    const fromAlice = (await history(group, alice)).find((m) => m.body === 'one');
    const fromBob = (await history(group, bob)).find((m) => m.body === 'two');
    assert.equal(fromAlice.seenCount, 1);
    assert.equal(fromBob.seenCount, 1);
  });

  it('someone who joins later is not counted', async () => {
    const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
    const group = await createGroup(alice, ['bob', 'cara']);
    await join(group, bob);
    await send(group, alice, 'hi');
    await join(group, cara);
    await read(group, cara);
    const [mine] = await history(group, alice);
    assert.deepEqual([mine.seenCount, mine.recipientCount], [0, 1]);
  });

  it('message info lists each person, for the sender only', async () => {
    const { alice, bob, group } = await groupOfThree();
    const { message } = (await send(group, alice, 'hi')).body.data;
    await read(group, bob);
    const path = `${messagesPath(group)}/${message._id}`;
    const { info } = (await api('GET', path, alice)).body.data;
    assert.ok(info.sentAt);
    assert.deepEqual(names(info.recipients.map((r) => r.user)).sort(), ['bob', 'cara']);
    const row = (name) => info.recipients.find((r) => r.user.username === name);
    assert.ok(row('bob').readAt && row('bob').deliveredAt);
    assert.deepEqual([row('cara').readAt, row('cara').deliveredAt], [null, null]);
    assert.equal((await api('GET', path, bob)).status, 403);
  });

  it('images, edits and deletes work for members, and stay hidden from invited people', async () => {
    const { alice, bob, group } = await groupOfThree();
    const dave = await makeUser('dave');
    await Conversation.updateOne({ _id: group._id }, { $push: { invites: { user: dave._id } } });
    const sent = await send(group, alice, 'look', { image: { data: PNG, width: 1, height: 1 } });
    const path = `${messagesPath(group)}/${sent.body.data.message._id}`;
    assert.equal((await api('GET', `${path}/image`, bob)).body.data.data, PNG);
    assert.equal((await api('GET', `${path}/image`, dave)).status, 404);
    assert.equal((await api('GET', path, dave)).status, 404);
    assert.equal((await send(group, dave, 'let me in')).status, 404);

    assert.equal((await api('PATCH', path, bob, { body: 'x' })).status, 403);
    const edited = await api('PATCH', path, alice, { body: 'look here' });
    assert.equal(edited.body.data.message.senderUser.username, 'alice');
    assert.equal((await history(group, bob))[0].body, 'look here');
    assert.equal((await api('DELETE', path, alice)).status, 200);
    assert.equal((await history(group, bob))[0].deleted, true);
  });

  it('the list preview names the sender', async () => {
    const { alice, bob, group } = await groupOfThree();
    await send(group, alice, 'hi all');
    const { lastMessage } = (await conversationOf(group, bob)).body.data;
    assert.equal(lastMessage.body, 'hi all');
    assert.equal(lastMessage.senderUsername, 'alice');
    assert.equal(lastMessage.sender, alice._id);
  });
});

const memberPath = (group, user) => `/chat/groups/${group._id}/members/${user._id}`;
const remove = (group, owner, user) => api('DELETE', memberPath(group, user), owner);
const leave = (group, user) => api('POST', `/chat/groups/${group._id}/leave`, user);
const rename = (group, user, name) => api('PATCH', `/chat/groups/${group._id}`, user, { name });
const invite = (group, owner, usernames) =>
  api('POST', `/chat/groups/${group._id}/invites`, owner, { usernames });
const requestCount = async (user) => (await api('GET', '/chat/unread', user)).body.data.requests;

describe('Groups: managing people', () => {
  it('only the owner can invite, remove or rename', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    const [dave, eve] = await Promise.all(['dave', 'eve'].map(makeUser));
    assert.equal((await invite(group, alice, ['dave'])).status, 200);
    for (const [user, status] of [
      [bob, 403],
      [dave, 404],
      [eve, 404],
    ]) {
      assert.equal((await invite(group, user, ['eve'])).status, status);
      assert.equal((await remove(group, user, cara)).status, status);
      assert.equal((await rename(group, user, 'Mine')).status, status);
    }
    const renamed = await rename(group, alice, ' Beach ');
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.data.name, 'Beach');
    assert.equal((await rename(group, alice, '  ')).status, 400);
  });

  it('inviting skips people already in or invited, and rejects unknown names', async () => {
    const [alice, bob] = await Promise.all(['alice', 'bob', 'cara', 'dave'].map(makeUser));
    const group = await createGroup(alice, ['bob', 'cara']);
    await join(group, bob);
    const res = await invite(group, alice, ['Bob', 'cara', 'dave']);
    assert.equal(res.status, 200);
    assert.deepEqual(names(res.body.data.members), ['alice', 'bob']);
    assert.deepEqual(names(res.body.data.invited), ['cara', 'dave']);
    assert.equal((await invite(group, alice, ['ghost'])).status, 404);
    assert.equal((await invite(group, alice, ['alice'])).status, 400);
  });

  it('simultaneous invites cannot pass 20 people', async () => {
    const alice = await makeUser('alice');
    const friends = Array.from({ length: 22 }, (_, i) => `friend${i}`);
    await Promise.all(friends.map(makeUser));
    const group = await createGroup(alice, friends.slice(0, 18));
    const results = await Promise.all(
      friends.slice(18).map((name) => invite(group, alice, [name]))
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400, 400]);
    const saved = await Conversation.findById(group._id);
    assert.equal(saved.participants.length + saved.invites.length, 20);
  });

  it('a removed member loses access, and their messages keep their name', async () => {
    const { alice, bob, group } = await groupOfThree();
    await send(group, bob, 'bye');
    assert.equal((await remove(group, alice, bob)).status, 200);
    assert.equal((await conversationOf(group, bob)).status, 404);
    assert.equal((await send(group, bob, 'still here?')).status, 404);
    assert.equal((await history(group, alice))[0].senderUser.username, 'bob');
  });

  it('a cancelled invite cannot be accepted', async () => {
    const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    assert.equal((await remove(group, alice, bob)).status, 200);
    assert.equal((await join(group, bob)).status, 404);
    assert.equal(await requestCount(bob), 0);
  });

  it('re-inviting someone who ignored does not bring the request back', async () => {
    const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    await api('POST', `/chat/conversations/${group._id}/ignore`, bob);
    assert.equal((await remove(group, alice, bob)).status, 200);
    assert.equal((await invite(group, alice, ['bob'])).status, 200);
    assert.equal(await requestCount(bob), 0);
  });

  it('the owner cannot remove themselves or someone who is not there', async () => {
    const { alice, group } = await groupOfThree();
    const eve = await makeUser('eve');
    assert.equal((await remove(group, alice, alice)).status, 400);
    assert.equal((await remove(group, alice, eve)).status, 404);
  });

  for (const [moment, method] of [
    ['before the message is saved', 'findOne'],
    ['while the message is being saved', 'create'],
  ]) {
    it(`someone removed ${moment} gets 404 and nothing is stored`, async (t) => {
      const { alice, bob, group } = await groupOfThree();
      const original = Message[method];
      let removal;
      t.mock.method(Message, method, async function removeFirst(...args) {
        if (!removal) {
          removal = remove(group, alice, bob);
          await removal;
        }
        return original.apply(this, args);
      });
      const sent = await send(group, bob, 'too late');
      assert.equal((await removal).status, 200);
      assert.equal(sent.status, 404);
      assert.equal(await Message.countDocuments(), 0);
      assert.equal((await conversationOf(group, alice)).body.data.lastMessage, null);
    });
  }

  it('too many invite requests in a row are refused', async () => {
    const [alice] = await Promise.all(['alice', 'bob'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await invite(group, alice, ['bob'])).status, 200);
    }
    assert.equal((await invite(group, alice, ['bob'])).status, 429);
  });
});

describe('Groups: leaving', () => {
  it('the longest-standing member takes over when the owner leaves', async () => {
    const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
    const group = await createGroup(alice, ['bob', 'cara']);
    await join(group, cara);
    await join(group, bob);
    assert.equal((await leave(group, alice)).status, 200);
    assert.equal((await conversationOf(group, bob)).body.data.owner.username, 'cara');
    assert.equal((await conversationOf(group, alice)).status, 404);
  });

  it('the owner leaving while someone accepts leaves one valid owner', async () => {
    const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
    const group = await createGroup(alice, ['bob', 'cara']);
    await join(group, bob);
    await Promise.all([leave(group, alice), join(group, cara)]);
    const saved = await Conversation.findById(group._id);
    assert.equal(String(saved.owner), bob._id);
    assert.deepEqual(saved.participants.map(String), [bob._id, cara._id]);
  });

  it('someone who left no longer holds back "seen"', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    await send(group, alice, 'hi');
    await read(group, bob);
    await leave(group, cara);
    assert.deepEqual(receiptOf((await history(group, alice))[0]), ['seen', 1, 1]);
  });

  it('leaving and joining again needs a new invite and starts with nothing unread', async () => {
    const { alice, bob, group } = await groupOfThree();
    await send(group, alice, 'one');
    await leave(group, bob);
    await send(group, alice, 'two');
    assert.equal((await join(group, bob)).status, 404);
    await invite(group, alice, ['bob']);
    const back = await join(group, bob);
    assert.equal(back.status, 200);
    assert.equal(back.body.data.unreadCount, 0);
  });

  it('joining again counts the messages someone missed as seen', async () => {
    const { alice, bob, cara, group } = await groupOfThree();
    await send(group, alice, 'hi');
    await read(group, bob);
    await leave(group, cara);
    await invite(group, alice, ['cara']);
    await join(group, cara);
    assert.deepEqual(receiptOf((await history(group, alice))[0]), ['seen', 2, 2]);
  });

  it('the last member leaving deletes everything', async () => {
    const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    await send(group, alice, 'pic', { image: { data: PNG, width: 1, height: 1 } });
    assert.equal(await ChatImage.countDocuments(), 1);
    assert.equal((await leave(group, alice)).status, 200);
    const left = await Promise.all(
      [Conversation, Message, ChatImage].map((M) => M.countDocuments())
    );
    assert.deepEqual(left, [0, 0, 0]);
    assert.equal(await requestCount(bob), 0);
  });

  it('invited people and outsiders cannot leave, and nobody can leave a one-to-one chat', async () => {
    const [alice, bob, eve] = await Promise.all(['alice', 'bob', 'eve'].map(makeUser));
    const group = await createGroup(alice, ['bob']);
    assert.equal((await leave(group, bob)).status, 404);
    assert.equal((await leave(group, eve)).status, 404);
    const direct = await api('POST', '/chat/conversations', alice, {
      username: 'bob',
      body: 'hi',
      clientId: cid(),
    });
    assert.equal((await leave(direct.body.data.conversation, alice)).status, 404);
  });
});
