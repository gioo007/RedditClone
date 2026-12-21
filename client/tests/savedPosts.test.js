import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeSavedPostIds } from '../src/utils/hiveHelpers.js';

describe('mergeSavedPostIds', () => {
  it('puts new saves first and drops unsaved posts', () => {
    assert.deepEqual(mergeSavedPostIds(['a', 'b'], { c: true, a: false }), ['c', 'b']);
  });

  it('does not duplicate a post saved while the list was loading', () => {
    assert.deepEqual(mergeSavedPostIds(['a', 'b'], { b: true }), ['a', 'b']);
  });

  it('ignores an unsave of a post that was never saved', () => {
    assert.deepEqual(mergeSavedPostIds([], { a: false }), []);
  });
});
