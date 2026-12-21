import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Feedback, User } from '../src/models/index.js';
import { feedbackRateLimiter } from '../src/schemas/middleware/rateLimit.js';
import {
  resetFeedbackWebhookSender,
  setFeedbackWebhookSender,
} from '../src/services/feedback.service.js';
import { resetMailSender, setMailSender } from '../src/services/mail.service.js';

describe('Feedback & Bug Report API (/api/feedback)', () => {
  let replSet;
  let server;
  let baseUrl;

  before(
    async () => {
      replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      await mongoose.connect(replSet.getUri());
      await Promise.all([User.createIndexes(), Feedback.createIndexes()]);

      const app = createApp();
      server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    },
    { timeout: 300000 }
  );

  afterEach(async () => {
    feedbackRateLimiter.reset();
    resetMailSender();
    resetFeedbackWebhookSender();
    await Promise.all([Feedback.deleteMany({}), User.deleteMany({})]);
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

  it('saves guest feedback to MongoDB with pageUrl, contactEmail, and userAgent', async () => {
    const res = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'HivePost-Test-Agent/1.0',
      },
      body: JSON.stringify({
        category: 'bug',
        subject: 'Search bar overlaps icon on narrow phone',
        message: 'When opening the home page at 375px width, the search bar crowds the navbar.',
        pageUrl: 'https://hivepost.giovanni-ayman.me/',
        contactEmail: 'Guest@Example.com',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.category, 'bug');
    assert.equal(body.data.status, 'open');
    assert.equal(body.data.user, null);
    assert.equal(body.data.contactEmail, 'guest@example.com');

    const saved = await Feedback.findById(body.data._id);
    assert.ok(saved);
    assert.equal(saved.user, null);
    assert.equal(saved.userAgent, 'HivePost-Test-Agent/1.0');
    assert.equal(saved.pageUrl, 'https://hivepost.giovanni-ayman.me/');
  });

  it('links authenticated user on feedback submission', async () => {
    const user = await User.create({
      username: 'feedback_bee',
      email: 'feedback_bee@example.com',
      passwordHash: null,
    });
    const token = jwt.sign({ sub: String(user._id) }, env.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: '15m',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    });

    const res = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        category: 'feature',
        subject: 'Add keyboard shortcut for chat search',
        message: 'It would be great to jump between conversations with Cmd+K or Ctrl+K.',
        pageUrl: 'https://hivepost.giovanni-ayman.me/chat',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.user, String(user._id));
    assert.equal(body.data.category, 'feature');

    const saved = await Feedback.findById(body.data._id);
    assert.equal(String(saved.user), String(user._id));
  });

  it('rejects invalid categories, short subjects/messages, and bad contact emails', async () => {
    const cases = [
      { category: 'spam', subject: 'Valid subject', message: 'Valid detailed description here.' },
      { category: 'bug', subject: 'Hi', message: 'Valid detailed description here.' },
      { category: 'other', subject: 'Valid subject', message: 'Too short' },
      {
        category: 'bug',
        subject: 'Valid subject',
        message: 'Valid detailed description here.',
        contactEmail: 'not-an-email',
      },
    ];

    for (const payload of cases) {
      const res = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
    }
    assert.equal(await Feedback.countDocuments(), 0);
  });

  it('dispatches optional email and webhook alerts without failing submission on alert error', async () => {
    const prevEmail = env.feedbackNotifyEmail;
    const prevWebhook = env.feedbackWebhookUrl;
    env.feedbackNotifyEmail = 'alerts@hivepost.test';
    env.feedbackWebhookUrl = 'https://hooks.hivepost.test/feedback';

    const sentMails = [];
    const sentWebhooks = [];
    setMailSender(async (mail) => {
      sentMails.push(mail);
    });
    setFeedbackWebhookSender(async (url, payload) => {
      sentWebhooks.push({ url, payload });
      throw new Error('Simulated webhook timeout');
    });

    try {
      const res = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'bug',
          subject: 'Toast overlaps footer',
          message: 'On tall screens, toast notifications sit directly over the submit button.',
        }),
      });
      assert.equal(res.status, 201);

      // Give fire-and-forget microtasks a moment to settle
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(sentMails.length, 1);
      assert.equal(sentMails[0].to, 'alerts@hivepost.test');
      assert.match(sentMails[0].subject, /Bug Report/);
      assert.equal(sentWebhooks.length, 1);
      assert.equal(sentWebhooks[0].url, 'https://hooks.hivepost.test/feedback');
      assert.equal(sentWebhooks[0].payload.feedback.category, 'bug');
    } finally {
      env.feedbackNotifyEmail = prevEmail;
      env.feedbackWebhookUrl = prevWebhook;
    }
  });

  it('falls back to smtpUser when feedbackNotifyEmail is unset and SMTP is configured', async () => {
    const prevEmail = env.feedbackNotifyEmail;
    const prevHost = env.smtpHost;
    const prevUser = env.smtpUser;
    env.feedbackNotifyEmail = '';
    env.smtpHost = 'smtp.gmail.com';
    env.smtpUser = 'noreply.hivepost@gmail.com';

    const sentMails = [];
    setMailSender(async (mail) => {
      sentMails.push(mail);
    });

    try {
      const res = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'feature',
          subject: 'Self-emailed feedback',
          message: 'Feedback should arrive at SMTP_USER when FEEDBACK_NOTIFY_EMAIL is blank.',
        }),
      });
      assert.equal(res.status, 201);

      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(sentMails.length, 1);
      assert.equal(sentMails[0].to, 'noreply.hivepost@gmail.com');
      assert.match(sentMails[0].subject, /Feature Request/);
    } finally {
      env.feedbackNotifyEmail = prevEmail;
      env.smtpHost = prevHost;
      env.smtpUser = prevUser;
    }
  });

  it('rate limits after 5 submissions within 15 minutes', async () => {
    const payload = {
      category: 'other',
      subject: 'General suggestion',
      message: 'Loving the new honeycomb color palette and dark mode contrast.',
    };

    for (let i = 0; i < 5; i += 1) {
      const res = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 201);
    }

    const sixth = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(sixth.status, 429);
    assert.ok(sixth.headers.get('retry-after'));
  });
});
