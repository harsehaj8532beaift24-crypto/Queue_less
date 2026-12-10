/**
 * Sliding-window in-memory rate limiter for Express authentication and OTP endpoints.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 60,
  message = 'Too many requests. Please wait a moment and try again.',
  keyGenerator = (req) => `${req.ip || req.socket?.remoteAddress || 'unknown'}:${req.path}`,
} = {}) {
  const hits = new Map();

  // Periodic cleanup to bound memory usage
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, fresh);
      }
    }
  }, Math.max(windowMs, 60_000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    if (process.env.NODE_ENV === 'test' && req.headers['x-enforce-rate-limit'] !== 'true') {
      return next();
    }

    const now = Date.now();
    const cutoff = now - windowMs;
    const key = keyGenerator(req);
    const prev = (hits.get(key) || []).filter((t) => t > cutoff);

    if (prev.length >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        message,
        retryAfterSeconds,
      });
    }

    prev.push(now);
    hits.set(key, prev);
    next();
  };
}
