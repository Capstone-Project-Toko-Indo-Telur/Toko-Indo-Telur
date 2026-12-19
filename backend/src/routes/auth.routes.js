import { randomInt } from "node:crypto";
import { Router } from "express";
import { pool } from "../config/database.js";
import { normalizeEmail, sendEmailCode } from "../services/email.service.js";
import {
  clearSessionCookie, createSession, hashPassword, hashToken, isValidPassword, normalizeDisplayName,
  normalizePhone, normalizeUsername, publicUser, readSessionToken, requireAuth, setSessionCookie, verifyPassword,
} from "../auth.js";
import { createRateLimiter } from "../middleware/rate-limit.middleware.js";

const router = Router();
export const loginRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 30),
  message: "Terlalu banyak percobaan login. Coba lagi sebentar.",
});
export const forgotRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.FORGOT_RATE_LIMIT_MAX || 15),
  message: "Terlalu banyak permintaan OTP. Coba lagi sebentar.",
});
export const resetRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.RESET_RATE_LIMIT_MAX || 25),
  message: "Terlalu banyak percobaan reset password. Coba lagi sebentar.",
});
const maxFailures = 3;
const lockWindowMs = 10 * 60 * 1000; // counted again from the last allowed failure, so a lockout is always 10 minutes
const currentPasswordLimiter = createRateLimiter({
  max: 5,
  windowMs: 60_000,
  keyFn: req => req.user.id,
  message: "Terlalu banyak permintaan verifikasi password. Coba lagi sebentar.",
});
// Per-process counters. Reserve a slot before asynchronous work, including for unknown usernames.
const failures = new Map();

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function entryFor(key) {
  const now = Date.now();
  let entry = failures.get(key);
  if (!entry && failures.size >= 10_000) {
    for (const [k, v] of failures) {
      if (v.resetAt <= now) failures.delete(k);
    }
    if (failures.size >= 10_000) failures.delete(failures.keys().next().value);
  }
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + lockWindowMs };
    failures.set(key, entry);
  }
  return entry;
}

// Counted per username (an account can't be guessed from many devices) and per device (changing the username doesn't
// start over); either one reaching the limit locks.
function reserveAttempt(keys) {
  const entries = keys.map(entryFor);
  const locked = entries.filter(entry => entry.count >= maxFailures);
  if (locked.length) {
    return { retryAfter: Math.ceil((Math.max(...locked.map(entry => entry.resetAt)) - Date.now()) / 1000) };
  }
  for (const entry of entries) entry.count += 1;
  return entries;
}

const deviceKey = req => "\0ip:" + (req.ip || req.socket?.remoteAddress || "unknown");

// The login page asks on load, so a refresh shows the same cracks and lockout countdown (this device only).
router.get("/login-status", (req, res) => {
  const entry = failures.get(deviceKey(req));
  const now = Date.now();
  if (!entry || entry.resetAt <= now) return res.json({ success: true, data: { attemptsLeft: maxFailures } });
  const attemptsLeft = Math.max(0, maxFailures - entry.count);
  return res.json({ success: true, data: { attemptsLeft, ...(attemptsLeft ? {} : { retryAfter: Math.ceil((entry.resetAt - now) / 1000) }) } });
});

router.post("/login", loginRateLimiter, async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = req.body?.password;
  if (!username || typeof password !== "string" || !password || password.length > 128) {
    return fail(res, 400, "Isi username dan password.");
  }
  const keys = [username, deviceKey(req)];
  const attempt = reserveAttempt(keys);
  if (attempt.retryAfter) {
    res.set("Retry-After", String(attempt.retryAfter));
    return res.status(429).json({ success: false, message: "Terlalu banyak percobaan. Coba lagi dalam " + Math.ceil(attempt.retryAfter / 60) + " menit.",
      data: { attemptsLeft: 0, retryAfter: attempt.retryAfter } });
  }

  // A concurrent reset must revoke this login too, or make it verify the new password.
  let login;
  try {
    login = await transaction(async client => {
      const { rows: [user] } = await client.query("SELECT id, username, display_name, phone, email, email_verified_at, password_hash FROM users WHERE username=$1 FOR UPDATE", [username]);
      if (!await verifyPassword(password, user?.password_hash) || !user) return null;
      return { user, token: await createSession(client, user.id) };
    });
  } catch (error) {
    for (const entry of attempt) entry.count -= 1;
    throw error;
  }
  if (!login) {
    // Same reply for unknown usernames (their attempts are counted too), so this reveals nothing about accounts.
    const attemptsLeft = Math.max(0, maxFailures - Math.max(...attempt.map(entry => entry.count)));
    for (const entry of attempt) if (entry.count >= maxFailures) entry.resetAt = Date.now() + lockWindowMs;
    return res.status(401).json({ success: false, message: "Username atau password salah.",
      data: { attemptsLeft, ...(attemptsLeft ? {} : { retryAfter: lockWindowMs / 1000 }) } });
  }
  keys.forEach((key, i) => { if (failures.get(key) === attempt[i]) failures.delete(key); });
  setSessionCookie(res, login.token);
  return res.json({ success: true, data: publicUser(login.user) });
});

