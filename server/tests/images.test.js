import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Community, Post, UploadedImage, User } from '../src/models/index.js';
import { setAiSummaryGenerator } from '../src/services/ai.service.js';
import { MAX_CHAT_IMAGE_BYTES } from '../src/utils/chatImage.js';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

let replSet;
let server;
let origin;
let alice;
let bob;
let community;

async function makeUser(username) {
  const user = await User.create({
    username,
    email: `${username}@example.com`,
    passwordHash: 'test_hash',
  });
  const token = jwt.sign({ sub: String(user._id) }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
  return { _id: user._id, username, token };
}

async function api(method, path, user, body) {
  const response = await fetch(`${origin}/api${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

const open = (path) => fetch(`${origin}${path}`);
const setAvatar = (user, data = PNG) => api('PUT', '/users/me/avatar', user, { data });
const createImagePost = (user, data = PNG) =>
  api('POST', '/communities/webdev/posts', user, {
    title: 'A photo',
    type: 'image',
    image: { data },
  });

before(
  async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([User.init(), Community.init(), Post.init(), UploadedImage.init()]);
    server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
  },
  { timeout: 300000 }
);

after(async () => {
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
  } finally {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Community.deleteMany({}),
    Post.deleteMany({}),
    UploadedImage.deleteMany({}),
  ]);
  setAiSummaryGenerator(null);
  alice = await makeUser('alice');
  bob = await makeUser('bob');
  community = await Community.create({
    name: 'WebDev',
    title: 'Web Dev',
    creator: bob._id,
    moderators: [bob._id],
  });
});

describe('Profile pictures', () => {
  it('uploads a picture that anyone can open and that shows on the profile', async () => {
    const res = await setAvatar(alice);
    assert.equal(res.status, 200);
    const { avatarUrl } = res.body.data;
    assert.match(avatarUrl, /^\/api\/images\/[a-f0-9]{24}$/);

    const image = await open(avatarUrl);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(image.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
    assert.match(image.headers.get('cache-control'), /public.*immutable/);
    assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'), PNG);

    const profile = await api('GET', '/users/alice');
    assert.equal(profile.body.data.avatarUrl, avatarUrl);
  });

  it('replaces the old picture under a new link', async () => {
    const first = (await setAvatar(alice)).body.data.avatarUrl;
    const second = (await setAvatar(alice, JPEG)).body.data.avatarUrl;
    assert.notEqual(first, second);
    assert.equal((await open(first)).status, 404);
    assert.equal((await open(second)).headers.get('content-type'), 'image/jpeg');
    assert.equal(await UploadedImage.countDocuments(), 1);
  });

  it('keeps one picture when two uploads arrive together', async () => {
    await Promise.all([setAvatar(alice), setAvatar(alice, JPEG)]);
    const user = await User.findById(alice._id);
    assert.equal((await open(user.avatarUrl)).status, 200);
    assert.equal(await UploadedImage.countDocuments(), 1);
  });

  it('removes only your own picture', async () => {
    const mine = (await setAvatar(alice)).body.data.avatarUrl;
    const theirs = (await setAvatar(bob)).body.data.avatarUrl;
    const res = await api('DELETE', '/users/me/avatar', alice);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.avatarUrl, '');
    assert.equal((await open(mine)).status, 404);
    assert.equal((await open(theirs)).status, 200);
  });

  it('removes an avatar that is an external link', async () => {
    await User.updateOne({ _id: alice._id }, { avatarUrl: 'https://example.com/me.png' });
    const res = await api('DELETE', '/users/me/avatar', alice);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.avatarUrl, '');
  });

  it('rejects other file types, large files, missing data and signed-out people', async () => {
    const svg = Buffer.from('<svg onload="alert(1)"/>').toString('base64');
    const large = Buffer.concat([
      Buffer.from(JPEG, 'base64'),
      Buffer.alloc(MAX_CHAT_IMAGE_BYTES),
    ]).toString('base64');
    assert.equal((await setAvatar(alice, svg)).status, 400);
    assert.equal((await setAvatar(alice, large)).status, 400);
    assert.equal((await api('PUT', '/users/me/avatar', alice, {})).status, 400);
    assert.equal((await setAvatar(null)).status, 401);
    assert.equal((await api('DELETE', '/users/me/avatar')).status, 401);
    assert.equal(await UploadedImage.countDocuments(), 0);
  });

  it('keeps the background separate from the profile photo', async () => {
    const avatar = (await setAvatar(alice)).body.data.avatarUrl;
    const first = await api('PUT', '/users/me/banner', alice, { data: PNG });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.avatarUrl, avatar);
    const second = await api('PUT', '/users/me/banner', alice, { data: JPEG });
    const { bannerUrl } = second.body.data;
    assert.equal((await open(first.body.data.bannerUrl)).status, 404);
    assert.equal((await open(bannerUrl)).status, 200);
    assert.equal((await api('GET', '/users/alice')).body.data.bannerUrl, bannerUrl);

    const removed = await api('DELETE', '/users/me/banner', alice);
    assert.equal(removed.body.data.bannerUrl, '');
    assert.equal((await open(bannerUrl)).status, 404);
    assert.equal((await open(avatar)).status, 200);
    assert.equal((await api('PUT', '/users/me/banner', null, { data: PNG })).status, 401);
    assert.equal((await api('PUT', '/users/me/email', alice, { data: PNG })).status, 404);
  });

  it('no longer accepts photo links in a profile update', async () => {
    const res = await api('PATCH', '/users/me', alice, {
      bio: 'hello',
      avatarUrl: 'https://example.com/me.png',
      bannerUrl: 'https://example.com/bg.png',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.avatarUrl, '');
    assert.equal(res.body.data.bannerUrl, '');
  });

  it('answers 404 for an unknown image and 400 for a bad id', async () => {
    assert.equal((await open(`/api/images/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await open('/api/images/nope')).status, 400);
  });
});

