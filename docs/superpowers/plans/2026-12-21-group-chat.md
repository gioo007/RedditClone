# Group Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add private, invite-only group chats of up to 20 people to the existing chat.

**Architecture:** `Conversation` gains `type: 'group'`. `participants` holds accepted members only, and pending invites live in a separate array, so existing access checks keep invited people out. Shared chat code moves to one module used by both the existing chat service and a new group service. The client reuses the chat page and adds two dialogs.

**Tech Stack:** Node, Express, Mongoose, Zod, Socket.IO, `node:test` with `mongodb-memory-server`; React 18, React Router, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-21-group-chat-design.md`

## Global Constraints

- **No git writes.** Never commit, stage, push or switch branches. Each task ends with a checkpoint instead of a commit.
- **No code comments** in new code. Leave teammates' existing comments alone.
- No new dependencies and no data migration.
- Existing chat tests pass **unchanged**. Baseline: 93 server chat tests (`chat`, `chat.socket`, `chat.images`) and 103 client tests.
- Existing records have no `type`: query `type: 'group'` or `type: { $ne: 'group' }`, never `type: 'direct'`.
- Group name: 1 to 50 characters after trimming. Members plus invites: at most 20.
- One-to-one API and socket payloads keep their current fields and values. The only addition is `type: 'direct'` on conversations.
- Mongoose does not cast values inside pipeline updates or `$expr`. Pass `ObjectId`s there, not strings.
- Run server commands from `server/` and client commands from `client/`.

## Review Focus

1. Someone is removed while their message is being sent: 404, and nothing is stored. (Task 4)
2. The owner leaves at the same moment an invite is accepted: the group has exactly one owner, who is a member. (Task 4)
3. Someone leaves, is invited again and accepts: no unread count left over from before. (Task 4)
4. Messages sent while the owner was alone, read later by a new member: they stay "Sent" with no counts. (Task 3)
5. Usernames typed as `u/Sara, @omar sara`: understood as `sara` and `omar`. (Task 6)

## File Structure

| File | Responsibility |
| --- | --- |
| `server/src/models/Conversation.js`, `Message.js` | New fields, validation, index |
| `server/src/services/chatShared.js` (new) | Views, loaders, emitters, unread summary, transaction helper |
| `server/src/services/chat.service.js` | Existing chat actions, now for both types |
| `server/src/services/chatGroup.service.js` (new) | Create, invite, answer, rename, remove, leave |
| `server/src/schemas/chat.schema.js`, `middleware/rateLimit.js`, `routes/chat.routes.js`, `controllers/chat.controller.js` | Routes and validation |
| `server/src/realtime/socket.js` | Typing to every other member |
| `server/tests/helpers/chatHarness.js` (new) | Shared setup for the new test files |
| `server/tests/chat.groups.test.js`, `chat.groups.socket.test.js` (new) | Group tests |
| `client/src/utils/groupChat.js` (new) | Titles, typing text, sender names, username parsing |
| `client/src/components/chat/NewGroupDialog.jsx`, `MembersDialog.jsx` (new) | Group dialogs |
| Existing files in `client/src/components/chat/`, `pages/ChatPage.jsx`, `api/index.js`, `utils/chatMessages.js`, `utils/messageInfo.js` | Group display |

---

### Task 1: Create and view groups

**Files:** Create `services/chatShared.js`, `services/chatGroup.service.js`, `tests/helpers/chatHarness.js`, `tests/chat.groups.test.js`. Modify both models, `chat.service.js`, `chat.schema.js`, `chat.routes.js`, `chat.controller.js` (all under `server/`).

**Interfaces produced:**

- From `chatShared.js`, moved unchanged from `chat.service.js`: `USER_FIELDS`, `idOf`, `readUnread`, `toUserView`, `receiptOf`, `withTransaction`, `getUnreadSummary`, `emitUnread`, `conversationNotFound`, `loadConversationFor(userId, id)`, `emitConversationToParticipants(id, userIds)`, `toConversationView(conversation, viewerId)`, `toMessageView(message, viewerId)`
- New in `chatShared.js`: `isGroup(conversation): boolean`; `CONVERSATION_POPULATE` covering `participants`, `owner`, `invites.user` and `lastMessage.sender` with `USER_FIELDS`; `loadViewableConversation(userId, id)`, which also finds a group for someone with an unanswered, non-ignored invite
- From `Conversation.js`: `MAX_GROUP_SIZE = 20`
- `createGroup({ userId, name, usernames, clientId }): Promise<{ conversation, created }>`
- `resolveUsernames(usernames): Promise<User[]>`, which lowercases, removes duplicates and throws 404 `User not found: ghost, nobody` for unknown names
- From the harness: `startHarness({ sockets = false })` returning `{ stop }`, `resetChat()`, `makeUser(username)`, `api(method, path, user, body)`, `cid()`, `createGroup(owner, usernames, name = 'Weekend Hike')` returning the conversation, and `connected(user)`, `waitFor(client, event)`, `expectNone(client, event)`, `closeClients()`

- [ ] **Step 1: Move the shared functions into `chatShared.js`** and import them in `chat.service.js`. No behaviour change.

- [ ] **Step 2: Check the move**

Run: `npx cross-env NODE_ENV=test node --test --test-concurrency=1 tests/chat.test.js tests/chat.socket.test.js tests/chat.images.test.js`
Expected: 93 pass, 0 fail.

- [ ] **Step 3: Write the harness**, using the setup in `chat.test.js` and `chat.socket.test.js`. `resetChat` also clears `ChatImage` and resets the rate limiters.

- [ ] **Step 4: Write the failing tests** in `chat.groups.test.js`

```js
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
    assert.deepEqual(group.members.map((m) => m.username), ['alice']);
    assert.deepEqual(group.invited.map((m) => m.username), ['bob']);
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
});
```

Also add, using the same calls:
  - `rejects bad input`: 400 for a blank name, a 51-character name, no usernames, 20 usernames, and inviting yourself.
  - `an invited person sees only the invite`: bob's `GET /chat/conversations/:id` has `status: 'pending'`, `isRequester: false`, `name`, `owner.username: 'alice'`, `memberCount: 1`, `lastMessage: null`, `unreadCount: 0`, and no `members` or `invited` keys. His `GET .../messages` returns 404.
  - `outsiders get 404` for the conversation and its messages.
  - `a group appears in the creator's list next to a chat without a type`: create a one-to-one chat, `$unset` its `type` through `Conversation.collection`, then expect both in alice's list with types `group` and `direct`.

