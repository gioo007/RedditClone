import { ApiError } from '../../utils/ApiError.js';

const MAX_BUCKETS = 10_000;

function evictOldest(buckets) {
  if (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey !== undefined) buckets.delete(oldestKey);
  }
}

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
      if (!entry) evictOldest(buckets);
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
      evictOldest(buckets);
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

export const chatInviteRateLimiter = createTokenBucketLimiter({
  capacity: 10,
  refillPerSecond: 1 / 60,
  message: 'You are inviting people too fast. Please try again later.',
});

export const aiSummaryRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'AI summary rate limit exceeded. Please try again later.',
});

export const passwordCodeRequestRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many verification code requests. Please wait a few minutes.',
});

export const passwordCodeVerifyRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many verification attempts. Please wait a few minutes.',
});

export const feedbackRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many feedback submissions. Please wait a few minutes before sending more.',
});

export const authLoginRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many sign-in attempts. Please wait a few minutes.',
});

export const authRefreshRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many session refresh requests. Please wait a moment.',
});
