import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dayLabel, startsNewDay } from '../src/utils/chatDays.js';

const now = new Date(2026, 11, 21, 0, 30);
const at = (...parts) => ({ createdAt: new Date(...parts).toISOString() });

describe('chat day lines', () => {
  it('names today and yesterday by calendar day, not by 24 hours', () => {
    assert.equal(dayLabel(new Date(2026, 11, 21, 0, 5), now), 'Today');
    assert.equal(dayLabel(new Date(2026, 11, 20, 23, 59), now), 'Yesterday');
    assert.equal(dayLabel(new Date(2026, 11, 20, 0, 1), now), 'Yesterday');
  });

  it('shows the date for older days, with the year only when it differs', () => {
    assert.equal(dayLabel(new Date(2026, 11, 19), now, 'en-GB'), 'Saturday 19 December');
    assert.match(dayLabel(new Date(2025, 11, 19), now, 'en-GB'), /19 December 2025/);
  });

  it('starts a new day on the first message and when the date changes', () => {
    assert.equal(startsNewDay(at(2026, 11, 21, 9), undefined), true);
    assert.equal(startsNewDay(at(2026, 11, 21, 9), at(2026, 11, 21, 8)), false);
    assert.equal(startsNewDay(at(2026, 11, 21, 0, 1), at(2026, 11, 20, 23, 59)), true);
  });
});