- [ ] **Step 5: Run them and see them fail**

Run: `npx cross-env NODE_ENV=test node --test tests/chat.groups.test.js`
Expected: FAIL with 404 from `POST /chat/groups`.

- [ ] **Step 6: Change `Conversation`** to match the spec's data table. Direct needs exactly 2 participants and groups 1 to 20. Extend the `pre('validate')` hook so groups are neither sorted nor given a pair key. Add the `{ 'invites.user': 1, lastMessageAt: -1, _id: -1 }` index.

- [ ] **Step 7: Implement `createGroup` and the group view.** Set `pairKey` to `group:<userId>:<clientId>`. On a duplicate-key error, load and return the existing group with `created: false`. `toConversationView` returns `invited` to the owner only, and adds `lastMessage.senderUsername` for groups. `getConversation` uses `loadViewableConversation`. After creating, emit `chat:conversation` to the creator and invited people, and `chat:unread` to invited people.

- [ ] **Step 8: Add `POST /chat/groups`** with `createGroupBodySchema` (`name`, `usernames` array of 1 to 19, `clientId`) and `chatStartRateLimiter`. Return 201 when created, otherwise 200, with `{ conversation }`.

- [ ] **Step 9: Run the group tests and the Step 2 command.** Expected: all pass.

- [ ] **Step 10: Checkpoint.** Run `npm run lint`. Expected: no errors. Do not commit.

---

### Task 2: Accept and ignore invites

**Files:** Modify `chatGroup.service.js`, `chat.service.js`, `chatShared.js`. Test: `chat.groups.test.js`.

**Interfaces:**
- Consumes: `loadViewableConversation`, `isGroup`, `createGroup` (harness)
- Produces: `acceptInvite({ userId, conversationId })` and `ignoreInvite({ userId, conversationId })`; harness helper `join(group, user)`, which calls the accept route

- [ ] **Step 1: Write the failing tests**