describe('Post images', () => {
  it('publishes a photo without putting its data in the feed', async () => {
    const res = await createImagePost(alice);
    assert.equal(res.status, 201);
    const { imageUrl } = res.body.data;
    const image = await open(imageUrl);
    assert.equal(image.status, 200);
    assert.match(image.headers.get('cache-control'), /private/);

    const feed = await api('GET', '/communities/webdev/posts');
    assert.equal(feed.body.data[0].imageUrl, imageUrl);
    assert.ok(!JSON.stringify(feed.body).includes(PNG));
  });

  it('rejects a link, a missing photo and a file that is not a photo', async () => {
    const link = await api('POST', '/communities/webdev/posts', alice, {
      title: 'Old way',
      type: 'image',
      imageUrl: 'https://example.com/a.png',
    });
    assert.equal(link.status, 400);
    assert.ok(link.body.error.details.some((d) => d.field === 'image'));
    const text = Buffer.from('not a photo').toString('base64');
    assert.equal((await createImagePost(alice, text)).status, 400);
    assert.equal(await Post.countDocuments(), 0);
    assert.equal(await UploadedImage.countDocuments(), 0);
  });

  it('replaces the photo on edit and keeps it when only the body changes', async () => {
    const post = (await createImagePost(alice)).body.data;
    const body = await api('PATCH', `/posts/${post._id}`, alice, { content: 'caption' });
    assert.equal(body.body.data.imageUrl, post.imageUrl);

    const edited = await api('PATCH', `/posts/${post._id}`, alice, { image: { data: JPEG } });
    assert.equal(edited.status, 200);
    assert.notEqual(edited.body.data.imageUrl, post.imageUrl);
    assert.equal((await open(post.imageUrl)).status, 404);
    assert.equal((await open(edited.body.data.imageUrl)).status, 200);
    assert.equal(await UploadedImage.countDocuments(), 1);
  });

  it('refuses a photo from someone else or on a text post', async () => {
    const post = (await createImagePost(alice)).body.data;
    const other = await api('PATCH', `/posts/${post._id}`, bob, { image: { data: JPEG } });
    assert.equal(other.status, 403);

    const text = await Post.create({
      title: 'Text',
      type: 'text',
      author: alice._id,
      community: community._id,
    });
    const wrong = await api('PATCH', `/posts/${text._id}`, alice, { image: { data: JPEG } });
    assert.equal(wrong.status, 400);
    assert.equal(await UploadedImage.countDocuments(), 1);
  });

  it('keeps an external image when an old post is edited', async () => {
    const old = await Post.create({
      title: 'Old',
      type: 'image',
      imageUrl: 'https://example.com/a.png',
      author: alice._id,
      community: community._id,
    });
    const res = await api('PATCH', `/posts/${old._id}`, alice, { content: 'caption' });
    assert.equal(res.body.data.imageUrl, 'https://example.com/a.png');
  });

  it('deletes the photo with its post', async () => {
    const post = (await createImagePost(alice)).body.data;
    assert.equal((await api('DELETE', `/posts/${post._id}`, alice)).status, 200);
    assert.equal((await open(post.imageUrl)).status, 404);
    assert.equal(await UploadedImage.countDocuments(), 0);
  });

  it('stops serving the photo of a post removed by a moderator', async () => {
    const post = (await createImagePost(alice)).body.data;
    assert.equal((await api('POST', `/posts/${post._id}/remove`, bob, {})).status, 200);
    assert.equal((await open(post.imageUrl)).status, 404);
  });

  it('gives the stored photo to the AI summary', async () => {
    let input;
    setAiSummaryGenerator(async (received) => {
      input = received;
      return { text: 'A photo.', model: 'test' };
    });
    const post = (await createImagePost(alice)).body.data;
    assert.equal((await api('POST', `/posts/${post._id}/summary`, bob)).status, 200);
    assert.deepEqual(input.imageData, { mimeType: 'image/png', data: PNG });
    assert.equal(input.imageUrl, '');
  });
});
