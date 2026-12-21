# Database & API Data Schemas

This document summarizes the **MongoDB / Mongoose database schemas** (`server/src/models/`) and the **REST API wire schemas** (`docs/openapi.yaml`).

---

## 1. Database Schema Overview (MongoDB / Mongoose)

The database uses **12 normalized collections** exported from `server/src/models/index.js`. All schemas disable `__v` (`versionKey: false`) and store `createdAt`; all except `messages`, `chatimages`, `savedposts` and `refreshtokens` also store `updatedAt`, keeping `_id` consistent across both Mongoose documents and `.lean()` queries.

```text
User (1) ──────< Membership >────── (1) Community
 │  │                                    ▲  │
 │  └────── (creator / moderators) ──────┘  │
 │                                          │
 ├──────< Post >────────────────────────────┘
 │         │  ▲
 │         │  └────── Vote (targetType='Post' | 'Comment')
 │         ▼                ▲
 └──────< Comment >─────────┘
           │
           └──── parentComment (self-reference, depth 0..10)
```

### 1.1 `users` (`server/src/models/User.js`)

Stores account credentials and public profile metadata.

- **Fields:**
  - `username`: `String` (required, unique, `3–30` chars, `[a-zA-Z0-9_]+`)
  - `email`: `String` (required, unique, lowercase)
  - `passwordHash`: `String` (required, `select: false` + stripped in `toJSON` so hashes never leak)
  - `displayName` (max `50`), `bio` (max `500`), `avatarUrl`, `bannerUrl`: `String`
  - `karma`: `{ post: Number, comment: Number }` (defaults to `0`)
  - `notificationPrefs`: `{ replies, upvotes, mentions }` booleans (default `true`; returned only to the user themself)
- **Indexes:** Unique on `username`; unique on `email`.

### 1.2 `communities` (`server/src/models/Community.js`)

Represents `r/<name>` communities and their moderation ownership.

- **Fields:**
  - `name`: `String` (required, unique, `3–21` chars, `[a-zA-Z0-9_]+`)
  - `nameLower`: `String` (unique, auto-derived lowercase `name` to prevent case collisions like `r/WebDev` vs. `r/webdev`)
  - `title` (max `100`, defaults to `name`), `description` (max `500`), `iconUrl`, `bannerUrl`
  - `rules`: Array of embedded `{ title, description }` subdocuments (`_id: false`)
  - `creator`: `ObjectId -> User` (required; community creator is moderator per Requirement 14)
  - `moderators`: `[ObjectId -> User]` (defaults to `[creator]`)
  - `memberCount` (default `1`), `postCount` (default `0`): Denormalized counters
- **Indexes:** Unique `name`, unique `nameLower`, `creator`, `{ memberCount: -1, _id: -1 }`, `{ createdAt: -1, _id: -1 }`.

### 1.3 `memberships` (`server/src/models/Membership.js`)

Many-to-many join collection between users and communities (prevents unbounded arrays on `User` or `Community` documents).

- **Fields:**
  - `user`: `ObjectId -> User` (required)
  - `community`: `ObjectId -> Community` (required)
  - `role`: `'member' | 'moderator'` (default `'member'`)
- **Indexes:** Unique compound `{ user: 1, community: 1 }` (prevents double-joining and powers home feed queries); `{ community: 1, createdAt: -1 }`.

### 1.4 `posts` (`server/src/models/Post.js`)

Stores community posts, denormalized vote/comment counts, and cached AI summaries.

- **Fields:**
  - `title`: `String` (required, `1–300` chars)
  - `type`: `'text' | 'link' | 'image'` (required, default `'text'`)
  - `content` (max `40,000`, Markdown source), `linkUrl` (required if `type === 'link'`), `imageUrl` (required if `type === 'image'`)
  - `author`: `ObjectId -> User` (required)
  - `community`: `ObjectId -> Community` (required)
  - `score`, `upvoteCount`, `downvoteCount`, `commentCount`: Denormalized integers updated via atomic `$inc`
  - `aiSummary`: `{ text, generatedAt, model } | null` (caches generative AI output; invalidated on body edit)
  - **Soft-delete & moderation:** `isDeleted` (author deleted), `isRemoved` (mod removed), `removedBy` (`ObjectId -> User`), `removedReason` (max `300`), `editedAt`