```js
it('accepting makes a member with nothing unread and removes the invite', async () => {
  const [alice, bob] = [await makeUser('alice'), await makeUser('bob')];
  const group = await createGroup(alice, ['bob']);
  assert.deepEqual((await api('GET', '/chat/unread', bob)).body.data, { chats: 0, requests: 1 });

  const res = await api('POST', `/chat/conversations/${group._id}/accept`, bob);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'accepted');
  assert.deepEqual(res.body.data.members.map((m) => m.username), ['alice', 'bob']);
  assert.equal(res.body.data.unreadCount, 0);
  assert.deepEqual((await api('GET', '/chat/unread', bob)).body.data, { chats: 0, requests: 0 });
});

it('ignoring hides the invite, and the owner still sees "invited"', async () => {
  const [alice, bob] = [await makeUser('alice'), await makeUser('bob')];
  const group = await createGroup(alice, ['bob']);
  assert.equal((await api('POST', `/chat/conversations/${group._id}/ignore`, bob)).status, 200);
  const requests = await api('GET', '/chat/conversations?folder=requests', bob);
  assert.equal(requests.body.data.length, 0);
  assert.equal((await api('GET', `/chat/conversations/${group._id}`, bob)).status, 404);
  assert.equal((await api('POST', `/chat/conversations/${group._id}/accept`, bob)).status, 404);
  const owners = await api('GET', `/chat/conversations/${group._id}`, alice);
  assert.deepEqual(owners.body.data.invited.map((m) => m.username), ['bob']);
});
```

Also add:
  - `the invite is in Requests and not in Chats` before bob answers.
  - `a member cannot accept or ignore`: 400 for alice on both.
  - `a two-member group is separate from the pair's one-to-one chat`: after bob joins, `GET /chat/conversations/with/bob` as alice is 404. Starting a chat with bob then returns 201 with a different id.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.** `acceptRequest` and `ignoreRequest` call the group versions when the conversation is a group.
  - Accept is one conditional update that matches `invites.user: userId` and `ignoredBy: { $ne: userId }`. It pulls the invite, pushes to `participants` and sets the person's unread count to 0. No match returns 404.
  - Ignore adds to `ignoredBy` and keeps the invite. It returns the invite view as it was before ignoring, since the group can no longer be loaded for that person.
  - `folderFilter('requests')` and `getUnreadSummary` include groups with a non-ignored invite for the user.
  - Accept emits `chat:conversation` to all members. Ignore emits `chat:conversation-removed` `{ conversationId }` to that person only. Both emit `chat:unread` to the person answering.

- [ ] **Step 4: Run the group tests and the one-to-one chat tests.** Expected: all pass.

- [ ] **Step 5: Checkpoint.** `npm run lint` passes. Do not commit.

---

### Task 3: Group messages and receipts

**Files:** Modify `Message.js`, `chatShared.js`, `chat.service.js`. Test: `chat.groups.test.js`.

**Interfaces:**
- Consumes: `join`, `createGroup`
- Produces: `toMessageView(message, viewerId, conversation = null)`, where passing a group adds `senderUser`, and on the viewer's own messages `seenCount` and `recipientCount`; `countedRecipients(message, conversation)`, returning entries whose user is still a member; group message info `{ sentAt, editedAt, recipients: [{ user, deliveredAt, readAt }] }`; group `chat:receipts` entries `{ messageId, receipt, seenCount, recipientCount }`

- [ ] **Step 1: Write the failing tests**

