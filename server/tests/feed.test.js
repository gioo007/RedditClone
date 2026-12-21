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

describe('Feed & Global Post Listings (B2)', () => {
  let replSet;
  let server;
  let baseUrl;
  let alice;
  let bob;
  let carol;
  let emptyCommUser;
  let commA;
  let commB;
  let commEmpty;
  let posts;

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

      [alice, bob, carol, emptyCommUser] = await User.create([
        {
          username: 'feed_alice',
          email: 'feed_alice@example.com',
          passwordHash: 'hashed_pw_1',
        },
        {
          username: 'feed_bob',
          email: 'feed_bob@example.com',
          passwordHash: 'hashed_pw_2',
        },
        {
          username: 'feed_carol',
          email: 'feed_carol@example.com',
          passwordHash: 'hashed_pw_3',
        },
        {
          username: 'feed_dave',
          email: 'feed_dave@example.com',
          passwordHash: 'hashed_pw_4',
        },
      ]);

      [commA, commB, commEmpty] = await Community.create([
        { name: 'JavaScript', title: 'JS', creator: alice._id, memberCount: 1 },
        { name: 'RustLang', title: 'Rust', creator: bob._id, memberCount: 1 },
        { name: 'EmptyRoom', title: 'Empty', creator: emptyCommUser._id, memberCount: 1 },
      ]);

      await Membership.create([
        { user: alice._id, community: commA._id, role: 'moderator' },
        { user: bob._id, community: commB._id, role: 'moderator' },
        { user: emptyCommUser._id, community: commEmpty._id, role: 'moderator' },
      ]);

      const now = Date.now();
      posts = await Post.create([
        {
          title: 'JS Old Top',
          type: 'text',
          content: 'JS post 1',
          author: alice._id,
          community: commA._id,
          score: 100,
          createdAt: new Date(now - 40_000),
        },
        {
          title: 'Rust Middle',
          type: 'text',
          content: 'Rust post 1',
          author: bob._id,
          community: commB._id,
          score: 50,
          createdAt: new Date(now - 30_000),
        },
        {
          title: 'JS Newer',
          type: 'text',
          content: 'JS post 2',
          author: alice._id,
          community: commA._id,
          score: 50,
          createdAt: new Date(now - 20_000),
        },
        {
          title: 'Rust Newest',
          type: 'text',
          content: 'Rust post 2',
          author: bob._id,
          community: commB._id,
          score: 10,
          createdAt: new Date(now - 10_000),
        },
        {
          title: 'Deleted Post',
          type: 'text',
          content: 'Should not appear',
          author: alice._id,
          community: commA._id,
          score: 500,
          isDeleted: true,
        },
        {
          title: 'Removed Post',
          type: 'text',
          content: 'Should not appear',
          author: bob._id,
          community: commB._id,
          score: 500,
          isRemoved: true,
        },
      ]);

      // Alice downvotes Rust Newest (-1 -> score becomes 9) and upvotes JS Old Top (+1 -> score becomes 101)
      await castPostVote(String(alice._id), String(posts[0]._id), 1);
      await castPostVote(String(alice._id), String(posts[3]._id), -1);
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

  it('GET /api/posts returns global posts sorted by new and top with tie-safe cursor pagination and userVote', async () => {
    // Full pagination sweep on sort=top with limit=2 (note posts[1] and posts[2] tie at score 50)
    const collectedIds = [];
    let cursor = null;
    let pages = 0;

    do {
      const qs = new URLSearchParams({ sort: 'top', limit: '2' });
      if (cursor) qs.set('cursor', cursor);
      const res = await fetch(`${baseUrl}/api/posts?${qs.toString()}`, {
        headers: authHeaders(alice._id),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      for (const p of body.data) {
        collectedIds.push(p._id);
      }
      if (pages === 0) {
        assert.equal(body.data[0]._id, String(posts[0]._id));
        assert.equal(body.data[0].userVote, 1);
      }
      cursor = body.pagination.nextCursor;
      pages += 1;
    } while (cursor);

    assert.equal(pages, 2);
    assert.equal(collectedIds.length, 4);
    assert.equal(new Set(collectedIds).size, 4);
    assert.equal(collectedIds[0], String(posts[0]._id));
    assert.equal(collectedIds[3], String(posts[3]._id));

    // Guest sort=new has userVote = 0 everywhere
    const guestRes = await fetch(`${baseUrl}/api/posts?sort=new&limit=10`);
    assert.equal(guestRes.status, 200);
    const guestBody = await guestRes.json();
    assert.deepEqual(
      guestBody.data.map((p) => p._id),
      [String(posts[3]._id), String(posts[2]._id), String(posts[1]._id), String(posts[0]._id)]
    );
    assert.ok(guestBody.data.every((p) => p.userVote === 0));
  });

  it('GET /api/feed returns personalized posts for members and falls back to global for guests or 0-community users', async () => {
    // Alice only joined commA (JavaScript) -> sees only JS posts
    const aliceFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`, {
      headers: authHeaders(alice._id),
    });
    assert.equal(aliceFeedRes.status, 200);
    const aliceFeed = await aliceFeedRes.json();
    assert.deepEqual(
      aliceFeed.data.map((p) => p._id),
      [String(posts[2]._id), String(posts[0]._id)]
    );
    assert.equal(aliceFeed.data[1].userVote, 1);

    // Carol has 0 joined communities -> falls back to global feed (all 4 active posts)
    const carolFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`, {
      headers: authHeaders(carol._id),
    });
    assert.equal(carolFeedRes.status, 200);
    const carolFeed = await carolFeedRes.json();
    assert.equal(carolFeed.data.length, 4);

    // Guest -> falls back to global feed
    const guestFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`);
    assert.equal(guestFeedRes.status, 200);
    const guestFeed = await guestFeedRes.json();
    assert.equal(guestFeed.data.length, 4);

    // User whose joined community has 0 posts receives empty list (no leak from unjoined communities)
    const emptyFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`, {
      headers: authHeaders(emptyCommUser._id),
    });
    assert.equal(emptyFeedRes.status, 200);
    const emptyFeed = await emptyFeedRes.json();
    assert.deepEqual(emptyFeed.data, []);
    assert.equal(emptyFeed.pagination.hasMore, false);
  });

  it('GET /api/feed reflects join/leave membership changes immediately and rejects invalid cursors', async () => {
    // Alice joins RustLang -> should now see all 4 posts in her feed
    const joinRes = await fetch(`${baseUrl}/api/communities/RustLang/join`, {
      method: 'POST',
      headers: authHeaders(alice._id),
    });
    assert.equal(joinRes.status, 200);

    const expandedFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`, {
      headers: authHeaders(alice._id),
    });
    assert.equal(expandedFeedRes.status, 200);
    const expandedFeed = await expandedFeedRes.json();
    assert.equal(expandedFeed.data.length, 4);
    assert.equal(expandedFeed.data[0].userVote, -1);

    // Alice leaves RustLang -> back to 2 JS posts
    await fetch(`${baseUrl}/api/communities/RustLang/leave`, {
      method: 'POST',
      headers: authHeaders(alice._id),
    });

    const narrowedFeedRes = await fetch(`${baseUrl}/api/feed?sort=new&limit=10`, {
      headers: authHeaders(alice._id),
    });
    const narrowedFeed = await narrowedFeedRes.json();
    assert.equal(narrowedFeed.data.length, 2);

    // Invalid cursor / sort rejected with 400
    const badCursor = await fetch(`${baseUrl}/api/feed?cursor=not-a-valid-cursor`);
    assert.equal(badCursor.status, 400);

    const badSort = await fetch(`${baseUrl}/api/posts?sort=hot`);
    assert.equal(badSort.status, 400);
  });

  it('GET /api/feed?sort=best blends joined hives with recommended posts and paginates stably per seed', async () => {
    // Alice joined only JavaScript (commA) -> Home best feed includes both JS posts and recommended RustLang posts
    const collected = [];
    let cursor = null;
    do {
      const qs = new URLSearchParams({ sort: 'best', limit: '2', seed: 'seed-alpha' });
      if (cursor) qs.set('cursor', cursor);
      const res = await fetch(`${baseUrl}/api/feed?${qs.toString()}`, {
        headers: authHeaders(alice._id),
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = await res.json();
      collected.push(...body.data);
      cursor = body.pagination.nextCursor;
    } while (cursor);

    assert.equal(collected.length, 4);
    assert.equal(new Set(collected.map((p) => p._id)).size, 4);
    const joinedItems = collected.filter((p) => p.community.name === 'JavaScript');
    const recommendedItems = collected.filter((p) => p.community.name === 'RustLang');
    assert.equal(joinedItems.length, 2);
    assert.equal(recommendedItems.length, 2);
    assert.ok(joinedItems.every((p) => !p.isRecommended));
    assert.ok(recommendedItems.every((p) => p.isRecommended === true));

    // User whose joined hive has 0 posts still gets recommended posts on sort=best
    const emptyBestRes = await fetch(`${baseUrl}/api/feed?sort=best&limit=10&seed=seed-empty`, {
      headers: authHeaders(emptyCommUser._id),
    });
    assert.equal(emptyBestRes.status, 200);
    const emptyBest = await emptyBestRes.json();
    assert.equal(emptyBest.data.length, 4);
    assert.ok(emptyBest.data.every((p) => p.isRecommended === true));

    // Malformed cursor on ranked feed returns 400
    const badRankedCursor = await fetch(`${baseUrl}/api/feed?sort=best&cursor=invalid-token`);
    assert.equal(badRankedCursor.status, 400);
  });

  it('GET /api/posts?sort=popular ranks by popularity rather than date and changes dynamically across seeds', async () => {
    const orders = new Set();
    let sawNonChronologicalOrder = false;
    const chronologicalIds = [
      String(posts[3]._id),
      String(posts[2]._id),
      String(posts[1]._id),
      String(posts[0]._id),
    ];

    for (let i = 0; i < 12; i += 1) {
      const res = await fetch(`${baseUrl}/api/posts?sort=popular&limit=10&seed=pop-seed-${i}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = await res.json();
      const ids = body.data.map((p) => p._id);
      assert.equal(ids.length, 4);
      orders.add(ids.join(','));
      if (ids.join(',') !== chronologicalIds.join(',')) {
        sawNonChronologicalOrder = true;
      }
      // Highest-score post (101) should outrank lowest-score newest post (9)
      assert.ok(ids.indexOf(String(posts[0]._id)) < ids.indexOf(String(posts[3]._id)));
    }

    assert.equal(sawNonChronologicalOrder, true);
    assert.ok(orders.size > 1, 'Expected popular feed order to vary dynamically across seeds');

    // Pagination sweep on sort=popular has no duplicates or skipped posts
    const paged = [];
    let cursor = null;
    do {
      const qs = new URLSearchParams({ sort: 'popular', limit: '2', seed: 'pop-page-seed' });
      if (cursor) qs.set('cursor', cursor);
      const res = await fetch(`${baseUrl}/api/posts?${qs.toString()}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      paged.push(...body.data.map((p) => p._id));
      cursor = body.pagination.nextCursor;
    } while (cursor);

    assert.equal(paged.length, 4);
    assert.equal(new Set(paged).size, 4);

    // Ranked cursor includes anchor timestamp and rejects oversized seeds (H9)
    const firstPage = await (
      await fetch(`${baseUrl}/api/posts?sort=popular&limit=2&seed=anchor-seed`)
    ).json();
    const decoded = JSON.parse(
      Buffer.from(firstPage.pagination.nextCursor, 'base64url').toString('utf8')
    );
    assert.equal(typeof decoded.t, 'number');
    assert.ok(decoded.t > 0);

    const badCursor = Buffer.from(
      JSON.stringify({ m: 'ranked', s: 'x'.repeat(65), o: 0 }),
      'utf8'
    ).toString('base64url');
    const badRes = await fetch(`${baseUrl}/api/posts?sort=popular&cursor=${badCursor}`);
    assert.equal(badRes.status, 400);
  });
});
