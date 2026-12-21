import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { pool } from "./config/database.js";

const scryptAsync = promisify(scrypt);
export const sessionCookie = "indo_telur_session";
export const sessionMaxAgeSeconds = 7 * 24 * 60 * 60;

export function normalizeUsername(value) {
  if (typeof value !== "string") return null;
  const username = value.trim().toLowerCase();
  return /^[a-z0-9._]{3,32}$/.test(username) ? username : null;
}

export function normalizeDisplayName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= 80 ? name : null;
}

// Accepts 0812..., +62812..., or 62812... and returns 62812...; "" clears the number (null), anything else is invalid (undefined).
export function normalizePhone(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const digits = value.replace(/[\s\-().]/g, "").replace(/^\+/, "");
  if (!digits) return null;
  const phone = digits.startsWith("0") ? "62" + digits.slice(1) : digits;
  return /^62[0-9]{8,13}$/.test(phone) ? phone : undefined;
}

export function isValidPassword(value) {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

// Compared against for unknown usernames so a miss costs the same time as a wrong password.
const dummyHash = await hashPassword(randomBytes(16).toString("hex"));

export async function verifyPassword(password, storedHash = dummyHash) {
  const [scheme, salt, key] = storedHash.split("$");
  if (scheme !== "scrypt" || !salt || !key || typeof password !== "string") return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(client, userId) {
  const token = randomBytes(32).toString("base64url");
  await client.query("DELETE FROM user_sessions WHERE expires_at <= NOW()");
  await client.query(
    "INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + make_interval(secs => $3))",
    [hashToken(token), userId, sessionMaxAgeSeconds],
  );
  return token;
}

export function readSessionToken(req) {
  for (const part of (req.get("cookie") || "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === sessionCookie) return value.join("=") || null;
  }
  return null;
}

export function setSessionCookie(res, token) {
  res.cookie(sessionCookie, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api",
    maxAge: sessionMaxAgeSeconds * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(sessionCookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api" });
}

export function publicUser(row) {
  return { id: row.id, username: row.username, displayName: row.display_name, phone: row.phone ?? null, email: row.email ?? null, emailVerified: Boolean(row.email_verified_at) };
}

export async function requireAuth(req, res, next) {
  const token = readSessionToken(req);
  if (token) {
    const { rows: [user] } = await pool.query(`
      SELECT u.id, u.username, u.display_name, u.phone, u.email, u.email_verified_at
      FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW()
    `, [hashToken(token)]);
    if (user) {
      // Renew an existing valid session; revoked sessions (password changes/logout) never reach here.
      const renewed = await pool.query('UPDATE user_sessions SET expires_at=NOW() + make_interval(secs => $2) WHERE token_hash=$1 AND expires_at > NOW()', [hashToken(token), sessionMaxAgeSeconds]);
      if (!renewed.rowCount) return res.status(401).json({ success: false, message: 'Sesi berakhir. Masuk lagi untuk melanjutkan.' });
      setSessionCookie(res, token);
      req.user = publicUser(user);
      req.sessionTokenHash = hashToken(token);
      return next();
    }
  }
  return res.status(401).json({ success: false, message: "Sesi berakhir. Masuk lagi untuk melanjutkan." });
}
