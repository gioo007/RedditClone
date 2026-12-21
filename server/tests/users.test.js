import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/index.js';

describe('Users API', () => {
  let replSet;
  let server;
  let baseUrl;
  let alice;
  let token;

  // Set up a temporary database and test user
  before(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    await mongoose.connect(replSet.getUri());

    const app = createApp();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');

    baseUrl = `http://127.0.0.1:${server.address().port}`;

    alice = await User.create({
      username: 'test_alice',
      email: 'alice@example.com',
      passwordHash: 'hashed_password',
    });

    token = jwt.sign(
      { sub: String(alice._id) },
      env.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: '15m',
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
      }
    );
  }, { timeout: 120000 });

  // Clean up after all tests
  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  // Test 1: View an existing profile
  it('returns an existing user profile', async () => {
    const res = await fetch(`${baseUrl}/api/users/test_alice`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.username, 'test_alice');
    assert.equal(body.data.passwordHash, undefined);
    assert.equal(body.data.email, undefined);
  });

  // Test 2: View a nonexistent profile
  it('returns 404 for a nonexistent user', async () => {
    const res = await fetch(`${baseUrl}/api/users/unknown_user`);

    assert.equal(res.status, 404);
  });

  // Test 3: Invalid username
  it('rejects an invalid username', async () => {
    const res = await fetch(`${baseUrl}/api/users/ab`);

    assert.equal(res.status, 400);
  });

  // Test 4: Update an authenticated user's profile
  it('updates an authenticated user profile', async () => {
    const res = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        displayName: 'Alice Updated',
        bio: 'Hello Reddit!',
      }),
    });

    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.displayName, 'Alice Updated');
    assert.equal(body.data.bio, 'Hello Reddit!');

    // Verify changes were saved in MongoDB
    const updated = await User.findById(alice._id);
    assert.equal(updated.bio, 'Hello Reddit!');
    assert.equal(updated.displayName, 'Alice Updated');
  });

  // Test 5: Unauthorized profile update
  it('rejects profile updates without authentication', async () => {
    const res = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        bio: 'Unauthorized update',
      }),
    });

    assert.equal(res.status, 401);
  });

  // Test 6: Bio exceeds maximum length
  it('rejects a bio longer than 500 characters', async () => {
    const res = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        bio: 'a'.repeat(501),
      }),
    });

    assert.equal(res.status, 400);
  });
    // Test 7: User posts
  it('returns an empty posts list for a new user', async () => {
    const res = await fetch(`${baseUrl}/api/users/test_alice/posts`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.deepEqual(body.data, []);
    assert.equal(body.pagination.hasMore, false);
  });

  // Test 8: User comments
  it('returns an empty comments list for a new user', async () => {
    const res = await fetch(`${baseUrl}/api/users/test_alice/comments`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.deepEqual(body.data, []);
    assert.equal(body.pagination.hasMore, false);
  });

  // Test 9: Nonexistent user's posts
  it('returns 404 for posts of a nonexistent user', async () => {
    const res = await fetch(`${baseUrl}/api/users/unknown_user/posts`);

    assert.equal(res.status, 404);
  });

  // Test 10: Nonexistent user's comments
  it('returns 404 for comments of a nonexistent user', async () => {
    const res = await fetch(`${baseUrl}/api/users/unknown_user/comments`);

    assert.equal(res.status, 404);
  });

  // Test 11: Empty profile update
  it('rejects an empty profile update', async () => {
    const res = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });

    assert.equal(res.status, 400);
  });

  // Test 12: Invalid avatar URL
  it('rejects an invalid avatar URL', async () => {
    const res = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        avatarUrl: 'invalid-url',
      }),
    });

    assert.equal(res.status, 400);
  });
});