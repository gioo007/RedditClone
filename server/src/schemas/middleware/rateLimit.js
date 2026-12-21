import { ApiError } from '../../utils/ApiError.js';

/**
 * Per-user in-memory fixed-window rate limiter middleware.
 * Keys buckets by authenticated `req.user._id` (falling back to `req.ip`).
 */
export function createUserRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 10,
  message = 'Too many requests, please try again later',
} = {}) {
  const buckets = new Map();

  function pruneExpired(now) {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }

  function middleware(req, res, next) {
    const now = Date.now();
    if (buckets.size > 1000) {
      pruneExpired(now);
    }

    const key = req.user?._id ? `user:${req.user._id}` : `ip:${req.ip || 'unknown'}`;
    let entry = buckets.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    if (entry.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      res.set('X-RateLimit-Limit', String(max));
      res.set('X-RateLimit-Remaining', '0');
      return next(ApiError.rateLimited(message));
    }

    entry.count += 1;
    res.set('X-RateLimit-Limit', String(max));
    res.set('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    return next();
  }

  middleware.reset = () => {
    buckets.clear();
  };

  return middleware;
}

/**
 * Per-user in-memory token bucket rate limiter middleware.
 * Each key (user id, falling back to ip) owns a bucket of up to `capacity` tokens that
 * refills continuously at `refillPerSecond`. A request spends one token; an empty bucket
 * answers 429 with `Retry-After` set to the seconds until the next token is available.
 * Refill is computed lazily from elapsed time, so no timers run.
 */
export function createTokenBucketLimiter({
  capacity,
  refillPerSecond,
  message = 'Too many requests, please try again later',
  now = Date.now,
} = {}) {
  const buckets = new Map();

  function refill(bucket, at) {
    const elapsedSeconds = Math.max(0, at - bucket.updatedAt) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSeconds * refillPerSecond);
    bucket.updatedAt = at;
  }

  function pruneFull(at) {
    for (const [key, bucket] of buckets.entries()) {
      refill(bucket, at);
      if (bucket.tokens >= capacity) {
        buckets.delete(key);
      }
    }
  }

  function middleware(req, res, next) {
    const at = now();
    if (buckets.size > 1000) {
      pruneFull(at);
    }

    const key = req.user?._id ? `user:${req.user._id}` : `ip:${req.ip || 'unknown'}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, updatedAt: at };
      buckets.set(key, bucket);
    } else {
      refill(bucket, at);
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return next();
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerSecond));
    res.set('Retry-After', String(retryAfterSeconds));
    return next(ApiError.rateLimited(message));
  }

  middleware.reset = () => {
    buckets.clear();
  };

  return middleware;
}

export const chatMessageRateLimiter = createTokenBucketLimiter({
  capacity: 10,
  refillPerSecond: 1,
  message: 'You are sending messages too fast. Please slow down.',
});

export const chatStartRateLimiter = createTokenBucketLimiter({
  capacity: 5,
  refillPerSecond: 1 / 360,
  message: 'You are starting too many chats. Please try again later.',
});

export const aiSummaryRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'AI summary rate limit exceeded. Please try again later.',
});
