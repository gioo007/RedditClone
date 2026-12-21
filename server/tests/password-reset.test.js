import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { PasswordResetCode, PendingSignup, RefreshToken, User } from '../src/models/index.js';
import {
  passwordCodeRequestRateLimiter,
  passwordCodeVerifyRateLimiter,
} from '../src/schemas/middleware/rateLimit.js';
import { resetMailSender, setMailSender } from '../src/services/mail.service.js';

function extractSixDigitCode(text) {
  const match = text.match(/(\d{3})\s+(\d{3})/);
  return match ? `${match[1]}${match[2]}` : null;
}

describe('Forgot Password & Change Password (6-digit email code)', () => {
  let replSet;
  let server;
  let baseUrl;
  const sentEmails = [];

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      await mongoose.connect(replSet.getUri());
      await Promise.all([
        User.createIndexes(),
        RefreshToken.createIndexes(),
        PasswordResetCode.createIndexes(),
        PendingSignup.createIndexes(),
      ]);

      const app = createApp();
      server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    },
    { timeout: 300000 }
  );

  afterEach(() => {
    sentEmails.length = 0;
    resetMailSender();
    passwordCodeRequestRateLimiter.reset();
    passwordCodeVerifyRateLimiter.reset();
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

  it('completes forgot-password flow via 6-digit code, revokes sessions, and blocks reuse', async () => {
    setMailSender(async (mail) => sentEmails.push(mail));

    const initialHash = await argon2.hash('initial-velvet-horizon-99', {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const user = await User.create({
      username: 'reset_bee',
      email: 'reset_bee@example.com',
      passwordHash: initialHash,
    });

    // Sign in to create an active refresh token
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'reset_bee@example.com',
        password: 'initial-velvet-horizon-99',
      }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(await RefreshToken.countDocuments({ userId: user._id }), 1);

    // Anti-enumeration: unknown email still returns 200 without sending mail
    const unknownRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    assert.equal(unknownRes.status, 200);
    assert.equal(sentEmails.length, 0);

    // Step 1: request 6-digit code
    const reqRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reset_bee@example.com' }),
    });
    assert.equal(reqRes.status, 200);
    assert.equal(sentEmails.length, 1);
    const code = extractSixDigitCode(sentEmails[0].text);
    assert.match(code, /^\d{6}$/);

    // Wrong code fails
    const badVerify = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'reset_bee@example.com',
        code: code === '000000' ? '111111' : '000000',
      }),
    });
    assert.equal(badVerify.status, 400);

    // Step 2: verify 6-digit code -> get resetToken
    const verifyRes = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reset_bee@example.com', code }),
    });
    assert.equal(verifyRes.status, 200);
    const { data: verifyData } = await verifyRes.json();
    assert.ok(verifyData.resetToken);

    // Password reset token must NOT work as an access token (C1)
    const tokenConfusionRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${verifyData.resetToken}` },
    });
    assert.equal(tokenConfusionRes.status, 401);

    // Same 6-digit code cannot be verified a second time (H1)
    const secondVerifyRes = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reset_bee@example.com', code }),
    });
    assert.equal(secondVerifyRes.status, 400);

    // Weak password is rejected WITHOUT burning the verified code
    const weakRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetToken: verifyData.resetToken, password: 'short' }),
    });
    assert.equal(weakRes.status, 400);

    // Step 3: set valid new password
    const resetRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken: verifyData.resetToken,
        password: 'amber-compass-meadow-74',
      }),
    });
    assert.equal(resetRes.status, 200);

    // Old refresh tokens revoked
    assert.equal(await RefreshToken.countDocuments({ userId: user._id }), 0);

    // Reusing resetToken is rejected
    const reuseRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken: verifyData.resetToken,
        password: 'another-meadow-compass-88',
      }),
    });
    assert.equal(reuseRes.status, 400);

    // New password logs in cleanly
    const relogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'reset_bee',
        password: 'amber-compass-meadow-74',
      }),
    });
    assert.equal(relogin.status, 200);
  });

  it('locks out a 6-digit code after 3 failed verification attempts', async () => {
    setMailSender(async (mail) => sentEmails.push(mail));
    const hash = await argon2.hash('copper-lantern-valley-12', {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    await User.create({
      username: 'lockout_bee',
      email: 'lockout_bee@example.com',
      passwordHash: hash,
    });

    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout_bee@example.com' }),
    });
    const realCode = extractSixDigitCode(sentEmails[0].text);
    const wrongCode = realCode === '999999' ? '888888' : '999999';

    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lockout_bee@example.com', code: wrongCode }),
      });
      assert.equal(res.status, 400);
    }

    // Even the real code is now burned
    const burned = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout_bee@example.com', code: realCode }),
    });
    assert.equal(burned.status, 400);
  });

  it('completes authenticated change-password flow via 6-digit code and rotates session', async () => {
    setMailSender(async (mail) => sentEmails.push(mail));
    const hash = await argon2.hash('cobalt-harbor-orchard-41', {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const user = await User.create({
      username: 'change_bee',
      email: 'change_bee@example.com',
      passwordHash: hash,
    });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'change_bee',
        password: 'cobalt-harbor-orchard-41',
      }),
    });
    const { data: loginData } = await loginRes.json();
    const authHeader = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };

    // Step 1: request change-password code
    const reqRes = await fetch(`${baseUrl}/api/auth/change-password/request`, {
      method: 'POST',
      headers: authHeader,
    });
    assert.equal(reqRes.status, 200);
    const { data: reqData } = await reqRes.json();
    assert.equal(reqData.sent, true);
    assert.match(reqData.maskedEmail, /^ch\*\*\*@example\.com$/);
    const code = extractSixDigitCode(sentEmails[0].text);
    assert.match(code, /^\d{6}$/);

    // Step 2: verify 6-digit code
    const verifyRes = await fetch(`${baseUrl}/api/auth/change-password/verify`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({ code }),
    });
    assert.equal(verifyRes.status, 200);
    const { data: verifyData } = await verifyRes.json();
    assert.ok(verifyData.resetToken);

    // Step 3: confirm new password -> returns fresh token & replaces old refresh tokens
    const confirmRes = await fetch(`${baseUrl}/api/auth/change-password/confirm`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        resetToken: verifyData.resetToken,
        password: 'saffron-glacier-summit-63',
      }),
    });
    assert.equal(confirmRes.status, 200);
    const { data: confirmData } = await confirmRes.json();
    assert.ok(confirmData.token);
    assert.equal(await RefreshToken.countDocuments({ userId: user._id }), 1);

    // Login with new password works
    const relogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'change_bee',
        password: 'saffron-glacier-summit-63',
      }),
    });
    assert.equal(relogin.status, 200);
  });

  it('requires a 6-digit email verification code upon sign up before creating the user', async () => {
    setMailSender(async (mail) => sentEmails.push(mail));

    // Step 1: submit signup form -> 202 with verificationRequired, user not yet created
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'new_verified_bee',
        email: 'new_verified_bee@example.com',
        password: 'crimson-cedar-compass-55',
      }),
    });
    assert.equal(regRes.status, 202);
    const { data: regData } = await regRes.json();
    assert.equal(regData.verificationRequired, true);
    assert.equal(await User.exists({ email: 'new_verified_bee@example.com' }), null);
    assert.equal(sentEmails.length, 1);

    const code = extractSixDigitCode(sentEmails[0].text);
    assert.match(code, /^\d{6}$/);

    // Wrong code is rejected
    const badRes = await fetch(`${baseUrl}/api/auth/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new_verified_bee@example.com',
        code: code === '123456' ? '654321' : '123456',
      }),
    });
    assert.equal(badRes.status, 400);
    assert.equal(await User.exists({ email: 'new_verified_bee@example.com' }), null);

    // Step 2: valid 6-digit code creates the user and returns access token
    const verifyRes = await fetch(`${baseUrl}/api/auth/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new_verified_bee@example.com',
        code,
      }),
    });
    assert.equal(verifyRes.status, 201);
    const { data: verifyData } = await verifyRes.json();
    assert.equal(verifyData.user.username, 'new_verified_bee');
    assert.ok(verifyData.token);
    assert.ok(await User.exists({ email: 'new_verified_bee@example.com' }));

    // Reusing the code fails
    const reuseRes = await fetch(`${baseUrl}/api/auth/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new_verified_bee@example.com',
        code,
      }),
    });
    assert.equal(reuseRes.status, 400);
  });
});