```js
const send = (group, user, body) =>
  api('POST', `/chat/conversations/${group._id}/messages`, user, { body, clientId: cid() });
const read = (group, user) => api('POST', `/chat/conversations/${group._id}/read`, user);
const history = async (group, user) =>
  (await api('GET', `/chat/conversations/${group._id}/messages`, user)).body.data;

it('counts who has seen a message, and is "seen" only when everyone has', async () => {
  const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
  const group = await createGroup(alice, ['bob', 'cara']);
  await join(group, bob);
  await join(group, cara);

  const sent = (await send(group, alice, 'Saturday?')).body.data.message;
  assert.deepEqual([sent.receipt, sent.seenCount, sent.recipientCount], ['sent', 0, 2]);

  await read(group, bob);
  let [mine] = await history(group, alice);
  assert.deepEqual([mine.receipt, mine.seenCount], ['sent', 1]);

  await read(group, cara);
  [mine] = await history(group, alice);
  assert.deepEqual([mine.receipt, mine.seenCount], ['seen', 2]);

  const [theirs] = await history(group, bob);
  assert.equal(theirs.senderUser.username, 'alice');
  assert.equal('receipt' in theirs, false);
  assert.equal('seenCount' in theirs, false);
});

it('messages sent alone stay "sent" after a new member reads them', async () => {
  const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
  const group = await createGroup(alice, ['bob']);
  await send(group, alice, 'hello?');
  await join(group, bob);
  assert.equal((await history(group, bob)).length, 1);
  await read(group, bob);
  const [mine] = await history(group, alice);
  assert.deepEqual([mine.receipt, mine.seenCount, mine.recipientCount], ['sent', 0, 0]);
});
```

Also add:
  - `unread goes up for every other member`: 1 for bob and cara, 0 for alice.
  - `one read marks messages from several senders`: alice and bob each send, cara reads, and both messages have `seenCount: 1`.
  - `someone who joins later is not counted`: `recipientCount` stays 1 after cara joins.
  - `message info lists each person`: the sender gets one row per recipient with times; bob gets 403.
  - `images, edits and deletes work for members`, and an invited person gets 404 for the image and message info. Use the PNG from `chat.images.test.js`.
  - `the list preview names the sender`: `lastMessage.senderUsername` is `alice`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement sending.** Add `recipients` to `Message`. For groups, load the conversation inside the transaction, build `recipients` and the unread increments from it, and update the conversation with `participants: userId` in the filter. If nothing matches, throw `conversationNotFound()`. Writing to the same document makes MongoDB retry if membership changed in between. Check who is online in parallel, then set those entries' `deliveredAt`.

- [ ] **Step 4: Implement receipts.** For groups, `markMessagesSeen` and the delivered step in `listMessages` update the reader's entry with `arrayFilters`, setting `deliveredAt` as well if it is empty. Then emit receipts grouped by sender. A group receipt is `seen` or `delivered` only when `countedRecipients` is non-empty and all of its entries qualify. The one-to-one path stays as it is.

- [ ] **Step 5: Run the group tests and the one-to-one chat tests.** Expected: all pass.

- [ ] **Step 6: Checkpoint.** `npm run lint` passes. Do not commit.

---

### Task 4: Invite, remove, rename and leave

**Files:** Modify `chatGroup.service.js`, `chat.schema.js`, `rateLimit.js`, `chat.routes.js`, `chat.controller.js`, `tests/helpers/chatHarness.js`. Test: `chat.groups.test.js`.

**Interfaces:**
- Consumes: `resolveUsernames`, `MAX_GROUP_SIZE`, `send`, `history`
- Produces: `renameGroup({ userId, conversationId, name })`, `inviteToGroup({ userId, conversationId, usernames })`, `removeFromGroup({ userId, conversationId, targetId })`, each returning the conversation view; `leaveGroup({ userId, conversationId })` returning `{ left: true }`; `chatInviteRateLimiter` (`capacity: 10`, `refillPerSecond: 1 / 60`), also reset by the harness

- [ ] **Step 1: Write the failing tests**

