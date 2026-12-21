import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  chatMessageRateLimiter,
  chatStartRateLimiter,
  createTokenBucketLimiter,
} from '../src/schemas/middleware/rateLimit.js';

function makeClock() {
  const clock = { t: 0 };
  clock.now = () => clock.t;
  return clock;
}

function call(limiter, { userId = 'u1', ip = '1.1.1.1' } = {}) {
  const req = { user: userId ? { _id: userId } : undefined, ip };
  const res = {
    headers: {},
    set(key, value) {
      this.headers[key] = value;
    },
  };
  let nextArg = 'not-called';
  limiter(req, res, (arg) => {
    nextArg = arg;
  });
  return { error: nextArg, headers: res.headers };
}

describe('createTokenBucketLimiter', () => {
  it('allows a burst up to capacity', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 3, refillPerSecond: 1, now: clock.now });
    for (let i = 0; i < 3; i += 1) {
      assert.equal(call(limiter).error, undefined);
    }
  });

  it('rejects when empty with 429 and Retry-After', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 3, refillPerSecond: 1, now: clock.now });
    for (let i = 0; i < 3; i += 1) call(limiter);
    const result = call(limiter);
    assert.equal(result.error.statusCode, 429);
    assert.equal(result.error.code, 'RATE_LIMITED');
    assert.equal(result.headers['Retry-After'], '1');
  });

  it('refills over time', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 3, refillPerSecond: 1, now: clock.now });
    for (let i = 0; i < 3; i += 1) call(limiter);
    clock.t += 1000;
    assert.equal(call(limiter).error, undefined);
    assert.equal(call(limiter).error.statusCode, 429);
  });

  it('never exceeds capacity after a long idle period', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 3, refillPerSecond: 1, now: clock.now });
    call(limiter);
    clock.t += 60_000;
    for (let i = 0; i < 3; i += 1) {
      assert.equal(call(limiter).error, undefined);
    }
    assert.equal(call(limiter).error.statusCode, 429);
  });

  it('keeps users separate', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 1, refillPerSecond: 1, now: clock.now });
    call(limiter, { userId: 'u1' });
    assert.equal(call(limiter, { userId: 'u1' }).error.statusCode, 429);
    assert.equal(call(limiter, { userId: 'u2' }).error, undefined);
  });

  it('falls back to the ip address when not logged in', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 1, refillPerSecond: 1, now: clock.now });
    call(limiter, { userId: null, ip: '9.9.9.9' });
    assert.equal(call(limiter, { userId: null, ip: '9.9.9.9' }).error.statusCode, 429);
    assert.equal(call(limiter, { userId: null, ip: '8.8.8.8' }).error, undefined);
  });

  it('computes Retry-After for fractional refill rates', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({
      capacity: 1,
      refillPerSecond: 1 / 360,
      now: clock.now,
    });
    call(limiter);
    const result = call(limiter);
    assert.equal(result.error.statusCode, 429);
    assert.equal(result.headers['Retry-After'], '360');
  });

  it('reset() clears all buckets', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({ capacity: 1, refillPerSecond: 1, now: clock.now });
    call(limiter);
    limiter.reset();
    assert.equal(call(limiter).error, undefined);
  });

  it('uses the custom message', () => {
    const clock = makeClock();
    const limiter = createTokenBucketLimiter({
      capacity: 1,
      refillPerSecond: 1,
      message: 'slow down',
      now: clock.now,
    });
    call(limiter);
    assert.equal(call(limiter).error.message, 'slow down');
  });
});

describe('chat limiters', () => {
  it('message limiter allows a burst of 10, then rejects', () => {
    chatMessageRateLimiter.reset();
    for (let i = 0; i < 10; i += 1) {
      assert.equal(call(chatMessageRateLimiter, { userId: 'burst' }).error, undefined);
    }
    assert.equal(call(chatMessageRateLimiter, { userId: 'burst' }).error.statusCode, 429);
    chatMessageRateLimiter.reset();
  });

  it('start limiter allows a burst of 5, then asks to wait 360 seconds', () => {
    chatStartRateLimiter.reset();
    for (let i = 0; i < 5; i += 1) {
      assert.equal(call(chatStartRateLimiter, { userId: 'start' }).error, undefined);
    }
    const result = call(chatStartRateLimiter, { userId: 'start' });
    assert.equal(result.error.statusCode, 429);
    assert.equal(result.headers['Retry-After'], '360');
    chatStartRateLimiter.reset();
  });
});
