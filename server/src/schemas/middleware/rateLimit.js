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

export const aiSummaryRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'AI summary rate limit exceeded. Please try again later.',
});