```js
const membersPath = (group, user) => `/chat/groups/${group._id}/members/${user._id}`;
const leave = (group, user) => api('POST', `/chat/groups/${group._id}/leave`, user);
const invite = (group, owner, usernames) =>
  api('POST', `/chat/groups/${group._id}/invites`, owner, { usernames });

it('simultaneous invites cannot pass 20 people', async () => {
  const alice = await makeUser('alice');
  const names = Array.from({ length: 22 }, (_, i) => `friend${i}`);
  await Promise.all(names.map(makeUser));
  const group = await createGroup(alice, names.slice(0, 18));
  const results = await Promise.all(names.slice(18).map((name) => invite(group, alice, [name])));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400, 400]);
  const saved = await Conversation.findById(group._id);
  assert.equal(saved.participants.length + saved.invites.length, 20);
});

it('the longest-standing member takes over when the owner leaves', async () => {
  const [alice, bob, cara] = await Promise.all(['alice', 'bob', 'cara'].map(makeUser));
  const group = await createGroup(alice, ['bob', 'cara']);
  await join(group, cara);
  await join(group, bob);
  assert.equal((await leave(group, alice)).status, 200);
  const view = (await api('GET', `/chat/conversations/${group._id}`, bob)).body.data;
  assert.equal(view.owner.username, 'cara');
  assert.equal((await history(group, alice)), undefined);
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

it('re-inviting someone who ignored does not bring the request back', async () => {
  const [alice, bob] = await Promise.all(['alice', 'bob'].map(makeUser));
  const group = await createGroup(alice, ['bob']);
  await api('POST', `/chat/conversations/${group._id}/ignore`, bob);
  assert.equal((await api('DELETE', membersPath(group, bob), alice)).status, 200);
  assert.equal((await invite(group, alice, ['bob'])).status, 200);
  assert.equal((await api('GET', '/chat/unread', bob)).body.data.requests, 0);
});
```

Also add:
  - `only the owner can invite, remove or rename`: 403 for a member and 404 for an outsider and an invited person.
  - `inviting skips people already in or invited`: 200, with no duplicate entries.
  - `a removed member loses access, and their messages keep their name`: bob gets 404, and `senderUser.username` in alice's history is still `bob`.
  - `someone who left no longer holds back "seen"`: bob reads, cara leaves, and alice's message is `seen` with `recipientCount: 1`.
  - `leaving and joining again starts with nothing unread`.
  - `a message racing with removal is stored only if it was accepted`: run send and remove together. The status is 201 or 404, and the stored count is 1 or 0 to match.
  - `a cancelled invite cannot be accepted`: 404.
  - `the last member leaving deletes everything`: no `Conversation`, `Message` or `ChatImage` records remain, and an invited person's request count is 0.
  - `the owner cannot remove themselves`: 400. Removing someone who isn't in the group: 404.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement invite, remove and rename.** Load the group as a member first, giving 404 to outsiders, then check the owner, giving 403. Every update also has `owner: userId` in its filter.
  - Invite: work out who is new, then update only if none of them is already in and `$expr` shows room. If nothing matches, reload and try again, up to 3 times. Return 400 `This group is full (20 people at most)` when there is no room.
  - Remove: pull from both `participants` and `invites`, and unset the unread count. Leave `ignoredBy` alone.

- [ ] **Step 4: Implement `leaveGroup`.** Try these in order, and repeat up to 3 times if neither matches:
  1. When another member exists (`'participants.1': { $exists: true }`), a single pipeline update that filters the leaver out, sets `owner` to the first remaining member if the leaver was the owner, and unsets their unread count.
  2. When the leaver is the only member, a transaction that deletes the conversation, matching `participants: { $size: 1 }`, along with its messages and images.

- [ ] **Step 5: Add events and routes.** After every change, emit `chat:conversation` to members. Renaming also emits it to non-ignored invited people, and inviting emits it with `chat:unread` to newly invited people who haven't ignored this group. People who leave, are removed, or whose invite goes away get `chat:conversation-removed` and `chat:unread`. Add the four routes from the spec's API table, with `chatInviteRateLimiter` on invites.

- [ ] **Step 6: Run the group tests and the one-to-one chat tests.** Expected: all pass.

- [ ] **Step 7: Checkpoint.** `npm run lint` passes. Do not commit.

---

### Task 5: Live updates

**Files:** Modify `server/src/realtime/socket.js`, plus the services if a test finds a gap. Test: `server/tests/chat.groups.socket.test.js`.

**Interfaces produced:** group `chat:typing` payload `{ conversationId, typing, userId, username }`. The one-to-one payload stays `{ conversationId, typing }`.

- [ ] **Step 1: Write the tests**, using `startHarness({ sockets: true })`

```js
it('typing reaches every other member with a name, and nobody else', async () => {
  const [alice, bob, cara, dave] = await Promise.all(
    ['alice', 'bob', 'cara', 'dave'].map(makeUser)
  );
  const group = await createGroup(alice, ['bob', 'cara', 'dave']);
  await join(group, bob);
  await join(group, cara);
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
```

