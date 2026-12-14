// ponytail: in-memory per-process rate limiter; move counters to Redis/PostgreSQL if scaled to multiple backend instances.
export function createRateLimiter({
  windowMs = 60_000,
  max = 120,
  message = "Terlalu banyak permintaan. Coba lagi sebentar.",
  keyFn = (req) => req.ip || req.socket?.remoteAddress || "unknown",
} = {}) {
  if (!Number.isSafeInteger(max) || max < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new Error("Batas permintaan dan durasi harus berupa bilangan bulat positif.");
  }
  const hits = new Map();
  const maxEntries = 10_000;

  function middleware(req, res, next) {
    const now = Date.now();
    const key = keyFn(req);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      if (hits.size >= maxEntries) {
        for (const [k, v] of hits) {
          if (v.resetAt <= now) hits.delete(k);
        }
        if (hits.size >= maxEntries) {
          hits.delete(hits.keys().next().value);
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({ success: false, message });
    }

    return next();
  }

  middleware.reset = () => hits.clear();
  return middleware;
}
