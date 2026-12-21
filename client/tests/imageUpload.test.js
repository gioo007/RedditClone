import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  centerCrop,
  fileFromDrop,
  imageFromClipboard,
  resolveImageUrl,
} from '../src/utils/imageUpload.js';

const clipboard = (files, text = '') => ({ files, getData: () => text });
const photo = { type: 'image/png', name: 'image.png' };

describe('image uploads', () => {
  it('finds the first pasted photo', () => {
    const pdf = { type: 'application/pdf', name: 'a.pdf' };
    assert.equal(imageFromClipboard(clipboard([pdf, photo, { ...photo }])), photo);
    assert.equal(imageFromClipboard(clipboard([photo], 'image.png')), photo);
  });

  it('leaves text pastes alone', () => {
    assert.equal(imageFromClipboard(clipboard([], 'hello')), null);
    assert.equal(imageFromClipboard(clipboard([photo], 'cell A\tcell B')), null);
    assert.equal(imageFromClipboard(null), null);
  });

  it('fileFromDrop prefers a photo and still returns other files so an error can show', () => {
    const pdf = { type: 'application/pdf', name: 'a.pdf' };
    assert.equal(fileFromDrop({ files: [pdf, photo] }), photo);
    assert.equal(fileFromDrop({ files: [pdf] }), pdf);
    assert.equal(fileFromDrop({ files: [] }), null);
  });

  it('centerCrop takes the middle of the photo', () => {
    assert.deepEqual(centerCrop(400, 200), { x: 100, y: 0, width: 200, height: 200 });
    assert.deepEqual(centerCrop(200, 401), { x: 0, y: 100, width: 200, height: 200 });
    assert.deepEqual(centerCrop(800, 600, 4), { x: 0, y: 200, width: 800, height: 200 });
    assert.deepEqual(centerCrop(1000, 100, 4), { x: 300, y: 0, width: 400, height: 100 });
  });

  it('resolveImageUrl points uploaded images at the API and leaves other links alone', () => {
    const path = '/api/images/65f1a2b3c4d5e6f7a8b9c201';
    assert.equal(resolveImageUrl(path, '/api'), path);
    assert.equal(resolveImageUrl(path, 'https://api.site.com/api/'), `https://api.site.com${path}`);
    assert.equal(resolveImageUrl('https://x.com/a.png', '/api'), 'https://x.com/a.png');
    assert.equal(resolveImageUrl(undefined), '');
  });
});