Also add:
  - `a message reaches every member but not an invited person`: the invited person gets neither `chat:message` nor `chat:conversation`.
  - `an invite arrives live`: `chat:conversation` with `status: 'pending'`, and `chat:unread` with `requests: 1`.
  - `reading tells each sender about their own messages only`: alice and bob each sent one, cara reads, and each sender gets one entry with `seenCount: 1`.
  - `a removed person is told`: `chat:conversation-removed` with the id, and no later `chat:message`.
  - `ignoring tells the owner nothing`: no `chat:conversation` or `chat:conversation-removed` for alice.

- [ ] **Step 2: Run them.** Expected: the typing test fails because only one member receives it. Fix any other failure in the task's services.

- [ ] **Step 3: Implement.** Store `username` in `socket.data` when authenticating. For groups, `relay` emits to every other participant.

- [ ] **Step 4: Run both group test files and the one-to-one chat tests.** Expected: all pass.

- [ ] **Step 5: Checkpoint.** `npm run lint` passes. Do not commit.

---

### Task 6: Client helpers

**Files:** Create `client/src/utils/groupChat.js`, `client/tests/groupChat.test.js`. Modify `utils/chatMessages.js`, `utils/messageInfo.js`, `api/index.js`, and their tests.

**Interfaces produced:**

- `isGroup(conversation): boolean`
- `conversationTitle(conversation): string`: the group name, or `u/<username>` (`u/unknown` if missing)
- `memberCountText(count): string`: `1 member`, `4 members`
- `parseUsernames(text): string[]`
- `typingText(usernames): string`
- `showsSender(message, previous, meId): boolean`
- `seenByText(message): string`
- `groupInfoRows(info, format = formatInfoTime): { label, value, done }[]` in `messageInfo.js`
- `api.chat.createGroup(payload)`, `renameGroup(id, name)`, `invite(id, usernames)`, `removeMember(id, userId)`, `leaveGroup(id)`

- [ ] **Step 1: Write the failing tests**

```js
it('parses usernames however people type them', () => {
  assert.deepEqual(parseUsernames('u/Sara, @omar sara\n/u/lee'), ['sara', 'omar', 'lee']);
  assert.deepEqual(parseUsernames(' , '), []);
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
```

Also add:
  - `showsSender`: false for your own messages; true for the first message, a new sender or a new day; false for a second message from the same sender that day.
  - `applyReceipts` and `mergeMessages`: `seenCount` never goes down when an older update arrives late, and a counts-only change still updates the message.
  - `groupInfoRows`: a Sent row, then one row per person labelled `u/<username>` with `Seen <time>`, `Delivered <time>` or `Not delivered yet` (`done` only when seen), then Edited if edited.

- [ ] **Step 2: Run `npm test`.** Expected: the new tests fail.

- [ ] **Step 3: Implement** the functions above, using `startsNewDay` from `chatDays.js` in `showsSender`.

- [ ] **Step 4: Run `npm test`.** Expected: all pass, including the original 103.

- [ ] **Step 5: Checkpoint.** `npm run lint` passes. Do not commit.

---

### Task 7: List, new group and invites

**Files:** Create `client/src/components/chat/NewGroupDialog.jsx`. Modify `ChatPage.jsx`, `ConversationList.jsx`, `RequestBanner.jsx`, `ConversationView.jsx`.

**Interfaces:**
- Consumes: Task 6 helpers and API calls
- Produces: `<NewGroupDialog onClose onCreated(conversation) />`; a new `onNewGroup` prop on `ConversationList`

- [ ] **Step 1: Build `NewGroupDialog`**, using `MessageInfoDialog` for the overlay, Escape and focus. Fields: "Group name" (maximum 50) and "Invite people", with the hint "Usernames, separated by commas". Keep one `clientId` while the dialog is open so a retry can't create a second group. Disable "Create group" while sending or when either field is empty. Show the server's message for 400 and 404 inside the dialog, and "You are starting too many chats. Try again later." for 429.

- [ ] **Step 2: Update the list.** Add "+ New group" above the rows in the Chats tab. Use `conversationTitle` for names and avatars. Preview prefix: `You: ` for your own message, otherwise `u/<senderUsername>: ` in groups. Invite rows say `u/<owner> invited you · 4 members`.

