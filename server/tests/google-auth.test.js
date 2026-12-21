import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { RefreshToken, User } from '../src/models/index.js';
import { resetGoogleTokenVerifier, setGoogleTokenVerifier } from '../src/services/auth.service.js';

describe('Google Sign-In (auto-link verified email & handle onboarding)', () => {
  let replSet;
  let server;
  let baseUrl;

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      await mongoose.connect(replSet.getUri());
      await Promise.all([User.createIndexes(), RefreshToken.createIndexes()]);

      const app = createApp();
      server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    },
    { timeout: 300000 }
  );

  afterEach(async () => {
    resetGoogleTokenVerifier();
    await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({})]);
  });

  after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    } finally {
      await mongoose.disconnect();
      if (replSet) await replSet.stop();
    }
  });

  it('auto-links a verified Google email to an existing user and backfills empty profile fields', async () => {
    const passwordHash = await argon2.hash('existing-honeycomb-password-42', {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const existing = await User.create({
      username: 'existing_bee',
      email: 'existing@example.com',
      passwordHash,
      displayName: 'Keep My Name',
      avatarUrl: '',
    });

    setGoogleTokenVerifier(async (credential) => {
      assert.equal(credential, 'valid-google-token-existing');
      return {
        sub: 'google-sub-1001',
        email: 'Existing@Example.com',
        email_verified: true,
        name: 'Google Name Should Not Overwrite',
        picture: 'https://lh3.googleusercontent.com/a/avatar-1001',
      };
    });

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'valid-google-token-existing' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.needsUsername, undefined);
    assert.ok(body.data.token);
    assert.equal(body.data.user.username, 'existing_bee');
    assert.equal(body.data.user.displayName, 'Keep My Name');
    assert.equal(body.data.user.avatarUrl, 'https://lh3.googleusercontent.com/a/avatar-1001');
    assert.equal(body.data.user.passwordHash, undefined);
    assert.equal(body.data.user.googleId, undefined);
    assert.match(res.headers.get('set-cookie') || '', /reddit_clone_refresh=/);

    const saved = await User.findById(existing._id).select('+googleId');
    assert.equal(saved.googleId, 'google-sub-1001');

    // Subsequent login matches by googleId directly
    const secondRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'valid-google-token-existing' }),
    });
    assert.equal(secondRes.status, 200);
    const secondBody = await secondRes.json();
    assert.equal(secondBody.data.user._id, String(existing._id));
  });

  it('rejects unverified Google email addresses', async () => {
    setGoogleTokenVerifier(async () => ({
      sub: 'google-sub-unverified',
      email: 'unverified@example.com',
      email_verified: false,
      name: 'Unverified User',
    }));

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'unverified-google-token' }),
    });
    assert.equal(res.status, 401);
  });

  it('onboards a new Google user via handle picker, handles duplicate username conflict, and guards password login', async () => {
    await User.create({
      username: 'taken_handle',
      email: 'taken@example.com',
      passwordHash: null,
      googleId: 'google-sub-other',
    });

    setGoogleTokenVerifier(async () => ({
      sub: 'google-sub-2002',
      email: 'taken_handle@example.com',
      email_verified: true,
      name: 'New Hive Member',
      picture: 'https://lh3.googleusercontent.com/a/avatar-2002',
    }));

    const initRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'valid-google-token-new' }),
    });
    assert.equal(initRes.status, 200);
    assert.equal(initRes.headers.get('set-cookie'), null);

    const initBody = await initRes.json();
    assert.equal(initBody.data.needsUsername, true);
    assert.ok(initBody.data.pendingToken);
    assert.equal(initBody.data.email, 'taken_handle@example.com');
    assert.equal(initBody.data.displayName, 'New Hive Member');
    assert.notEqual(initBody.data.suggestedUsername, 'taken_handle');
    assert.match(initBody.data.suggestedUsername, /^[a-z0-9_]{3,30}$/);

    // Duplicate username returns 409 conflict
    const conflictRes = await fetch(`${baseUrl}/api/auth/google/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pendingToken: initBody.data.pendingToken,
        username: 'taken_handle',
      }),
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.error.details?.[0]?.field, 'username');

    // Available username completes signup (201)
    // Pending signup token must NOT work as an access token (C1)
    const pendingAsBearer = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${initBody.data.pendingToken}` },
    });
    assert.equal(pendingAsBearer.status, 401);

    const completeRes = await fetch(`${baseUrl}/api/auth/google/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pendingToken: initBody.data.pendingToken,
        username: 'Fresh_Google_Bee',
      }),
    });
    assert.equal(completeRes.status, 201);
    assert.match(completeRes.headers.get('set-cookie') || '', /reddit_clone_refresh=/);

    const completeBody = await completeRes.json();
    assert.equal(completeBody.data.user.username, 'fresh_google_bee');
    assert.equal(completeBody.data.user.displayName, 'New Hive Member');
    assert.equal(completeBody.data.user.passwordHash, undefined);
    assert.equal(completeBody.data.user.googleId, undefined);

    // Issued access token works on /api/auth/me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${completeBody.data.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.data.username, 'fresh_google_bee');

    // Passwordless user fails cleanly on password login (401, never 500)
    const pwLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'fresh_google_bee',
        password: 'some-random-password-123',
      }),
    });
    assert.equal(pwLoginRes.status, 401);
  });

  it('rejects tampered or wrong-purpose pendingToken on /api/auth/google/complete', async () => {
    const wrongPurposeToken = jwt.sign(
      { sub: 'google-sub-3003', email: 'wrong@example.com', purpose: 'forgot' },
      env.jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: '10m',
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
      }
    );

    const res = await fetch(`${baseUrl}/api/auth/google/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pendingToken: wrongPurposeToken,
        username: 'valid_handle_3003',
      }),
    });
    assert.equal(res.status, 400);
  });

  it('returns 503 when GOOGLE_CLIENT_ID is not configured', async () => {
    const previous = env.googleClientId;
    env.googleClientId = '';
    try {
      const res = await fetch(`${baseUrl}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: 'some-credential-token-value' }),
      });
      assert.equal(res.status, 503);
    } finally {
      env.googleClientId = previous;
    }
  });
});
