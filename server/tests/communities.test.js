import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Community, Membership, Post, User, Vote } from '../src/models/index.js';
import { castPostVote } from '../src/services/vote.service.js';

function authHeaders(userId) {
  const token = jwt.sign({ sub: String(userId) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

describe('Communities Endpoints (B1)', () => {
  let replSet;
  let server;
  let baseUrl;
  let alice;
  let bob;
  let carol;

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: {
          count: 1,
          storageEngine: 'wiredTiger',
        },
      });

      await mongoose.connect(replSet.getUri());
      await Promise.all([
        User.createIndexes(),
        Community.createIndexes(),
        Membership.createIndexes(),
        Post.createIndexes(),
        Vote.createIndexes(),
      ]);

      const app = createApp();
      server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;

      [alice, bob, carol] = await User.create([
        {
          username: 'comm_alice',
          email: 'comm_alice@example.com',
          passwordHash: 'hashed_pw_1',
          displayName: 'Alice',
        },
        {
          username: 'comm_bob',
          email: 'comm_bob@example.com',
          passwordHash: 'hashed_pw_2',
          displayName: 'Bob',
        },
        {
          username: 'comm_carol',
          email: 'comm_carol@example.com',
          passwordHash: 'hashed_pw_3',
          displayName: 'Carol',
        },
      ]);
    },
    { timeout: 300000 }
  );

  after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
    } finally {
      await mongoose.disconnect();
      if (replSet) {
        await replSet.stop();
      }
    }
  });

  describe('Validation & Auth Guards', () => {
    it('POST /api/communities enforces auth, valid name, and safe URLs', async () => {
      const unauth = await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'webdev' }),
      });
      assert.equal(unauth.status, 401);

      const badName = await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(alice._id),
        body: JSON.stringify({ name: 'bad-name!' }),
      });
      assert.equal(badName.status, 400);

      const xssUrl = await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(alice._id),
        body: JSON.stringify({
          name: 'safe_check',
          iconUrl: 'javascript:alert(1)',
        }),
      });
      assert.equal(xssUrl.status, 400);
    });

    it('GET /api/communities validates sort and memberOnly flags', async () => {
      const badSort = await fetch(`${baseUrl}/api/communities?sort=invalid`);
      assert.equal(badSort.status, 400);

      const badMemberOnly = await fetch(`${baseUrl}/api/communities?memberOnly=maybe`);
      assert.equal(badMemberOnly.status, 400);
    });
  });

  describe('Community CRUD, Membership & Posts Integration', () => {
    before(async () => {
      await Promise.all([
        Community.deleteMany({}),
        Membership.deleteMany({}),
        Post.deleteMany({}),
        Vote.deleteMany({}),
      ]);
    });

    it('POST /api/communities creates community, moderator membership, and blocks case-insensitive duplicates', async () => {
      const res = await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(alice._id),
        body: JSON.stringify({
          name: 'WebDev',
          title: 'Web Development',
          description: 'Building for the open web',
          iconUrl: 'https://example.com/icon.png',
          rules: [{ title: 'Be civil', description: 'No personal attacks' }],
          memberCount: 9999,
          postCount: 9999,
        }),
      });

      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.data.name, 'WebDev');
      assert.equal(body.data.title, 'Web Development');
      assert.equal(body.data.memberCount, 1);
      assert.equal(body.data.postCount, 0);
      assert.equal(body.data.isMember, true);
      assert.equal(body.data.isModerator, true);
      assert.equal(body.data.creator.username, 'comm_alice');
      assert.equal(body.data.moderators.length, 1);
      assert.equal(body.data.rules.length, 1);

      const membership = await Membership.findOne({
        user: alice._id,
        community: body.data._id,
      });
      assert.ok(membership);
      assert.equal(membership.role, 'moderator');

      // Case-insensitive duplicate rejected with 409
      const dup = await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(bob._id),
        body: JSON.stringify({ name: 'webdev' }),
      });
      assert.equal(dup.status, 409);
      const dupBody = await dup.json();
      assert.equal(dupBody.error.code, 'CONFLICT');
    });

    it('GET /api/communities/:name returns case-insensitive details with accurate viewer flags', async () => {
      const guestRes = await fetch(`${baseUrl}/api/communities/webdev`);
      assert.equal(guestRes.status, 200);
      const guestBody = await guestRes.json();
      assert.equal(guestBody.data.name, 'WebDev');
      assert.equal(guestBody.data.isMember, false);
      assert.equal(guestBody.data.isModerator, false);

      const modRes = await fetch(`${baseUrl}/api/communities/WEBDEV`, {
        headers: authHeaders(alice._id),
      });
      assert.equal(modRes.status, 200);
      const modBody = await modRes.json();
      assert.equal(modBody.data.isMember, true);
      assert.equal(modBody.data.isModerator, true);

      const missing = await fetch(`${baseUrl}/api/communities/unknown_comm`);
      assert.equal(missing.status, 404);
    });

    it('PATCH /api/communities/:name allows moderator updates only and strips immutable fields', async () => {
      const nonMod = await fetch(`${baseUrl}/api/communities/webdev`, {
        method: 'PATCH',
        headers: authHeaders(bob._id),
        body: JSON.stringify({ title: 'Hijacked' }),
      });
      assert.equal(nonMod.status, 403);

      const emptyBody = await fetch(`${baseUrl}/api/communities/webdev`, {
        method: 'PATCH',
        headers: authHeaders(alice._id),
        body: JSON.stringify({}),
      });
      assert.equal(emptyBody.status, 400);

      const okRes = await fetch(`${baseUrl}/api/communities/webdev`, {
        method: 'PATCH',
        headers: authHeaders(alice._id),
        body: JSON.stringify({
          title: 'Modern Web Development',
          description: 'Updated description',
          bannerUrl: 'https://example.com/banner.png',
          rules: [
            { title: 'Rule 1', description: 'Stay on topic' },
            { title: 'Rule 2', description: 'Share reproducible code' },
          ],
          name: 'hacked_name',
          memberCount: 5000,
        }),
      });
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.data.name, 'WebDev');
      assert.equal(okBody.data.title, 'Modern Web Development');
      assert.equal(okBody.data.bannerUrl, 'https://example.com/banner.png');
      assert.equal(okBody.data.rules.length, 2);
      assert.equal(okBody.data.memberCount, 1);
      assert.equal(okBody.data.isModerator, true);
    });

    it('POST /api/communities/:name/join and /leave handle idempotency, concurrency, and creator guard', async () => {
      // Concurrent joins by Bob should only increment memberCount once
      const concurrentJoins = await Promise.all([
        fetch(`${baseUrl}/api/communities/webdev/join`, {
          method: 'POST',
          headers: authHeaders(bob._id),
        }),
        fetch(`${baseUrl}/api/communities/webdev/join`, {
          method: 'POST',
          headers: authHeaders(bob._id),
        }),
        fetch(`${baseUrl}/api/communities/webdev/join`, {
          method: 'POST',
          headers: authHeaders(bob._id),
        }),
      ]);

      for (const r of concurrentJoins) {
        assert.equal(r.status, 200);
        const b = await r.json();
        assert.equal(b.data.communityName, 'WebDev');
        assert.equal(b.data.isMember, true);
      }

      const afterJoin = await Community.findOne({ nameLower: 'webdev' });
      assert.equal(afterJoin.memberCount, 2);

      // Creator cannot leave as sole moderator
      const creatorLeave = await fetch(`${baseUrl}/api/communities/webdev/leave`, {
        method: 'POST',
        headers: authHeaders(alice._id),
      });
      assert.equal(creatorLeave.status, 400);
      const creatorLeaveBody = await creatorLeave.json();
      assert.equal(creatorLeaveBody.error.code, 'VALIDATION_ERROR');

      // Bob leaves cleanly
      const bobLeave = await fetch(`${baseUrl}/api/communities/webdev/leave`, {
        method: 'POST',
        headers: authHeaders(bob._id),
      });
      assert.equal(bobLeave.status, 200);
      const bobLeaveBody = await bobLeave.json();
      assert.deepEqual(bobLeaveBody.data, {
        communityName: 'WebDev',
        isMember: false,
        memberCount: 1,
      });

      // Second leave by Bob is idempotent and does not decrement below 1
      const bobLeaveAgain = await fetch(`${baseUrl}/api/communities/webdev/leave`, {
        method: 'POST',
        headers: authHeaders(bob._id),
      });
      assert.equal(bobLeaveAgain.status, 200);
      const bobLeaveAgainBody = await bobLeaveAgain.json();
      assert.equal(bobLeaveAgainBody.data.memberCount, 1);

      // Missing community returns 404
      const missingJoin = await fetch(`${baseUrl}/api/communities/no_such_comm/join`, {
        method: 'POST',
        headers: authHeaders(bob._id),
      });
      assert.equal(missingJoin.status, 404);
    });

    it('GET /api/communities supports cursor pagination, sorting (members/new), and memberOnly', async () => {
      // Create two more communities with distinct member counts
      await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(bob._id),
        body: JSON.stringify({ name: 'NodeJS', title: 'Node.js' }),
      });
      await fetch(`${baseUrl}/api/communities`, {
        method: 'POST',
        headers: authHeaders(carol._id),
        body: JSON.stringify({ name: 'MongoDB', title: 'MongoDB' }),
      });

      // Join NodeJS with Alice and Carol so NodeJS has 3 members; join MongoDB with Alice so MongoDB has 2
      await fetch(`${baseUrl}/api/communities/nodejs/join`, {
        method: 'POST',
        headers: authHeaders(alice._id),
      });
      await fetch(`${baseUrl}/api/communities/nodejs/join`, {
        method: 'POST',
        headers: authHeaders(carol._id),
      });
      await fetch(`${baseUrl}/api/communities/mongodb/join`, {
        method: 'POST',
        headers: authHeaders(alice._id),
      });

      // Paginate by members (limit=2): expect NodeJS (3), MongoDB (2), then WebDev (1)
      const page1Res = await fetch(`${baseUrl}/api/communities?sort=members&limit=2`, {
        headers: authHeaders(bob._id),
      });
      assert.equal(page1Res.status, 200);
      const page1 = await page1Res.json();
      assert.deepEqual(
        page1.data.map((c) => c.name),
        ['NodeJS', 'MongoDB']
      );
      assert.equal(page1.data[0].isMember, true);
      assert.equal(page1.data[1].isMember, false);
      assert.equal(page1.pagination.hasMore, true);
      assert.ok(page1.pagination.nextCursor);

      const page2Res = await fetch(
        `${baseUrl}/api/communities?sort=members&limit=2&cursor=${encodeURIComponent(page1.pagination.nextCursor)}`,
        { headers: authHeaders(bob._id) }
      );
      assert.equal(page2Res.status, 200);
      const page2 = await page2Res.json();
      assert.deepEqual(
        page2.data.map((c) => c.name),
        ['WebDev']
      );
      assert.equal(page2.pagination.hasMore, false);
      assert.equal(page2.pagination.nextCursor, null);

      // Verify memberOnly=false is treated as false (returns all 3), not truthy string
      const memberOnlyFalse = await fetch(`${baseUrl}/api/communities?memberOnly=false`, {
        headers: authHeaders(bob._id),
      });
      assert.equal(memberOnlyFalse.status, 200);
      const memberOnlyFalseBody = await memberOnlyFalse.json();
      assert.equal(memberOnlyFalseBody.data.length, 3);

      // Verify memberOnly=true filters strictly to Bob's joined communities (only NodeJS)
      const bobMembersOnly = await fetch(`${baseUrl}/api/communities?memberOnly=true`, {
        headers: authHeaders(bob._id),
      });
      assert.equal(bobMembersOnly.status, 200);
      const bobMembersOnlyBody = await bobMembersOnly.json();
      assert.deepEqual(
        bobMembersOnlyBody.data.map((c) => c.name),
        ['NodeJS']
      );
      assert.equal(bobMembersOnlyBody.data[0].isMember, true);

      // Guest with memberOnly=true receives empty array
      const guestMembersOnly = await fetch(`${baseUrl}/api/communities?memberOnly=true`);
      assert.equal(guestMembersOnly.status, 200);
      const guestMembersOnlyBody = await guestMembersOnly.json();
      assert.deepEqual(guestMembersOnlyBody.data, []);
      assert.equal(guestMembersOnlyBody.pagination.hasMore, false);
    });

    it('GET /api/communities/:name/posts paginates, sorts by new/top, excludes removed/deleted, and attaches userVote', async () => {
      const webdev = await Community.findOne({ nameLower: 'webdev' });

      const now = Date.now();
      const [p1, p2, p3] = await Post.create([
        {
          title: 'Older High Score',
          type: 'text',
          content: 'Body 1',
          author: alice._id,
          community: webdev._id,
          score: 50,
          createdAt: new Date(now - 30_000),
        },
        {
          title: 'Middle Low Score',
          type: 'text',
          content: 'Body 2',
          author: bob._id,
          community: webdev._id,
          score: 5,
          createdAt: new Date(now - 20_000),
        },
        {
          title: 'Newest Medium Score',
          type: 'text',
          content: 'Body 3',
          author: carol._id,
          community: webdev._id,
          score: 20,
          createdAt: new Date(now - 10_000),
        },
        {
          title: 'Deleted Post',
          type: 'text',
          content: 'Hidden',
          author: alice._id,
          community: webdev._id,
          score: 999,
          isDeleted: true,
        },
        {
          title: 'Removed Post',
          type: 'text',
          content: 'Hidden',
          author: alice._id,
          community: webdev._id,
          score: 999,
          isRemoved: true,
        },
      ]);

      // Bob upvotes p3 (+1 -> score becomes 21)
      await castPostVote(String(bob._id), String(p3._id), 1);

      // Sort=new, limit=2
      const newPage1Res = await fetch(`${baseUrl}/api/communities/webdev/posts?sort=new&limit=2`, {
        headers: authHeaders(bob._id),
      });
      assert.equal(newPage1Res.status, 200);
      const newPage1 = await newPage1Res.json();
      assert.deepEqual(
        newPage1.data.map((p) => p._id),
        [String(p3._id), String(p2._id)]
      );
      assert.equal(newPage1.data[0].userVote, 1);
      assert.equal(newPage1.data[1].userVote, 0);
      assert.equal(newPage1.pagination.hasMore, true);

      const newPage2Res = await fetch(
        `${baseUrl}/api/communities/webdev/posts?sort=new&limit=2&cursor=${encodeURIComponent(newPage1.pagination.nextCursor)}`
      );
      assert.equal(newPage2Res.status, 200);
      const newPage2 = await newPage2Res.json();
      assert.deepEqual(
        newPage2.data.map((p) => p._id),
        [String(p1._id)]
      );
      assert.equal(newPage2.data[0].userVote, 0);
      assert.equal(newPage2.pagination.hasMore, false);

      // Sort=top
      const topRes = await fetch(`${baseUrl}/api/communities/webdev/posts?sort=top&limit=10`);
      assert.equal(topRes.status, 200);
      const topBody = await topRes.json();
      assert.deepEqual(
        topBody.data.map((p) => p._id),
        [String(p1._id), String(p3._id), String(p2._id)]
      );

      // Missing community
      const missingRes = await fetch(`${baseUrl}/api/communities/missing_comm/posts`);
      assert.equal(missingRes.status, 404);
    });
  });
});