- **Indexes (compound cursor pagination):**
  - `{ community: 1, createdAt: -1, _id: -1 }` and `{ community: 1, score: -1, _id: -1 }`
  - `{ createdAt: -1, _id: -1 }` and `{ score: -1, _id: -1 }`
  - Single-field indexes on `author` and `community`

### 1.5 `comments` (`server/src/models/Comment.js`)

Uses an **adjacency list (`parentComment`) + bounded `depth`** (`MAX_COMMENT_DEPTH = 10`) so all comments for a post load in one flat query and assemble into a nested tree on the client in `O(n)`.

- **Fields:**
  - `post`: `ObjectId -> Post` (required)
  - `community`: `ObjectId -> Community` (required; denormalized for fast moderator authorization checks)
  - `author`: `ObjectId -> User` (required)
  - `parentComment`: `ObjectId -> Comment | null` (`null` = top-level comment)
  - `depth`: `Number` (`0..10`)
  - `content`: `String` (required, `1–10,000` chars, Markdown source)
  - `score`, `upvoteCount`, `downvoteCount`: Denormalized vote counters
  - **Soft-delete & moderation:** `isDeleted`, `isRemoved`, `removedBy`, `removedReason`, `editedAt` (keeps child reply threads intact as `[deleted]` / `[removed]`)
- **Indexes:** `{ post: 1, score: -1, _id: -1 }`, `{ post: 1, createdAt: 1, _id: 1 }`, plus `author`, `community`, `parentComment`.

### 1.6 `votes` (`server/src/models/Vote.js`)

Polymorphic vote records enforcing the concurrency-critical one-vote-per-user rule at the database engine level.

- **Fields:**
  - `user`: `ObjectId -> User` (required)
  - `targetType`: `'Post' | 'Comment'` (required, `refPath`)
  - `targetId`: `ObjectId` (required; references `Post` or `Comment`)
  - `value`: `1 | -1` (required; submitting `0` to the API deletes the `Vote` document and applies `-oldValue` via `$inc`)
- **Indexes:** **Unique compound `{ user: 1, targetType: 1, targetId: 1 }`**; lookup `{ targetType: 1, targetId: 1 }`.

### 1.7 `conversations` (`server/src/models/Conversation.js`)

One-to-one chats between two users, including chat requests, and private groups.

