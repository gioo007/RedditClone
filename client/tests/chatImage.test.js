import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkImageFile,
  createImageCache,
  fitWithin,
  previewText,
  shrinkImage,
} from '../src/utils/chatImage.js';

describe('chat images', () => {
  it('fitWithin keeps the shape and never enlarges', () => {
    assert.deepEqual(fitWithin(4000, 2000, 1000), { width: 1000, height: 500 });
    assert.deepEqual(fitWithin(100, 50, 1000), { width: 100, height: 50 });
    assert.deepEqual(fitWithin(5000, 1, 100), { width: 100, height: 1 });
  });

  it('checkImageFile accepts photos and explains what is wrong otherwise', () => {
    assert.equal(checkImageFile({ type: 'image/png', size: 10 }), null);
    assert.match(checkImageFile({ type: 'image/svg+xml', size: 10 }), /JPG, PNG or WebP/);
    assert.match(checkImageFile({ type: 'image/jpeg', size: 30 * 1024 * 1024 }), /too large/);
  });

  it('shrinkImage lowers quality first, then size, until it fits', async () => {
    const tries = [];
    const result = await shrinkImage({
      width: 3200,
      height: 1600,
      targetBytes: 100,
      encode: async (options) => {
        tries.push(options);
        return { size: options.width > 1280 ? 500 : 90 };
      },
    });
    assert.equal(tries.length, 4);
    assert.deepEqual(tries[0], { width: 1600, height: 800, quality: 0.82 });
    assert.equal(result.width, 1280);
    assert.equal(result.height, 640);
  });

  it('shrinkImage fails when nothing fits', async () => {
    await assert.rejects(
      shrinkImage({ width: 10, height: 10, targetBytes: 1, encode: async () => ({ size: 2 }) })
    );
  });

  it('previewText marks photos in the chat list', () => {
    assert.equal(previewText({ body: 'hi' }), 'hi');
    assert.equal(previewText({ body: '', image: true }), '📷 Photo');
    assert.equal(previewText({ body: 'look', image: true }), '📷 look');
  });

  it('the cache loads once, retries after a failure and drops the oldest', async () => {
    const cache = createImageCache(2);
    let calls = 0;
    const load = async () => `image ${(calls += 1)}`;
    assert.equal(await cache.load('a', load), 'image 1');
    assert.equal(await cache.load('a', load), 'image 1');

    await assert.rejects(cache.load('b', async () => Promise.reject(new Error('offline'))));
    assert.equal(await cache.load('b', load), 'image 2');

    cache.put('c', Promise.resolve('image c'));
    assert.equal(await cache.load('a', load), 'image 3');
  });
});
