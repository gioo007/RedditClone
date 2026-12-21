<div align="center">

<img src="client/public/hivepost-icon.svg" alt="HivePost Logo" width="84" height="84" />

# HivePost

**Community-powered discussions, real-time messaging, and multimodal AI summaries — built on the MERN stack.**

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=1F170E)](https://react.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-7%20Replica%20Set-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Redis](https://img.shields.io/badge/Redis-7%20Pub%2FSub-DC382D?style=flat-square&logo=redis&logoColor=white)](https://redis.io/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?style=flat-square&logo=socketdotio&logoColor=white)](https://socket.io/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-Swagger%20UI-85EA2D?style=flat-square&logo=swagger&logoColor=1F170E)](docs/openapi.yaml)

[Features](#-features) · [Architecture](#-architecture) · [Tech Stack](#-tech-stack) · [Project Structure](#-project-structure) · [API Reference](#-api-reference) · [Getting Started](#-getting-started) · [Deployment](#-docker--production-deployment) · [Testing](#-testing--quality)

</div>

---

## Overview

**HivePost** is a full-stack, production-deployed Reddit-inspired social platform featuring topic-based communities (**Hives** — `h/<name>`), **Nectar** karma, nested Markdown discussions, a concurrency-safe transactional voting engine, multimodal Gemini AI post summaries, multi-server real-time direct messaging, Google Sign-In, 6-digit email verification, and a mobile-native responsive UI.

---

## ✨ Features

### 🔐 Identity, Authentication & Security
- **Password Auth & Breach Screening**: Argon2id password hashing with NFKC normalization, 12–128 codepoint bounds, context checks, and k-anonymity HIBP breach screening.
- **6-Digit Email Verification**: Nodemailer SMTP verification codes (with dev console fallback) for **Sign Up**, **Forgot Password**, and **Change Password**, featuring 15-minute TTL, HMAC-SHA256 hashed codes, and 3-attempt lockout.
- **Google Sign-In**: Google Identity Services (ID Token flow) with server-side `google-auth-library` verification, automatic linking for verified emails (with empty-field profile backfill), and an inline handle-picker onboarding step for new users.
- **Session Rotation**: 15-minute HS256 JWT access tokens paired with rotating `HttpOnly`, `SameSite=Lax` refresh cookies, token-family replay revocation, and concurrent-refresh race protection.

### 🐝 Hives, Dynamic Feeds & Discussions
- **Communities (`h/<name>`)**: Create and customize hives (title, description, icon, banner, rules), join/leave memberships, and moderate content as community creator/moderator.
- **Dynamic Home & Popular Feeds**:
  - **For You (`sort=best`)**: Blends posts from joined hives with **Recommended** posts from unjoined hives using engagement + recency scoring and seeded dynamic ordering (refreshes every visit with duplicate-free cursor pagination).
  - **Popular (`sort=popular`)**: Ranks public posts by popularity and momentum (score, comments, upvotes, time decay) with dynamic per-visit rotation.
  - **Classic Sorts**: Strict **New** (`createdAt`) and **Top** (`score`) tie-safe cursor pagination.
- **Rich Posts & Nested Comments**: Text (GitHub-Flavored Markdown), Link, and Image posts; edit/soft-delete; up to 10-level nested comment trees; and private **Saved Posts** bookmarks.
- **Concurrency-Safe Voting**: MongoDB ACID transactions + unique `(user, targetType, targetId)` vote index + atomic `$inc` score & author Nectar karma updates + client-side serialized optimistic vote queue (`voteQueue.js`).

### 🤖 Multimodal Generative AI Summaries
- **Gemini Post & Image Summarization (`POST /api/posts/:id/summary`)**: Summarizes text, link, and image posts server-side using Google Gemini (`gemini-3.5-flash-lite` primary with ordered `AI_FALLBACK_MODELS` failover across 404/429/503/timeout).
- **SSRF-Hardened Vision Pipeline**: Fetches attached post images as `inlineData` with private/loopback/metadata IPv4 & IPv6 blocking, MIME sniffing, redirect caps, and automatic text-only retry on HTTP 400.
- **Caching & Rate Limiting**: Summaries are cached on the `Post` document (invalidated on post edit) and protected by per-user rate limiting.

### 💬 Real-Time Direct & Group Messaging, Notifications & Search History
- **Multi-Server Socket.IO + Redis Chat**: Live 1-on-1 DMs and **Group Chats** (create groups, rename, invite/remove members, leave group, group invites inbox, per-member seen receipts) synchronized across API replicas via `@socket.io/redis-adapter`.
- **Rich Chat Experience**: Chat request & group invite inbox (accept/ignore), image attachments (`ChatImage`, chosen, dragged in or pasted with Ctrl+V), quoted **Replies** with jump-to-message highlighting, **Reactions** (`❤️ 😂 😮 😢 🙏 👍 🔥`, 1 emoji per user per message), message editing & deletion, sent/delivered/seen receipts & message info dialog, typing indicators, day separators, and subtle sound alerts.
- **Live Notifications, Global Search & Search History**: Real-time notifications for replies, upvotes, and `@mentions` with per-category preferences; instant navbar search, per-user **Search History** (recent searches dropdown, individual delete, clear all), and full paginated search across hives, users, and posts.

### 📱 Mobile-Native Polish & Global Feedback
- **Mobile-Native Platform Layer**: `viewport-fit=cover`, `interactive-widget=resizes-content`, `100dvh` app shells, dynamic light/dark `<meta name="theme-color">`, `hoverOnlyWhenSupported` touch hover gating, 16px touch input floor (eliminating iOS focus zoom), collapsible mobile search, edge-to-edge mobile chat, and horizontal mobile vote pills.
- **Golden Light & Midnight Hive Dark Themes**: Instant theme switching persisted in `localStorage` with synchronized browser chrome colors.
- **Global Feedback / Bug Reports**: Accessible from the Sidebar and Account menu for both guests and signed-in users (`POST /api/feedback`), stored in MongoDB with rate limiting and optional async email/webhook alerts.

---

## 🏗 Architecture

```mermaid
flowchart LR
  Browser["Browser / Mobile PWA<br/>(React 18 + Vite + Tailwind)"]
  Nginx["Nginx Reverse Proxy<br/>TLS 1.2/1.3 · HTTP/2 · Rate Limit<br/>30s Anon Cache · ip_hash WS"]
  API1["Express + Socket.IO<br/>server-1 (:5000)"]
  API2["Express + Socket.IO<br/>server-2 (:5000)"]
  API3["Express + Socket.IO<br/>server-3 (:5000)"]
  Mongo[("MongoDB 7<br/>Replica Set rs0<br/>(ACID Transactions)")]
  Redis[("Redis 7<br/>Socket.IO Pub/Sub")]
  Gemini["Google Gemini API<br/>(Multimodal Summaries)"]
  GoogleAuth["Google Identity<br/>(OAuth2 ID Tokens)"]
  SMTP["SMTP Mailer<br/>(6-Digit Codes & Alerts)"]

  Browser <-->|HTTPS / WSS| Nginx
  Nginx -->|least_conn /api| API1
  Nginx -->|least_conn /api| API2
  Nginx -->|ip_hash /socket.io| API3
  API1 & API2 & API3 <--> Mongo
  API1 & API2 & API3 <--> Redis
  API1 & API2 & API3 --> Gemini
  API1 & API2 & API3 --> GoogleAuth
  API1 & API2 & API3 --> SMTP
```

> **API-First Contract:** The React client never accesses MongoDB directly. Every operation goes through the documented REST API (`/api`, Swagger UI at `/api/docs`) or authenticated Socket.IO events (`/socket.io`). An optional mock adapter (`VITE_USE_MOCKS=true`) allows standalone frontend testing without a running server.

---

## 🛠 Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, React Router 7, Vite 6, Tailwind CSS 3.4, `react-markdown` (`remark-gfm`, `remark-breaks`), `socket.io-client` |
| **Backend** | Node.js 20+, Express 4, Mongoose 8, Socket.IO 4.8, Zod 4, Helmet 8, Argon2, JSON Web Token, `google-auth-library`, Nodemailer |
| **Data & Realtime** | MongoDB 7 (single-node replica set `rs0` for transactions), Redis 7 (`ioredis` + `@socket.io/redis-adapter`) |
| **AI Provider** | Google Gemini REST API (`gemini-3.5-flash-lite` / `gemini-3.6-flash`, multimodal text + image `inlineData`) |
| **Infrastructure** | Docker, Docker Compose (multi-replica API + Nginx frontend), Cloudflare Origin SSL (`docker-compose.ssl.yml`) |
| **Quality & Docs** | Node built-in test runner (`node --test`), `mongodb-memory-server`, ESLint 9, Prettier 3, OpenAPI 3 / Swagger UI |

---

## 📁 Project Structure

```text
RedditClone/
├── client/                          # React 18 + Vite + Tailwind CSS frontend
│   ├── public/                      # HivePost SVG mark, favicon.ico, Apple touch icons, site.webmanifest
│   ├── src/
│   │   ├── api/                     # httpClient (single-flight 401 refresh), API methods, chatSocket, mockAdapter
│   │   ├── components/
│   │   │   ├── chat/                # ConversationList, ConversationView, MessageBubble, MessageComposer, ChatImage, RequestBanner, NewGroupDialog, MembersDialog
│   │   │   ├── comments/            # CommentSection, CommentItem, CommentForm
│   │   │   └── *.jsx                # AppLayout, Navbar, SearchHistory, Sidebar, PostCard, FeedbackModal, GoogleSignInButton, Modals
│   │   ├── context/                 # AuthContext, ChatContext, HiveContext, PreferencesContext
│   │   ├── hooks/                   # useCursorPagination, useNotificationFeed, useSavedPosts, useApiHealth
│   │   ├── pages/                   # Home, Community, PostDetail, Explore, Search, Submit, Profile, Settings, Chat, Auth, ForgotPassword
│   │   └── utils/                   # voteQueue, chatMessages, chatImage, commentTree, markdown, sounds, typing, formatters
│   ├── tests/                       # 15 client unit test suites (125 tests)
│   ├── Dockerfile                   # Multi-stage Node 20 build -> Nginx 1.27 Alpine
│   ├── nginx.conf                   # HTTP reverse proxy + load balancing + caching + static icon rules
│   └── nginx.ssl.conf               # HTTPS/HTTP2 + Cloudflare real-IP + SSL termination
├── server/                          # Express + Socket.IO backend
│   ├── src/
│   │   ├── config/                  # env.js (parsed origins, AI, SMTP, Google, feedback), db.js
│   │   ├── controllers/             # auth, users, community, feed, post, comment, vote, search, chat, notification, savedPost, feedback, health
│   │   ├── models/                  # 17 Mongoose models (User, Community, Membership, Post, Comment, Vote, Conversation, Message, ChatImage, UploadedImage, Notification, SavedPost, SearchHistory, RefreshToken, PasswordResetCode, PendingSignup, Feedback)
│   │   ├── realtime/                # socket.js (JWT handshake, user rooms, typing relay, Redis adapter)
│   │   ├── routes/                  # Modular Express routers mounted under /api
│   │   ├── schemas/                 # Zod schemas, validators, and middleware (auth, validate, rateLimit, error, attachUserVotes)
│   │   ├── services/                # Business logic (auth, vote, feed, post, comment, ai, chat, mail, notification, feedback, search, savedPost, users)
│   │   └── utils/                   # ApiError, asyncHandler, pagination, password, chatImage
│   ├── tests/                       # 23 integration, socket, concurrency & unit test suites (295 tests)
│   └── Dockerfile
├── docs/
│   ├── openapi.yaml                 # OpenAPI specification (served live at /api/docs)
│   ├── schemas.md                   # Database schema reference
│   └── voting-design.md             # Concurrency-safe voting architecture notes
├── scripts/
│   └── seed.js                      # Sample database seeder
├── docker-compose.yml               # MongoDB rs0, Redis, 3 API replicas (server-1..3), Nginx client
├── docker-compose.ssl.yml           # SSL overlay mounting Cloudflare origin certs & nginx.ssl.conf
└── CONTRIBUTING.md
```

---

## 🗄 Database Models

| Model | Purpose | Key Indexes / Constraints |
| --- | --- | --- |
| `User` | Accounts, profiles, Nectar karma, notification prefs | Unique `username`, unique `email`, sparse unique `googleId`, optional `passwordHash` |
| `Community` | Hives (`h/<name>`), rules, moderators, counts | Unique case-insensitive `name`, member/post counts |
| `Membership` | User-to-hive join state & moderator roles | Unique `(user, community)` |
| `Post` | Text/link/image threads, cached `aiSummary`, soft-delete/removal | `(community, createdAt)`, `(score, _id)`, text search |
| `Comment` | Nested replies up to depth 10, scores, moderation flags | `(post, createdAt)`, `parentComment` |
| `Vote` | Concurrency-safe upvotes/downvotes on posts & comments | Unique `(user, targetType, targetId)` |
| `RefreshToken` | Rotating refresh token families | Hashed token lookup, TTL `expiresAt`, `familyId` |
| `PasswordResetCode` / `PendingSignup` | 6-digit email verification for signup, forgot & change password | HMAC-SHA256 `codeHash`, 3-attempt lockout, 15m TTL |
| `Conversation` / `Message` / `ChatImage` | DMs, group chats, invites/requests, replies, reactions, receipts, binary chat photos | Unique `pairKey`, unique `(sender, clientId)` idempotency |
| `UploadedImage` | Profile and post photos, served from `/api/images/:id` | Indexed by `post`; replaced photos are deleted |
| `Notification` | Replies, upvotes, and `@mentions` | `(recipient, createdAt)`, unread filtering |
| `SavedPost` | User post bookmarks | Unique `(user, post)` |
| `SearchHistory` | Per-user recent search queries | `(user, createdAt)` |
| `Feedback` | Global bug reports & feature requests | `(status, createdAt)` |

---

## 📡 API Reference

Interactive Swagger documentation is served automatically at **`GET /api/docs`** (raw JSON at **`GET /api/openapi.json`**).

<details>
<summary><strong>Click to expand all REST & WebSocket endpoints</strong></summary>

### Auth (`/api/auth`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Request 6-digit email verification code for new account |
| `POST` | `/api/auth/register/verify` | Verify 6-digit code and create account + session |
| `POST` | `/api/auth/login` | Sign in with email/username and password |
| `POST` | `/api/auth/google` | Sign in or auto-link with Google ID Token |
| `POST` | `/api/auth/google/complete` | Complete new Google user onboarding with chosen handle |
| `POST` | `/api/auth/refresh` | Rotate refresh cookie and issue new access JWT |
| `POST` | `/api/auth/logout` | Revoke refresh token family and clear cookie |
| `GET` | `/api/auth/me` | Get authenticated user profile |
| `POST` | `/api/auth/forgot-password` | Request 6-digit forgot-password email code |
| `POST` | `/api/auth/forgot-password/verify` | Verify forgot-password code → short-lived `resetToken` |
| `POST` | `/api/auth/forgot-password/reset` | Complete password reset and revoke active sessions |
| `POST` | `/api/auth/change-password/request` | Request 6-digit email code (authenticated) |
| `POST` | `/api/auth/change-password/verify` | Verify change-password code → `resetToken` |
| `POST` | `/api/auth/change-password/confirm` | Apply new password and rotate session |

### Feeds, Communities, Posts, Comments & Votes
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/feed` | Personalized Home feed (`sort=best\|popular\|new\|top`, optional `seed`, `cursor`, `limit`) |
| `GET` | `/api/posts` | Global / Popular feed (`sort=popular\|best\|new\|top`, optional `seed`, `cursor`, `limit`) |
| `GET` / `PATCH` / `DELETE` | `/api/posts/:id` | Fetch, edit own, or soft-delete own post |
| `POST` | `/api/posts/:id/remove` | Moderator remove post with optional reason |
| `POST` | `/api/posts/:id/summary` | Generate or retrieve cached Gemini AI summary |
| `PUT` / `DELETE` | `/api/posts/:id/save` | Save or unsave a post |
| `PUT` | `/api/posts/:id/vote` | Atomic upvote (`1`), downvote (`-1`), or clear (`0`) |
| `GET` / `POST` | `/api/posts/:id/comments` | List post comments or create comment/reply |
| `PATCH` / `DELETE` | `/api/comments/:id` | Edit or soft-delete own comment |
| `POST` | `/api/comments/:id/remove` | Moderator remove comment |
| `PUT` | `/api/comments/:id/vote` | Atomic vote on a comment |
| `GET` / `POST` | `/api/communities` | List hives or create a new hive |
| `GET` / `PATCH` | `/api/communities/:name` | View hive details or update settings (moderator) |
| `POST` | `/api/communities/:name/join` · `/leave` | Join or leave a hive |
| `GET` / `POST` | `/api/communities/:name/posts` | List hive posts or publish a post |

### Users, Search, Notifications & Feedback
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/users/:username` | Public user profile |
| `PATCH` | `/api/users/me` | Update display name, bio, avatar/banner, notification prefs |
| `GET` | `/api/users/me/saved` · `/me/saved/ids` | List saved posts or IDs |
| `GET` | `/api/users/:username/posts` · `/comments` | Paginated user posts and comments |
| `GET` | `/api/search` | Unified search across communities, users, and posts |
| `GET` / `POST` / `DELETE` | `/api/search-history` · `/:id` | List, save, delete, or clear user search history |
| `GET` | `/api/notifications` | Cursor-paginated notifications feed |
| `POST` | `/api/notifications/:id/read` · `/read-all` | Mark notification(s) as read |
| `POST` | `/api/feedback` | Submit bug report, feature request, or general feedback |
| `GET` | `/api/health` | Service & database health check |

### Real-Time Chat (`/api/chat` + Socket.IO `/socket.io`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/chat/unread` | Unread chat & request counters |
| `GET` / `POST` | `/api/chat/conversations` | List conversations (`folder=chats\|requests`) or start DM request |
| `GET` | `/api/chat/conversations/with/:username` | Find existing conversation with a user |
| `GET` | `/api/chat/conversations/:id` | Get single conversation details |
| `GET` / `POST` | `/api/chat/conversations/:id/messages` | List messages or send text/image/reply message (`clientId` idempotent) |
| `GET` | `/api/chat/conversations/:id/messages/:messageId` | Message delivery/read/edit timestamps (sender only) |
| `GET` | `/api/chat/conversations/:id/messages/:messageId/image` | Fetch binary chat image attachment |
| `PATCH` / `DELETE` | `/api/chat/conversations/:id/messages/:messageId` | Edit or delete own message |
| `PUT` | `/api/chat/conversations/:id/messages/:messageId/reaction` | Set, replace, or remove reaction (`❤️ 😂 😮 😢 🙏 👍 🔥` or `null`) |
| `POST` | `/api/chat/conversations/:id/accept` · `/ignore` · `/read` | Answer chat request / group invite or mark conversation read |
| `POST` / `PATCH` | `/api/chat/groups` · `/groups/:id` | Create a group chat or rename a group (owner) |
| `POST` | `/api/chat/groups/:id/invites` | Invite users to a group (owner) |
| `DELETE` | `/api/chat/groups/:id/members/:userId` | Remove a member or pending invite from a group (owner) |
| `POST` | `/api/chat/groups/:id/leave` | Leave a group chat (transfers ownership or deletes if last member) |

**Socket.IO Events:** `chat:message`, `chat:message-updated`, `chat:message-deleted`, `chat:receipts`, `chat:typing`, `chat:conversation`, `chat:conversation-removed`, `chat:unread`, `notification:new`.

</details>

---

## 🚀 Getting Started

### Prerequisites
- **Node.js 20+** and **npm**
- **MongoDB 7** running as a replica set (`rs0`) — easiest via Docker (`docker compose up -d mongo`)
- *(Optional)* **Redis 7** for multi-server Socket.IO pub/sub

### Local Development Setup

```bash
# 1. Clone the repository
git clone https://github.com/gioo007/RedditClone.git
cd RedditClone

# 2. Start MongoDB (replica set rs0) via Docker
docker compose up -d mongo

# 3. Configure & start the backend (http://localhost:5000/api)
cd server
cp .env.example .env
npm ci
npm run dev

# 4. Configure & start the frontend in a second terminal (http://localhost:5173)
cd ../client
cp .env.example .env
npm ci
npm run dev
```

*(Optional)* Seed sample communities, users, posts, and comments:
```bash
cd server && npm run seed
```

### Environment Variables

| Variable | Scope | Default / Notes |
| --- | --- | --- |
| `NODE_ENV` | Server | `development` (`production` enforces ≥32-byte `JWT_SECRET` & secure cookies) |
| `PORT` | Server | `5000` |
| `MONGODB_URI` | Server | `mongodb://127.0.0.1:27017/reddit_clone` (add `?directConnection=true` when connecting from host to Docker `mongo`) |
| `REDIS_URL` | Server | Optional; enables multi-replica Socket.IO pub/sub (e.g. `redis://redis:6379`) |
| `JWT_SECRET` | Server | Required (≥32 bytes in production) |
| `JWT_ISSUER` / `JWT_AUDIENCE` | Server | `reddit-clone-api` / `reddit-clone-client` |
| `CLIENT_URL` | Server | Comma-separated allowed CORS/origin URLs (e.g. `https://domain1,https://domain2`) |
| `AI_API_KEY` | Server | Google AI Studio Gemini API key |
| `AI_MODEL` | Server | `gemini-3.5-flash-lite` |
| `AI_FALLBACK_MODELS` | Server | Comma-separated ordered fallback models (default: `gemini-3.6-flash`) |
| `GOOGLE_CLIENT_ID` | Server | Optional; Google OAuth 2.0 Web Client ID for Sign in with Google |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Server | Required in production for 6-digit email verification; omit `SMTP_HOST` in dev to log codes to console |
| `FEEDBACK_NOTIFY_EMAIL` / `FEEDBACK_WEBHOOK_URL` | Server | Optional; async email and/or Discord/Slack webhook alerts for new feedback |
| `VITE_API_URL` | Client | `/api` (proxied by Vite in dev and Nginx in Docker) |
| `VITE_USE_MOCKS` | Client | `false` (`true` runs frontend offline against `mockAdapter.js`) |
| `VITE_GOOGLE_CLIENT_ID` | Client | Build-time Vite arg matching `GOOGLE_CLIENT_ID` |

---

## 🐳 Docker & Production Deployment

The repository ships a complete multi-container production stack:
- **MongoDB 7** (`rs0` with healthcheck & persistent `mongo_data` volume)
- **Redis 7** (Socket.IO adapter)
- **3 Express API replicas** (`server-1`, `server-2`, `server-3`)
- **Nginx 1.27** serving the built React SPA and reverse-proxying `/api` + `/socket.io`

### Standard HTTP Stack
```bash
docker compose up -d --build
```

### Production HTTPS Stack (EC2 + Cloudflare Origin SSL)
Place your origin certificate at `/etc/ssl/cloudflare/origin.pem` and `/etc/ssl/cloudflare/origin.key`, configure root `.env` (including `COMPOSE_FILE=docker-compose.yml:docker-compose.ssl.yml` and `CLIENT_PORT=80`), then deploy:

```bash
docker compose up -d --build
```

> **Note:** Because `VITE_GOOGLE_CLIENT_ID` is baked into the frontend bundle at build time, always pass `--build` whenever changing `VITE_*` variables.

---

## 🧪 Testing & Quality

```bash
# Backend lint & full integration/concurrency test suite (MongoDB Memory Replica Set)
cd server
npm run lint
npm test

# Frontend lint, unit tests & production build
cd client
npm run lint
npm test
npm run build
```

### Automated Test Coverage
- **Server (`server/tests/`, 21 suites)**: Auth primitives, Google Sign-In auto-link & onboarding, 6-digit signup/forgot/change password codes, voting API & 200-request concurrency/rollback stress tests, multimodal AI summary & fallback/error mapping, dynamic Home & Popular feeds, posts CRUD & moderation, comments & search, real-time chat HTTP/Socket.IO/images/Redis adapter, notifications, saved posts, feedback & rate limiting.
- **Client (`client/tests/`, 14 suites)**: Serialized optimistic `voteQueue`, chat message merging/deletion/reactions/images/day-separators/typing/sockets, comment tree builder, `httpClient` single-flight 401 refresh, markdown sanitization, notifications, saved posts, sounds, and mock API adapter.

---

## 📚 Additional Documentation

- [OpenAPI 3 Specification](docs/openapi.yaml)
- [Database Schemas Reference](docs/schemas.md)
- [Concurrency-Safe Voting Design](docs/voting-design.md)
- [Contributing Guidelines](CONTRIBUTING.md)