- **Fields:**
  - `type`: `'direct' | 'group'` (records created before groups have no `type` and are direct)
  - `name`, `owner`: `String` (up to 50 characters), `ObjectId -> User` (groups only)
  - `invites`: `[{ user, createdAt }]` (groups only; people who have not accepted)
  - `ignoredBy`: `[ObjectId -> User]` (people who ignored this group's invite; kept if the invite is cancelled)
  - `participants`: `[ObjectId -> User]` (direct: exactly 2, stored sorted; group: 1 to 20 accepted members in joining order)
  - `pairKey`: `"<smallerId>:<largerId>"` (one conversation per pair of users); groups use `"group:<creatorId>:<clientId>"` (a retry creates one group)
  - `requestedBy`: `ObjectId -> User` (who sent the first message)
  - `status`: `'pending' | 'accepted' | 'ignored'` (an ignored request still looks pending to its requester)
  - `lastMessage`: `{ body, image, sender, createdAt }` (list preview; `image` is a `Boolean`; an empty `body` without an image means that message was deleted); `lastMessageAt`: `Date` (sort key)
  - `unreadCounts`: `Map<userId, Number>`
- **Indexes:** **Unique `{ pairKey: 1 }`** (safe under simultaneous "start chat"); `{ participants: 1, lastMessageAt: -1, _id: -1 }`; `{ 'invites.user': 1, lastMessageAt: -1, _id: -1 }`.
- Members and invites of a group together never exceed 20. A group is deleted when its last member leaves.

### 1.8 `messages` (`server/src/models/Message.js`)

- **Fields:**
  - `conversation`: `ObjectId -> Conversation`; `sender`: `ObjectId -> User`
  - `body`: `String` (trimmed, up to 2000 characters, plain text; required unless the message has an image)
  - `image`: `{ width, height } | null` (the bytes are in `chatimages`)
  - `clientId`: `String` (idempotency key created by the client once per message and reused on retries)
  - `editedAt`: `Date | null` (last edit by the sender)
  - `deletedAt`: `Date | null` (deleted for everyone; `body` is erased at the same time)
  - `deliveredAt`, `readAt`: `Date | null` (reached the recipient's app / seen; returned only to the sender; direct chats only)
  - `recipients`: `[{ user, deliveredAt, readAt }]` (groups only; the other members when it was sent)
- **Indexes:** `{ conversation: 1, createdAt: -1, _id: -1 }`; **unique `{ sender: 1, clientId: 1 }`** (a double-click or retry stores one message).

### 1.9 `savedposts` (`server/src/models/SavedPost.js`)

Private bookmarks: one record per saved post per user.

- **Fields:**
  - `user`: `ObjectId -> User` (required); `post`: `ObjectId -> Post` (required)
  - `createdAt`: `Date` (when it was saved; sort key of the Saved page)
- **Indexes:** **Unique `{ user: 1, post: 1 }`** (a double-click or retry saves once); `{ user: 1, createdAt: -1, _id: -1 }`.

### 1.10 `notifications` (`server/src/models/Notification.js`)

One entry in a user's notification tray, also pushed live over Socket.IO.

- **Fields:**
  - `recipient`: `ObjectId -> User` (required); `actor`: `ObjectId -> User | null` (`null` for milestones)
  - `type`: `'reply' | 'mention' | 'milestone'`; `target`: `'post' | 'comment'` (what was replied to, or where the mention is)
  - `post`: `ObjectId -> Post` (required); `comment`: `ObjectId -> Comment | null` (the comment to jump to)
  - `milestone`: `Number | null` (upvotes on a post: `10, 50, 100, 500, 1000`)
  - `read`: `Boolean`
  - `dedupeKey`: `String` (what happened, e.g. `comment:<id>` or `milestone:<postId>:10`)
- **Indexes:** **Unique `{ recipient: 1, dedupeKey: 1 }`** (one event notifies a person once); `{ recipient: 1, createdAt: -1, _id: -1 }`; `{ recipient: 1, read: 1 }`; `post`; `comment`.
- Deleting or removing a post or comment deletes the notifications that point to it.

### 1.11 `refreshtokens` (`server/src/models/RefreshToken.js`)

Login sessions. Only a hash of each refresh token is stored.

- **Fields:**
  - `userId`: `ObjectId -> User` (required); `tokenHash`: `String` (required); `familyId`: `String` (required; groups the tokens of one login)
  - `expiresAt`: `Date` (required); `usedAt`: `Date | null` (set when the token is exchanged for a new one)
- **Indexes:** Unique `tokenHash`; `userId`; `familyId`; TTL on `expiresAt` (MongoDB deletes expired tokens by itself).

### 1.12 `chatimages` (`server/src/models/ChatImage.js`)

The picture of a chat message, kept apart so message lists stay small.

- **Fields:**
  - `message`: `ObjectId -> Message` (required); `mimeType`: `'image/jpeg' | 'image/png' | 'image/webp'`; `data`: `Buffer` (at most 500 KB)
- **Indexes:** **Unique `{ message: 1 }`** (one image per message).
- Saved and deleted in the same transaction as its message.

### 1.13 `uploadedimages` (`server/src/models/UploadedImage.js`)

Profile, background and post photos. `User.avatarUrl`, `User.bannerUrl` and `Post.imageUrl` hold their link, `/api/images/:id`; older records may hold an external URL.

- **Fields:**
  - `owner`: `ObjectId -> User` (required); `post`: `ObjectId -> Post | null` (`null` for a profile photo or background)
  - `mimeType`: `'image/jpeg' | 'image/png' | 'image/webp'`; `data`: `Buffer` (at most 500 KB)
- **Indexes:** `post`.
- A replaced photo is deleted and the new one gets a new link. Deleting a post deletes its photo.

---

## 2. API / Wire Data Schemas (`docs/openapi.yaml`)

The REST API enriches raw MongoDB documents with populated references and viewer-specific state before returning JSON.

### 2.1 Envelopes & Pagination

| Schema             | Shape                                                                          | Purpose                                                                                  |
| ------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Success (single)   | `{ success: true, data: T }`                                                   | Standard response wrapper                                                                |
| Success (list)     | `{ success: true, data: T[], pagination: CursorPagination }`                   | Paginated endpoints (`/feed`, `/posts`, `/communities`, etc.)                            |
| `CursorPagination` | `{ nextCursor: string \| null, hasMore: boolean, limit: number }`              | `nextCursor` is base64url `{ v: sortValue, id: _id }` (`server/src/utils/pagination.js`) |
| `ErrorResponse`    | `{ success: false, error: { code, message, details?: [{ field, message }] } }` | Uniform `4xx`/`5xx` error shape (`server/src/schemas/middleware/error.js`)               |

### 2.2 Resource DTOs vs. DB Models

| OpenAPI Schema               | Key Differences from Raw Mongoose Document                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UserSummary`                | Lightweight `{ _id, username, displayName, avatarUrl }` embedded inside posts, comments, and moderator lists                                      |
| `UserProfile`                | Extends `UserSummary` with `bio`, `bannerUrl`, `karma`, `createdAt` (`email` included only on `/auth/me` & `/users/me`)                           |
| `AuthPayload`                | `{ user: UserProfile, token: string }` returned on register/login                                                                                 |
| `CommunitySummary`           | Public card fields + viewer-computed `isMember: boolean`                                                                                          |
| `CommunityDetail`            | Extends `CommunitySummary` with `rules`, `bannerUrl`, populated `creator` & `moderators`, `postCount`, and viewer-computed `isModerator: boolean` |
| `Post`                       | Populates `author` (`UserSummary`) and `community` (`{ _id, name, title, iconUrl }`), plus viewer-computed `userVote` (`1 \| -1 \| 0`)            |
| `Comment`                    | Populates `author` (`UserSummary`) and adds viewer-computed `userVote` (`1 \| -1 \| 0`)                                                           |
| `VoteRequest` / `VoteResult` | Request `{ value: 1 \| -1 \| 0 }` -> Response `{ targetId, targetType, score, upvoteCount, downvoteCount, userVote }`                             |
| `AiSummaryResult`            | `{ postId, summary, model, generatedAt, cached }` returned by `POST /posts/{id}/summary`                                                          |

### 2.3 HTTP Input Validation (`server/src/schemas/middleware/validate.js`)

Incoming `req.params`, `req.query`, and `req.body` payloads are validated at the route boundary with **Zod** (`validate({ params, query, body })`), while Mongoose enforces storage-level constraints on MongoDB documents:

- **Shared primitives included in Phase 0:** `objectIdSchema`, `idParamSchema`, `cursorPaginationQuerySchema`, `postSortQuerySchema`, and `voteBodySchema`.
- **Automatic protections:** Unknown keys are stripped from `req.body` before controllers run (preventing mass-assignment of internal fields like `score` or `karma`), query strings like `?limit=20` are coerced to typed values, and any `ZodError` is formatted into the standard `400 VALIDATION_ERROR` envelope by `server/src/schemas/middleware/error.js`.
