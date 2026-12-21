# Group chat: design

Status: approved 2026-12-21

## Intent

Let a few friends talk privately in one conversation, the way Reddit's private group chats work. Someone creates a group, names it and invites people by username. Each person accepts or ignores the invite.

Items marked **(call)** are choices made while writing this design. They have not been discussed yet.

## Goals

- Create a named private group and invite people by username.
- Invites use the existing Requests tab. Nobody joins a group without accepting.
- Groups sit in the same chat list as one-to-one chats and support text, images, editing, deleting, typing, unread counts, sounds and seen receipts.
- One-to-one chat behaves exactly as it does today, with no data migration.

## Non-goals

Group pictures, several admins, invite links, community-wide chats, muting a group, and "sara joined" lines inside the conversation.

## This would be a failure if

- someone could read a group's messages without being a member;
- someone could be put into a group without agreeing;
- a one-to-one chat test had to be weakened to make groups fit.

## Approaches

1. **Extend `Conversation` with a type (chosen).** Reuses sending, images, editing, deleting, unread counts and the paginated list. Cost: code that assumes "the other person" has to handle groups too.
2. **Separate group models and routes.** Little risk to one-to-one chat, but it duplicates the message code and makes a single sorted, paginated list awkward.
3. **A membership record per person per chat.** Suits very large groups, but existing chats would need converting. Too much for 20 people.

## Rules

### Creating and inviting

- A group has a name of 1 to 50 characters after trimming **(call)**.
- Creating a group needs at least one invited username **(call)**. The creator is the owner and only member until someone accepts, and can send messages straight away.
- Members and invites together can't exceed 20.
- Only the owner can invite, cancel an invite, remove a member or rename the group.
- If any username doesn't exist, the whole request fails, names the unknown users and changes nothing **(call)**.
- Usernames are case-insensitive. Duplicates, and people already in or invited, are skipped. Inviting yourself is an error **(call)**.

### Answering an invite

- An invited person sees the group name, the owner and the member count. They can't see messages, images, message previews or the member list.
- Accepting makes them a member with zero unread messages. They can read all earlier messages.
- Ignoring removes the invite from their Requests tab. The owner still sees "Invited", and the person still counts towards the 20.
- Ignoring is final for that group: cancelling and inviting again does not bring the request back **(call)**. This stops an owner from pestering someone.

### Leaving and removing

- Any member can leave. If the owner leaves, the member who joined earliest becomes owner.
- When the last member leaves, the group, its messages, images and outstanding invites are deleted **(call)**.
- Someone who left or was removed loses access immediately. Their old messages stay, with their name. They can be invited again and must accept again **(call)**.

### Receipts

- A message is tracked for the people who were members when it was sent, excluding the sender. People who join later aren't counted.
- Only tracked people who are still members count in the totals, so someone leaving can't keep a message unseen forever **(call)**.
- "Delivered" means delivered to everyone counted. "Seen" means seen by everyone counted. Until then the sender sees "Seen by 2 of 3".
- With nobody to count, the message stays "Sent".
- As today, only the sender can see receipts and message info. For groups, message info lists each person with their delivered and seen times.

## Data

### `Conversation`

| Field | Change |
| --- | --- |
| `type` | New. `'direct'` or `'group'`, default `'direct'` |
| `name` | New. Groups only |
| `owner` | New. Groups only |
| `invites` | New. `[{ user, createdAt }]`, groups only |
| `ignoredBy` | New. User ids who ignored this group's invite; kept if the invite is cancelled |
| `participants` | Exactly 2 for direct; 1 to 20 for groups, kept in joining order |
| `pairKey` | Groups use `group:<creatorId>:<clientId>` |
| `status` | Always `'accepted'` for groups |
| `requestedBy` | The creator, for groups |

- Existing records have no `type`, so database queries must look for `type: 'group'` or "not group", never `type: 'direct'`.
- The current hook that sorts participants and builds `pairKey` must skip groups. Otherwise a group that happens to have two members would take over that pair's one-to-one key.
- The group `pairKey` fits the existing unique index, so the index doesn't change. It also makes creation safe to retry: the same `clientId` returns the same group.
- Add an index on `{ 'invites.user': 1, lastMessageAt: -1, _id: -1 }`.
- `participants` contains accepted members only. Every existing access check queries that field, so invited people are kept out by default.

### `Message`