router.post("/logout", async (req, res) => {
  const token = readSessionToken(req);
  if (token) await pool.query("DELETE FROM user_sessions WHERE token_hash = $1", [hashToken(token)]);
  clearSessionCookie(res);
  return res.json({ success: true, data: null });
});

const invalidCode = "Kode salah atau sudah kedaluwarsa. Minta kode baru.";
const forgotReply = "Jika email terdaftar dan terverifikasi, kode pemulihan akan dikirim.";

async function transaction(action) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Callers hold the user's row lock throughout issuance and verification.
// Only these two internal table names participate in challenge queries.
function challengeTable(purpose) {
  return purpose === "reset" ? "password_reset_codes" : "email_verification_codes";
}

async function issue(client, purpose, userId, email) {
  const table = challengeTable(purpose);
  const { rows: [limits] } = await client.query(`
    SELECT count(*) AS total, max(created_at) > now() - interval '60 seconds' AS cooldown
    FROM ${table} WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [userId]);
  if (limits.cooldown || Number(limits.total) >= 5) return null;
  await client.query(`UPDATE ${table} SET used_at = now() WHERE user_id=$1 AND used_at IS NULL`, [userId]);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const fields = purpose === "reset" ? "" : ",email";
  const values = purpose === "reset" ? "" : ",$3";
  const params = [userId, await hashPassword(code)];
  if (purpose !== "reset") params.push(email);
  const { rows: [row] } = await client.query(`INSERT INTO ${table} (user_id,code_hash,expires_at${fields})
    VALUES ($1,$2,now()+interval '10 minutes'${values}) RETURNING id`, params);
  return { id: row.id, purpose, code, email };
}

async function deliver(challenge) {
  try {
    await sendEmailCode(challenge);
    return true;
  } catch {
    await pool.query(`UPDATE ${challengeTable(challenge.purpose)} SET used_at=now() WHERE id=$1`, [challenge.id]);
    console.error("Pengiriman kode email gagal.");
    return false;
  }
}

// keep: only check the code (wrong guesses still count), so the next step can consume it.
async function consume(client, purpose, userId, email, code, keep = false) {
  const table = challengeTable(purpose);
  const params = [userId];
  if (purpose !== "reset") params.push(email);
  const { rows: [row] } = await client.query(`SELECT id,code_hash FROM ${table} WHERE user_id=$1
    AND used_at IS NULL AND expires_at>clock_timestamp() AND attempts<5 ${purpose === "reset" ? "" : "AND email=$2"}
    ORDER BY id DESC LIMIT 1 FOR UPDATE`, params);
  const matches = await verifyPassword(code, row?.code_hash);
  if (!row) return false;
  if (matches && keep) return true;
  await client.query(matches ? `UPDATE ${table} SET used_at=now() WHERE id=$1`
    : `UPDATE ${table} SET attempts=attempts+1 WHERE id=$1`, [row.id]);
  return matches;
}

router.post("/forgot", forgotRateLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) return fail(res, 400, "Masukkan alamat email yang valid.");
  res.json({ success: true, data: { message: forgotReply, resendAfterSeconds: 60 } });
  try {
    const challenge = await transaction(async client => {
      const { rows: [user] } = await client.query("SELECT id FROM users WHERE email=$1 AND email_verified_at IS NOT NULL FOR UPDATE", [email]);
      return user && issue(client, "reset", user.id, email);
    });
    if (challenge) await deliver(challenge);
  } catch { console.error("Permintaan pemulihan email gagal diproses."); }
});

router.post("/reset/verify", resetRateLimiter, async (req, res) => {
  const { code } = req.body ?? {};
  const email = normalizeEmail(req.body?.email);
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) return fail(res, 400, invalidCode);
  const valid = await transaction(async client => {
    const { rows: [user] } = await client.query("SELECT id FROM users WHERE email=$1 AND email_verified_at IS NOT NULL FOR UPDATE", [email]);
    return consume(client, "reset", user?.id ?? null, email, code, true);
  });
  if (!valid) return fail(res, 400, invalidCode);
  return res.json({ success: true, data: null });
});

router.post("/reset", resetRateLimiter, async (req, res) => {
  const { code, newPassword } = req.body ?? {};
  const email = normalizeEmail(req.body?.email);
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) return fail(res, 400, invalidCode);
  if (!isValidPassword(newPassword)) return fail(res, 400, "Password baru harus 8–128 karakter.");
  const username = await transaction(async client => {
    const { rows: [user] } = await client.query("SELECT id,username FROM users WHERE email=$1 AND email_verified_at IS NOT NULL FOR UPDATE", [email]);
    if (!await consume(client, "reset", user?.id ?? null, email, code)) return null;
    await client.query("UPDATE users SET password_hash=$2 WHERE id=$1", [user.id, await hashPassword(newPassword)]);
    await client.query("DELETE FROM user_sessions WHERE user_id=$1", [user.id]);
    await client.query("UPDATE email_verification_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [user.id]);
    return user.username;
  });
  if (!username) return fail(res, 400, invalidCode);
  failures.delete(username);
  return res.json({ success: true, data: null });
});

router.post("/email/request", requireAuth, forgotRateLimiter, currentPasswordLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) return fail(res, 400, "Masukkan alamat email yang valid.");
  const result = await transaction(async client => {
    const { rows: [user] } = await client.query("SELECT password_hash FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
    if (!await verifyPassword(req.body.currentPassword, user.password_hash)) return { status: 403, message: "Password saat ini salah." };
    if ((await client.query("SELECT 1 FROM users WHERE email=$1 AND id<>$2", [email, req.user.id])).rowCount)
      return { status: 409, message: "Email tidak tersedia." };
    const challenge = await issue(client, "verify", req.user.id, email);
    return challenge ? { challenge } : { status: 429, message: "Tunggu sebelum meminta kode lagi (maksimal 5 per jam)." };
  });
  if (!result.challenge) return fail(res, result.status, result.message);
  if (!await deliver(result.challenge)) return fail(res, 503, "Email belum dapat dikirim. Coba lagi nanti.");
  return res.json({ success: true, data: { resendAfterSeconds: 60 } });
});

router.post("/email/verify", requireAuth, resetRateLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = req.body?.code;
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) return fail(res, 400, invalidCode);
  try {
    const user = await transaction(async client => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      if (!await consume(client, "verify", req.user.id, email, code)) return null;
      const { rows: [updated] } = await client.query("UPDATE users SET email=$2,email_verified_at=now() WHERE id=$1 RETURNING id,username,display_name,phone,email,email_verified_at", [req.user.id, email]);
      await client.query("UPDATE password_reset_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
      return publicUser(updated);
    });
    return user ? res.json({ success: true, data: user }) : fail(res, 400, invalidCode);
  } catch (error) {
    if (error.constraint === "users_email_unique") return fail(res, 409, "Email tidak tersedia.");
    throw error;
  }
});

router.delete("/email", requireAuth, resetRateLimiter, currentPasswordLimiter, async (req, res) => {
  const user = await transaction(async client => {
    const { rows: [account] } = await client.query("SELECT password_hash FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
    if (!account || !await verifyPassword(req.body?.currentPassword, account.password_hash)) return null;
    await client.query("UPDATE password_reset_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
    await client.query("UPDATE email_verification_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
    const { rows: [updated] } = await client.query("UPDATE users SET email=NULL,email_verified_at=NULL WHERE id=$1 RETURNING id,username,display_name,phone,email,email_verified_at", [req.user.id]);
    return publicUser(updated);
  });
  if (!user) return fail(res, 403, "Password saat ini salah.");
  return res.json({ success: true, data: user });
});

router.get("/me", requireAuth, (req, res) => res.json({ success: true, data: req.user }));

router.put("/account", requireAuth, async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const displayName = normalizeDisplayName(req.body?.displayName);
  if (!username) return fail(res, 400, "Username 3–32 karakter: huruf kecil, angka, titik, atau garis bawah.");
  if (!displayName) return fail(res, 400, "Nama tampilan wajib diisi, maksimal 80 karakter.");
  const changesPhone = Object.hasOwn(req.body, "phone");
  const phone = normalizePhone(req.body.phone);
  if (changesPhone && phone === undefined) return fail(res, 400, "Nomor WhatsApp tidak valid. Contoh: 081234567890.");
  try {
    const { rows: [user] } = await pool.query(`
      UPDATE users SET username = $2, display_name = $3, phone = CASE WHEN $5 THEN $4 ELSE phone END
      WHERE id = $1 RETURNING id, username, display_name, phone, email, email_verified_at
    `, [req.user.id, username, displayName, phone, changesPhone]);
    return res.json({ success: true, data: publicUser(user) });
  } catch (error) {
    if (error.code === "23505") {
      return fail(res, 409, error.constraint === "users_phone_key" ? "Nomor WhatsApp sudah dipakai akun lain." : "Username sudah dipakai akun lain.");
    }
    throw error;
  }
});

router.put("/password", requireAuth, currentPasswordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (!isValidPassword(newPassword)) return fail(res, 400, "Password baru harus 8–128 karakter.");
  const changed = await transaction(async client => {
    const { rows: [user] } = await client.query("SELECT password_hash FROM users WHERE id = $1 FOR UPDATE", [req.user.id]);
    if (!user || !await verifyPassword(currentPassword, user.password_hash)) return false;
    await client.query("UPDATE users SET password_hash = $2 WHERE id = $1", [req.user.id, await hashPassword(newPassword)]);
    await client.query("UPDATE password_reset_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
    await client.query("UPDATE email_verification_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
    // Sign out every other device; this one keeps its session.
    await client.query("DELETE FROM user_sessions WHERE user_id = $1 AND token_hash <> $2", [req.user.id, req.sessionTokenHash]);
    return true;
  });
  if (!changed) return fail(res, 401, "Password saat ini salah.");
  failures.delete(req.user.username);
  return res.json({ success: true, data: null });
});

router.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.parse.failed") return fail(res, 400, "Format JSON tidak valid.");
  console.error("Auth error:", error.message);
  return fail(res, 500, "Terjadi kesalahan pada server");
});

export default router;