- [ ] **Step 3: Update `ChatPage`.** Go to the new group after creating it. Remove a row on `chat:conversation-removed`.

- [ ] **Step 4: Update invites.** `RequestBanner` shows `u/<owner> invited you to <name>`, with "Accept to read and reply. If you ignore it, u/<owner> won't be told." In `ConversationView`, load the conversation first and request messages only when it isn't a pending group invite. Accepting then loads the messages without a page refresh. One-to-one requests still show their message before being accepted.

- [ ] **Step 5: Verify.** Run `npm test`, `npm run lint` and `npm run build`. Expected: all succeed.

- [ ] **Step 6: Checkpoint.** Do not commit.

---

### Task 8: Group conversation and members

**Files:** Create `client/src/components/chat/MembersDialog.jsx`. Modify `ConversationView.jsx`, `MessageBubble.jsx`, `MessageInfoDialog.jsx`.

**Interfaces:**
- Consumes: Task 6 helpers and API calls
- Produces: `<MembersDialog conversation meId onChanged(conversation) onLeave onClose />`; new `senderName` prop on `MessageBubble`; new `group` prop on `MessageInfoDialog`

- [ ] **Step 1: Update the header and composer.** Groups show the name, `memberCountText` and a "Members" button instead of a profile link. The placeholder is `Message <name>`.

- [ ] **Step 2: Update messages.** Pass `senderName` when `showsSender` is true, linked to the profile. Show `seenByText` next to the ticks. For groups, `MessageInfoDialog` uses `groupInfoRows`.

- [ ] **Step 3: Update typing.** Track typing people by `userId`, each with the existing 6-second timeout. Clear a person when their message arrives, and clear everyone on reconnect. Show `typingText`. One-to-one payloads have no `userId`, so use the other person's id and username.

- [ ] **Step 4: Build `MembersDialog`.** Everyone sees members, an "Owner" label and "Leave group". The owner also sees rename, an invite field using `parseUsernames`, "Remove" beside members, and an "Invited" list with "Cancel invite". Confirm Leave with `Leave <name>?` and Remove with `Remove u/<username> from <name>?`. If the leaver is the only member, ask `Leave <name>? You're the last member, so the group and its messages will be deleted.` Show server errors in the dialog.

- [ ] **Step 5: Handle losing access.** On `chat:conversation-removed` for the open chat, go to `/chat` and show "You're no longer in this group". If this tab started the leave or ignore, skip the message. Record that before sending the request, because the event can arrive before the response.

- [ ] **Step 6: Verify.** Run `npm test`, `npm run lint` and `npm run build`. Expected: all succeed.

- [ ] **Step 7: Checkpoint.** Do not commit.

---

### Task 9: Documentation and full check

**Files:** Modify `docs/openapi.yaml`, `docs/schemas.md`.

- [ ] **Step 1: Update `docs/openapi.yaml`.** Add the five group routes with their 400, 401, 403, 404 and 429 responses. Add the new `ChatConversation`, `ChatMessage` and message info fields, make `otherUser` nullable, and describe the new and changed socket events in the Chat tag.

- [ ] **Step 2: Update `docs/schemas.md`** sections 1.7 and 1.8 with the new fields, group `pairKey` and index.

- [ ] **Step 3: Run everything**

In `server/`: `npm test`, `npm run lint`, `npm run format:check`.
In `client/`: `npm test`, `npm run lint`, `npm run format:check`, `npm run build`.
Expected: all succeed. `chat.redis.test.js` needs `TEST_REDIS_URL`; if Redis isn't available, report it as skipped.

- [ ] **Step 4: Try it in the running app** with three users in separate browser sessions:
  1. Alice creates a group with Bob and Cara. Both see the request without refreshing.
  2. Bob accepts, and earlier messages appear without a refresh. Cara ignores, and Alice still sees "Invited".
  3. Alice and Bob exchange text and an image. Names, typing, ticks and message info are right.
  4. Alice removes Bob while he has the group open. He returns to the list and sees the message.
  5. Alice leaves as the last member, and the group disappears.
  6. A one-to-one request, reply and seen tick still work.
  7. The chat page and both dialogs work at phone width.

- [ ] **Step 5: Hand over.** Report the results and list the changed files. Leave everything uncommitted for the user.