Add `recipients: [{ user, deliveredAt, readAt }]`, filled for group messages only. One-to-one messages keep using `deliveredAt` and `readAt`.

### Simultaneous changes

Accepting, inviting, removing and leaving are conditional updates that check the current state in the same operation. Two invites at once can't pass 20, a cancelled invite can't be accepted, and an owner leaving always results in exactly one new owner.

## API

All routes are under `/chat` and need sign-in.

| Route | Who | Does |
| --- | --- | --- |
| `POST /groups` `{ name, usernames, clientId }` | Anyone | Creates a group. 201, or 200 for a repeat |
| `PATCH /groups/:id` `{ name }` | Owner | Renames it |
| `POST /groups/:id/invites` `{ usernames }` | Owner | Invites people |
| `DELETE /groups/:id/members/:userId` | Owner | Removes a member or cancels an invite |
| `POST /groups/:id/leave` | Member | Leaves |

- Existing routes for messages, images, message info and read work for groups. Existing accept and ignore routes answer group invites.
- `GET /conversations/:id` also works for an invited person, with the limited view above. Message routes return 404 for them.
- Non-members get 404. Members who aren't the owner get 403 on owner actions. A full group returns 400.
- Creating a group shares the existing limit for starting chats. Adding invites gets its own limit: 10 requests at once, refilling one per minute **(call)**.

### Response changes

- Conversations gain `type`. Groups also have `name`, `owner`, `memberCount`, and for members, `members`. The owner also gets `invited`. `otherUser` is `null` for groups.
- For groups, `status` is `accepted` for members and `pending` with `isRequester: false` for invited people. The current list and Requests tab can keep using these fields.
- Group messages gain `senderUser` (id, username, display name, avatar), so former members' names still show. The sender's own messages also gain `seenCount` and `recipientCount`.

## Live updates

- `chat:message`, `chat:message-updated`, `chat:message-deleted` and `chat:conversation` go to every member.
- Invited people get `chat:conversation` when they're invited or the group is renamed, not for each message.
- `chat:receipts` must be grouped by sender. The current code assumes every unseen message has the same sender, which isn't true in a group. Group entries also carry the two counts.
- `chat:typing` goes to every other member and includes `username`.
- New `chat:conversation-removed` `{ conversationId }` goes to someone who leaves, is removed, ignores an invite or has it cancelled. All their open tabs then drop the group.
- The Requests badge includes unanswered group invites.

## Screens

```
[ Chats ]  [ Requests 1 ]            Weekend Hike · 4 members       [Members]
+ New group                          ----------------------------------------
Weekend Hike            2m           u/sara
  u/sara: Saturday at 8?               Saturday at 8?
u/omar                  1h                                 I'll bring food
  You: thanks                                                Seen by 2 of 3
                                     u/omar is typing…
```

- **Chat list:** a "New group" button opens a dialog with a name and usernames. Group rows show the group name, and the preview starts with the sender's username.
- **Conversation:** the header shows the name and member count. Other people's messages show their username when the sender changes or a new day starts **(call)**.
- **Typing:** "u/omar is typing…", "u/omar and u/sara are typing…", then "Several people are typing…" **(call)**.
- **Invite:** "u/sara invited you to Weekend Hike · 4 members" with Accept and Ignore. The page must load the conversation before requesting messages, because message requests return 404 for invited people.
- **Members dialog:** lists members and marks the owner. Owners also see invited people and can invite, remove, cancel and rename. Everyone has Leave. Leave and Remove ask for confirmation.
- **Removed while viewing:** return to the chat list and show "You're no longer in this group". Someone who chose to leave just returns to the list.

## Documentation

Update `docs/openapi.yaml` and `docs/schemas.md` with the code, as `CONTRIBUTING.md` requires.

## Testing

All existing chat tests must pass unchanged. New tests cover:

- creating, retrying, unknown usernames, and the 20-person limit with simultaneous invites;
- invited people getting 404 for messages, images and message info, and seeing no preview or member list;
- accept, ignore, cancel, and re-inviting someone who ignored;
- owner-only actions, leaving, ownership passing on, and the last member leaving;
- a two-member group not affecting those two people's one-to-one chat;
- group records and older records without a `type` appearing together in the list;
- unread counts, and receipts with several senders, late joiners and people who left;
- live messages, typing and removal reaching the right people only;
- client helpers for typing text, sender names, receipts and group message info.

## Left to the builder

File layout, exact wording of errors and small labels, and visual details, following the existing chat code and styles.
