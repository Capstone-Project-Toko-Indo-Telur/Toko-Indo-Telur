import assert from "node:assert/strict";
import { once } from "node:events";

process.env.API_RATE_LIMIT_MAX = "3";
process.env.TRUST_PROXY_HOPS = "1";
process.env.FRONTEND_URL = "https://kasir.example.test";
process.env.CHATBOT_ADMIN_API_KEY = "replace_with_a_strong_random_secret";

const { app, apiRateLimiter } = await import("../src/server.js");
const { createRateLimiter } = await import("../src/middleware/rate-limit.middleware.js");

const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}`;

try {
  // 1. Security headers + public health + CORS restriction
  const health = await fetch(`${base}/api/health`, {
    headers: { Origin: "https://evil.example", "X-Forwarded-For": "203.0.113.10" },
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("x-powered-by"), null);
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.match(health.headers.get("content-security-policy") || "", /default-src 'none'/);
  assert.notEqual(health.headers.get("access-control-allow-origin"), "https://evil.example");
  assert.notEqual(health.headers.get("access-control-allow-origin"), "*");

  // 2. Auth checks on locked endpoints + placeholder/short key rejection
  assert.equal((await fetch(`${base}/api/db-check`, { headers: { "X-Forwarded-For": "203.0.113.10" } })).status, 401);
  assert.equal(
    (await fetch(`${base}/api/chatbot/predict-intent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
      body: JSON.stringify({ message: "halo" }),
    })).status,
    503,
  );

  // 3. Rate limit triggers 429 + Retry-After on the 4th request from same forwarded IP, while another IP succeeds
  const limited = await fetch(`${base}/api/health`, { headers: { "X-Forwarded-For": "203.0.113.10" } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  const otherIp = await fetch(`${base}/api/health`, { headers: { "X-Forwarded-For": "203.0.113.11" } });
  assert.equal(otherIp.status, 200);

  // 4. Placeholder & short production CHATBOT_ADMIN_API_KEY rejected (503), real key enforces 401
  apiRateLimiter.reset();
  const placeholderRes = await fetch(`${base}/api/chatbot/settings`, {
    headers: { Authorization: "Bearer replace_with_a_strong_random_secret" },
  });
  assert.equal(placeholderRes.status, 503);

  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    process.env.CHATBOT_ADMIN_API_KEY = "too-short";
    const shortProdKeyRes = await fetch(`${base}/api/chatbot/settings`, {
      headers: { Authorization: "Bearer too-short" },
    });
    assert.equal(shortProdKeyRes.status, 503);
    const { setSessionCookie } = await import("../src/auth.js");
    setSessionCookie({ cookie(_key, _token, options) {
      assert.equal(options.secure, true);
      assert.equal(options.httpOnly, true);
      assert.equal(options.sameSite, "lax");
    } }, "test");
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }

  process.env.CHATBOT_ADMIN_API_KEY = "strong-test-key-for-security-check";
  const unauthPredict = await fetch(`${base}/api/chatbot/predict-intent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "halo" }),
  });
  assert.equal(unauthPredict.status, 401);

  // 5. SQL injection inputs rejected cleanly at boundary
  apiRateLimiter.reset();
  assert.equal((await fetch(`${base}/api/products/%27%20OR%201=1--`)).status, 400);
  assert.equal(
    (await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "' OR 1=1--", password: "x" }),
    })).status,
    400,
  );

  // 6. Session routes reject other browser origins before touching a session.
  apiRateLimiter.reset();
  const logout = (origin) => fetch(base + "/api/auth/logout", { method: "POST", headers: { Origin: origin } });
  assert.equal((await logout("https://other.example.test")).status, 403);
  assert.equal((await logout(process.env.FRONTEND_URL)).status, 200);
  const me = await fetch(base + "/api/auth/me");
  assert.equal(me.status, 401);
  assert.equal(me.headers.get("cache-control"), "no-store");

  // 7. Invalid settings must not silently disable throttling.
  assert.throws(() => createRateLimiter({ max: NaN }));
  assert.throws(() => createRateLimiter({ windowMs: 0 }));
  const mini = createRateLimiter({ windowMs: 1000, max: 1 });
  let status = 200;
  mini({ ip: "1.2.3.4" }, { set() {}, status(code) { status = code; return { json() {} }; } }, () => {});
  assert.equal(status, 200);
  mini({ ip: "1.2.3.4" }, { set() {}, status(code) { status = code; return { json() {} }; } }, () => {});
  assert.equal(status, 429);

  console.log("OK: security headers, CORS, trust proxy, auth gates, key checks, SQLi boundary, and 429 rate limiting.");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
