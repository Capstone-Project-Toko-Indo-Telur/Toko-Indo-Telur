import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const admin = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
});
const schema = "auth_test_" + randomUUID().replaceAll("-", "");
let pool;
let server;
let schemaCreated = false;

try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  process.env.PGOPTIONS = "-c search_path=" + schema;
  ({ pool } = await import("../src/config/database.js"));
  const migrations = new URL("../src/database/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
    await pool.query(await readFile(new URL(file, migrations), "utf8"));
  }
  const { hashPassword } = await import("../src/auth.js");
  await pool.query("INSERT INTO users (username, display_name, password_hash) VALUES ('ibu', 'Ibu Uji', $1)", [await hashPassword("rahasia-lama")]);

  const { app } = await import("../src/server.js");
  app.set("trust proxy", true); // lets the test act as different devices via X-Forwarded-For
  let device = "10.0.0.1";
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;

  async function call(path, { method = "GET", body, cookie } = {}) {
    const headers = { "X-Forwarded-For": device };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return {
      status: response.status,
      body: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
      rawSetCookie: response.headers.get("set-cookie") || "",
      retryAfter: Number(response.headers.get("retry-after")),
    };
  }

  assert.equal((await call("/api/dashboard")).status, 401, "dashboard must require a session");
  assert.equal((await call("/api/dashboard/restore", { method: "POST", body: {} })).status, 401);
  assert.equal((await call("/api/products", { method: "POST", body: { name: "x", price: 1 } })).status, 401);
  assert.equal((await call("/api/products")).status, 200, "AI service keeps read-only catalog access");
  assert.equal((await call("/api/auth/me")).status, 401);
  assert.equal((await call("/api/dashboard", { cookie: "indo_telur_session=forged" })).status, 401);

  assert.equal((await call("/api/auth/login", { method: "POST", body: { username: "ibu", password: "salah" } })).status, 401);
  assert.equal((await call("/api/auth/login", { method: "POST", body: { username: "tidak.ada", password: "x" } })).status, 401);
  const login = await call("/api/auth/login", { method: "POST", body: { username: " IBU ", password: "rahasia-lama" } });
  assert.equal(login.status, 200);
  assert.deepEqual({ ...login.body.data, id: undefined }, { id: undefined, username: "ibu", displayName: "Ibu Uji", phone: null, email: null, emailVerified: false });
  assert.match(login.cookie, /^indo_telur_session=/);
  assert.match(login.rawSetCookie, /HttpOnly/i);
  assert.match(login.rawSetCookie, /SameSite=Lax/i);
  assert.match(login.rawSetCookie, /Path=\/api/i);
  const { rows: [stored] } = await pool.query("SELECT token_hash FROM user_sessions");
  assert.notEqual(stored.token_hash, login.cookie.split("=")[1], "only the token hash is stored");

  const session = login.cookie;
  assert.equal((await call("/api/dashboard", { cookie: session })).status, 200);
  assert.equal((await call("/api/auth/me", { cookie: session })).body.data.username, "ibu");

  await pool.query("INSERT INTO users (username, display_name, password_hash) VALUES ('kasir', 'Kasir', 'scrypt$x$y')");
  assert.equal((await call("/api/auth/account", { method: "PUT", cookie: session, body: { username: "kasir", displayName: "Ibu" } })).status, 409);
  assert.equal((await call("/api/auth/account", { method: "PUT", cookie: session, body: { username: "a", displayName: "Ibu" } })).status, 400);
  const renamed = await call("/api/auth/account", { method: "PUT", cookie: session, body: { username: "nasikah", displayName: "Ibu Nasikah" } });
  assert.deepEqual([renamed.status, renamed.body.data.username, renamed.body.data.displayName], [200, "nasikah", "Ibu Nasikah"]);

  const otherDevice = (await call("/api/auth/login", { method: "POST", body: { username: "nasikah", password: "rahasia-lama" } })).cookie;
  assert.equal((await call("/api/auth/password", { method: "PUT", cookie: session, body: { currentPassword: "salah", newPassword: "rahasia-baru" } })).status, 401);
  assert.equal((await call("/api/auth/password", { method: "PUT", cookie: session, body: { currentPassword: "rahasia-lama", newPassword: "pendek" } })).status, 400);
  await pool.query(`INSERT INTO password_reset_codes (user_id, code_hash, expires_at)
    SELECT id, 'test', now() + interval '5 minutes' FROM users WHERE username='nasikah'`);
  await pool.query(`INSERT INTO email_verification_codes (user_id, email, code_hash, expires_at)
    SELECT id, 'test@example.test', 'test', now() + interval '5 minutes' FROM users WHERE username='nasikah'`);
  assert.equal((await call("/api/auth/password", { method: "PUT", cookie: session, body: { currentPassword: "rahasia-lama", newPassword: "rahasia-baru" } })).status, 200);
  for (const table of ["password_reset_codes", "email_verification_codes"]) {
    assert.equal((await pool.query(`SELECT id FROM ${table} WHERE used_at IS NOT NULL`)).rowCount, 1);
  }
  assert.equal((await call("/api/dashboard", { cookie: session })).status, 200, "this device stays signed in");
  assert.equal((await call("/api/dashboard", { cookie: otherDevice })).status, 401, "other devices are signed out");
  assert.equal((await call("/api/auth/me", { cookie: otherDevice })).status, 401, "reconnected device must log in again");
  assert.equal((await call("/api/auth/me", { cookie: session })).status, 200, "device changing password keeps its session");
  const oldPassword = await call("/api/auth/login", { method: "POST", body: { username: "nasikah", password: "rahasia-lama" } });
  assert.equal(oldPassword.status, 401);
  assert.equal(oldPassword.body.data.attemptsLeft, 2, "a wrong password reports the tries left");

  await pool.query("UPDATE user_sessions SET expires_at = NOW() - INTERVAL '1 second'");
  assert.equal((await call("/api/dashboard", { cookie: session })).status, 401, "expired sessions are rejected");

  // The previous old-password check used one slot. Only two more can enter verification.
  const pending = await Promise.all(Array.from({ length: 3 }, () =>
    call("/api/auth/login", { method: "POST", body: { username: "nasikah", password: "salah" } })));
  assert.deepEqual(pending.map(result => result.status).sort(), [401, 401, 429]);
  const third = pending.find(result => result.status === 401 && result.body.data.attemptsLeft === 0);
  assert.equal(third?.body.data.retryAfter, 600, "the third failure starts a full 10-minute lock");
  const locked = await call("/api/auth/login", { method: "POST", body: { username: "nasikah", password: "rahasia-baru" } });
  assert.equal(locked.status, 429, "locked after 3 failures, even with the right password");
  assert.ok(locked.retryAfter > 590 && locked.retryAfter <= 600);
  assert.equal(locked.body.data.retryAfter, locked.retryAfter);
  const otherName = await call("/api/auth/login", { method: "POST", body: { username: "nasikah2", password: "x" } });
  assert.equal(otherName.status, 429, "changing the username on the same device doesn't start the count over");
  const status = await call("/api/auth/login-status");
  assert.equal(status.body.data.attemptsLeft, 0, "a refreshed login page learns about the lockout");
  assert.ok(status.body.data.retryAfter > 590 && status.body.data.retryAfter <= 600);
  device = "10.0.0.2";
  assert.equal((await call("/api/auth/login-status")).body.data.attemptsLeft, 3, "other devices keep their own count");
  assert.equal((await call("/api/auth/login", { method: "POST", body: { username: "nasikah", password: "rahasia-baru" } })).status, 429,
    "the account stays locked from another device");

  await pool.query("INSERT INTO users (username, display_name, password_hash) VALUES ('keluar', 'Keluar', $1)", [await hashPassword("rahasia-keluar")]);
  const leaving = (await call("/api/auth/login", { method: "POST", body: { username: "keluar", password: "rahasia-keluar" } })).cookie;
  assert.equal((await call("/api/auth/logout", { method: "POST", cookie: leaving })).status, 200);
  assert.equal((await call("/api/dashboard", { cookie: leaving })).status, 401, "logout ends the session");

  // Forgot password via email OTP; the sender is stubbed so no message leaves the test.
  process.env.NODE_ENV = "test";
  const { forgotRateLimiter } = await import("../src/routes/auth.routes.js");
  const { setOtpSenderForTest } = await import("../src/services/email.service.js");
  let sentOtp = null;
  setOtpSenderForTest(async (otp) => { sentOtp = otp; });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
  await pool.query("INSERT INTO users (username, display_name, password_hash) VALUES ('lupa', 'Lupa', $1)", [await hashPassword("rahasia-awal")]);
  const lupaSession = (await call("/api/auth/login", { method: "POST", body: { username: "lupa", password: "rahasia-awal" } })).cookie;
  const account = { username: "lupa", displayName: "Lupa" };
  assert.equal((await call("/api/auth/account", { method: "PUT", cookie: lupaSession, body: { ...account, phone: "12345" } })).status, 400);
  const withPhone = await call("/api/auth/account", { method: "PUT", cookie: lupaSession, body: { ...account, phone: "0812-3456-7890" } });
  assert.equal(withPhone.body.data.phone, "6281234567890", "local 08… numbers are stored as 62…");
  assert.equal((await call("/api/auth/account", { method: "PUT", cookie: lupaSession, body: account })).body.data.phone, "6281234567890", "omitting phone keeps it");

  const email = "kasir@example.test";
  const post = (path, body, cookie) => call("/api/auth/" + path, { method: "POST", body, cookie });
  const request = (address, currentPassword = "rahasia-awal", cookie = lupaSession) =>
    post("email/request", {email: address, currentPassword}, cookie);
  const verify = (address, code) => post("email/verify", {email: address, code}, lupaSession);
  const recover = address => post("forgot", {email: address});
  const reset = code => post("reset", {email, code, newPassword: "rahasia-pulih"});
  const ageCodes = () => pool.query("UPDATE password_reset_codes SET created_at=created_at-interval '2 minutes'");
  assert.equal((await request(email, "salah")).status, 403);
  assert.equal((await request("lama@example.test")).status, 200);
  const enrollment = sentOtp.code;
  sentOtp = null;
  const generic = await recover("lama@example.test");
  await settle();
  assert.equal(sentOtp, null);
  assert.equal((await reset(enrollment)).status, 400);
  assert.equal((await verify(email, enrollment)).status, 400);
  assert.equal((await verify("lama@example.test", enrollment)).status, 200);
  await recover("lama@example.test");
  await settle();
  const oldReset = sentOtp.code;
  await pool.query("UPDATE email_verification_codes SET created_at=now()-interval '2 minutes'");
  assert.equal((await request(" KASIR@Example.Test ")).status, 200);
  assert.equal((await call("/api/auth/me", { cookie: lupaSession })).body.data.email, "lama@example.test");
  assert.equal((await verify(email, sentOtp.code)).body.data.email, email);
  assert.equal((await reset(oldReset)).status, 400);
  const second = await post("login", {username:"keluar",password:"rahasia-keluar"});
  assert.equal((await request(email, "rahasia-keluar", second.cookie)).status, 409);
  await pool.query("UPDATE password_reset_codes SET created_at=now()-interval '2 hours'");
  sentOtp = null;
  const unknown = await recover("absent@example.test");
  await settle();
  assert.deepEqual(unknown.body, generic.body);
  assert.equal(sentOtp, null);
  const replies = await Promise.all([recover(email), recover(email), recover(email)]);
  assert.ok(replies.every(r => r.status === 200 && r.body.data.message === generic.body.data.message));
  await settle();
  assert.equal(sentOtp.email, email);
  assert.match(sentOtp.code,/^\d{6}$/);
  const firstCode = sentOtp.code;
  const active = await pool.query("SELECT code_hash FROM password_reset_codes WHERE used_at IS NULL");
  assert.equal(active.rowCount,1);
  assert.match(active.rows[0].code_hash,/^scrypt\$/);
  sentOtp = null;
  await recover(email);
  await settle();
  assert.equal(sentOtp,null);
  await ageCodes();
  await recover(email);
  await settle();
  assert.equal((await reset(firstCode)).status,400);
  assert.equal((await post("reset",{email,code:sentOtp.code,newPassword:"pendek"})).status,400);
  const checkOtp = code => post("reset/verify", {email, code});
  assert.equal((await checkOtp(firstCode)).status,400);
  assert.equal((await pool.query("SELECT attempts FROM password_reset_codes WHERE used_at IS NULL")).rows[0].attempts,2,"wrong verify guesses count toward the 5-try limit");
  assert.equal((await checkOtp(sentOtp.code)).status,200);
  assert.equal((await checkOtp(sentOtp.code)).status,200,"verify checks the code without using it up");
  const concurrent = await Promise.all([reset(sentOtp.code),reset(sentOtp.code)]);
  assert.deepEqual(concurrent.map(r => r.status).sort(),[200,400]);
  assert.equal((await reset(sentOtp.code)).status,400);
  assert.equal((await call("/api/dashboard",{cookie:lupaSession})).status,401);
  assert.equal((await call("/api/auth/me", { cookie: lupaSession })).status, 401, "OTP reset revokes offline sessions on reconnect");
  assert.equal((await post("login",{username:"lupa",password:"rahasia-awal"})).status,401);
  assert.equal((await post("login",{username:"lupa",password:"rahasia-pulih"})).status,200);
  await ageCodes();
  await recover(email);
  await settle();
  const guessed = sentOtp.code;
  const wrongAttempts = await Promise.all(Array.from({length: 6}, (_, offset) =>
    reset(String((Number(guessed) + offset + 1) % 1_000_000).padStart(6, "0"))));
  assert.ok(wrongAttempts.every(result => result.status === 400));
  assert.equal((await pool.query("SELECT attempts FROM password_reset_codes WHERE used_at IS NULL")).rows[0].attempts, 5);
  assert.equal((await call("/api/auth/reset", { method: "POST", body: { email, code: guessed, newPassword: "rahasia-tebak" } })).status, 400, "code dies after 5 wrong guesses");

  await pool.query("UPDATE password_reset_codes SET created_at = created_at - INTERVAL '2 minutes'");
  sentOtp = null;
  await call("/api/auth/forgot", { method: "POST", body: { email } });
  await settle();
  await pool.query("UPDATE password_reset_codes SET expires_at = NOW() - INTERVAL '1 second' WHERE used_at IS NULL");
  assert.equal((await call("/api/auth/reset", { method: "POST", body: { email, code: sentOtp.code, newPassword: "rahasia-basi" } })).status, 400, "expired codes are rejected");

  forgotRateLimiter.reset(); // Independent account-quota scenario in the same process.
  await pool.query("UPDATE password_reset_codes SET created_at=created_at-interval '2 minutes'");
  setOtpSenderForTest(async () => { throw new Error("mock delivery failure"); });
  await recover(email);
  await settle();
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM password_reset_codes WHERE used_at IS NULL")).rows[0].n, 0);
  await pool.query("UPDATE password_reset_codes SET created_at=created_at-interval '2 minutes'");
  const before = await pool.query("SELECT count(*)::int AS n FROM password_reset_codes WHERE created_at>now()-interval '1 hour'");
  assert.equal(before.rows[0].n, 5);
  await recover(email);
  await settle();
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM password_reset_codes WHERE created_at>now()-interval '1 hour'")).rows[0].n, 5);

  const other = await call("/api/auth/login", { method: "POST", body: { username: "keluar", password: "rahasia-keluar" } });
  assert.equal(other.status, 200);
  assert.equal((await call("/api/auth/account", { method: "PUT", cookie: other.cookie, body: { username: "keluar", displayName: "Keluar", phone: "+62 812 3456 7890" } })).status, 409, "one number per account");

  const signedIn = await post("login", {username:"lupa",password:"rahasia-pulih"});
  const detach = (cookie, currentPassword) => call("/api/auth/email", { method:"DELETE", cookie, body:{currentPassword} });
  assert.equal((await detach(null,"rahasia-pulih")).status,401);
  assert.equal((await detach(signedIn.cookie,"salah")).status,403);
  assert.equal((await call("/api/auth/me",{cookie:signedIn.cookie})).body.data.email,email);
  for (const table of ["password_reset_codes","email_verification_codes"]) {
    await pool.query(`UPDATE ${table} SET used_at=NULL WHERE user_id=(SELECT id FROM users WHERE username='lupa')`);
  }
  const removed = await detach(signedIn.cookie,"rahasia-pulih");
  assert.equal(removed.status,200);
  assert.equal(removed.body.data.email,null);
  assert.equal(removed.body.data.emailVerified,false);
  assert.equal((await detach(signedIn.cookie,"rahasia-pulih")).status,429, "password checks share a per-user limit");
  for (const table of ["password_reset_codes","email_verification_codes"]) {
    assert.equal((await pool.query(`SELECT id FROM ${table} WHERE used_at IS NULL`)).rowCount,0);
  }
  assert.equal((await call("/api/auth/me",{cookie:signedIn.cookie})).status,200);

  console.log("OK: login, sesi, proteksi dashboard/produk, ubah akun, ganti password, kedaluwarsa, batas percobaan, logout, dan lupa password via OTP email.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (pool) await pool.end();
  if (schemaCreated) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  await admin.end();
}
