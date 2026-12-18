import { createHash, createHmac, randomUUID } from "node:crypto";
import { pool } from "../config/database.js";

const sandbox = "https://waba-sandbox.360dialog.io";
let mockOrigin;
let observation = {};
const stopped = new Set();

export function setSandboxMock(origin) {
  if (process.env.NODE_ENV !== "test" || (origin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))) {
    throw new Error("Only local test doubles are allowed");
  }
  mockOrigin = origin;
  observation = {};
}

export function d360Log(event, correlation = randomUUID(), fields = {}) {
  console.info(JSON.stringify({ time: new Date().toISOString(), provider: "360dialog", event, correlation, ...fields }));
}

const hash = value => createHash("sha256").update(value).digest("hex");

export const sandboxRoute = "/api/chatbot/webhook/360dialog";
export const callbackLifetime = 900;

// A temporary bearer link, not a signature of the body from 360dialog.
export function callbackProof(token, expires) {
  return createHmac("sha256", token).update(`POST\n${sandboxRoute}\n${expires}`).digest("hex");
}

export function sandboxAiAllowed(baseUrl, staging) {
  return staging
    ? /^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.hf\.space$/i.test(baseUrl)
    : /^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl);
}

export function sandboxConfig() {
  const env = process.env;
  const key = env.D360_API_KEY?.trim() || "";
  const token = env.D360_WEBHOOK_TOKEN || "";
  const recipient = env.D360_TEST_RECIPIENT?.trim() || "";
  const type = (env.D360_RECIPIENT_TYPE || "phone").toLowerCase();
  const validRecipient = type === "phone" ? /^[1-9]\d{6,14}$/.test(recipient)
    : type === "bsuid" && /^[A-Za-z0-9._:-]{1,128}$/.test(recipient);
  const limit = Number(env.D360_MAX_TEST_SENDS || 5);
  const test = env.NODE_ENV === "test";
  const active = env.WHATSAPP_PROVIDER?.trim().toLowerCase() === "360dialog";
  const railway = Boolean(env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_ENVIRONMENT_NAME ||
    env.RAILWAY_SERVICE_ID || env.RAILWAY_DEPLOYMENT_ID);
  const staging = Boolean(env.RAILWAY_ENVIRONMENT_ID &&
    env.RAILWAY_ENVIRONMENT_NAME?.trim().toLowerCase() === "staging" &&
    env.D360_STAGING_ENABLED === "true");
  const environmentAllowed = railway
    ? staging && (test || env.NODE_ENV === "production") &&
      sandboxAiAllowed((env.AI_SERVICE_URL || "").trim().replace(/\/+$/, ""), true)
    : test || env.NODE_ENV === "qa";
  const configured = Boolean(active && environmentAllowed &&
    (env.D360_API_BASE_URL || sandbox) === sandbox && key && !/\s/.test(key) &&
    /^[A-Za-z0-9_-]{43,128}$/.test(token) && validRecipient &&
    Number.isInteger(limit) && limit >= 1 && limit <= 5);
  const enabled = configured && env.D360_OUTBOUND_ENABLED === "true";
  const budget = hash(type + ":" + recipient);
  const origin = test ? mockOrigin : sandbox;
  return { configured, key, token, type, recipient, budget, limit, origin, staging,
    allowed: Boolean(enabled && origin && !stopped.has(budget)), test };
}

export function sandboxHealth() {
  const c = sandboxConfig();
  const seen = c.configured && observation.key === hash(c.key) && Date.now() - observation.at < 60000 ? observation : {};
  return {
    whatsapp_configured: c.configured,
    whatsapp_provider_reachable: seen.reachable ?? null,
    whatsapp_credentials_valid: seen.valid ?? null,
    whatsapp_last_check_at: seen.at ? new Date(seen.at).toISOString() : null,
    whatsapp_live_enabled: !c.test && c.allowed,
  };
}

function observe(c, response) {
  observation = { key: hash(c.key), at: Date.now(), reachable: Boolean(response),
    valid: response?.status === 401 ? false : null };
}

// Explicit admin action only. Never return the configured URL (it contains a secret).
export async function checkSandbox() {
  const c = sandboxConfig();
  if (!c.configured || !c.origin) return sandboxHealth();
  try {
    const res = await fetch(c.origin + "/v1/configs/webhook", {
      redirect: "error", headers: { "D360-API-KEY": c.key }, signal: AbortSignal.timeout(5000),
    });
    observe(c, res);
    const body = await res.json().catch(() => null);
    if (res.ok && typeof body?.url === "string") observation.valid = true;
  } catch { observe(c, null); }
  return sandboxHealth();
}

export async function sendSandboxText({ to, text, correlation = randomUUID(), dbPool = pool }) {
  const c = sandboxConfig();
  const started = Date.now();
  function failed(reason, http_status = null, ambiguous = false) {
    d360Log("d360.send_failed", correlation, { reason, http_status, duration_ms: Date.now() - started });
    return { sent: false, delivery_mode: "360dialog", reason, http_status,
      status: ambiguous ? "unknown" : "failed",
      failure_kind: ambiguous ? "ambiguous_timeout" : "definitive",
      error_message: "Pengiriman Sandbox tidak terkonfirmasi." };
  }
  if (!c.allowed) return failed("sandbox_disabled");
  if (to !== c.recipient) return failed("recipient_mismatch");
  if (typeof text !== "string" || !text.trim() || text.length > 4096) return failed("invalid_reply");

  // Reserve before fetch: even a rejected request can consume Sandbox quota.
  const result = await dbPool.query(
    `INSERT INTO d360_budget (recipient_hash, attempts) VALUES ($1, 1)
     ON CONFLICT (recipient_hash) DO UPDATE SET attempts = d360_budget.attempts + 1
     WHERE NOT d360_budget.blocked AND d360_budget.attempts < $2 RETURNING attempts`,
    [c.budget, c.limit]);
  if (!result.rowCount || stopped.has(c.budget)) {
    stopped.add(c.budget);
    d360Log("d360.quota_exhausted", correlation);
    return failed("local_limit");
  }
  if (result.rows[0].attempts >= c.limit) {
    stopped.add(c.budget);
    d360Log("d360.quota_exhausted", correlation, { reason: "last_slot_reserved" });
  }
  const address = c.type === "phone" ? { recipient_type: "individual", to } : { recipient: to };
  d360Log("d360.send_started", correlation, { attempt: result.rows[0].attempts });
  let res;
  try {
    res = await fetch(c.origin + "/v1/messages", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(c.test ? 500 : 8000),
      headers: { "Content-Type": "application/json", "D360-API-KEY": c.key },
      body: JSON.stringify({ messaging_product: "whatsapp", ...address, type: "text", text: { body: text } }),
    });
    observe(c, res);
    if (res.status === 429) {
      stopped.add(c.budget);
      d360Log("d360.quota_exhausted", correlation);
      await dbPool.query("UPDATE d360_budget SET blocked = true WHERE recipient_hash = $1", [c.budget]);
    }
    if (!res.ok) {
      const error = await res.json().catch(() => null);
      const code = error?.error?.code ?? error?.errors?.[0]?.code;
      return failed(/^\d{1,8}$/.test(String(code)) ? "provider_" + code : "provider_http", res.status,
        res.status === 408 || res.status >= 500);
    }
    const id = (await res.json()).messages?.[0]?.id;
    if (typeof id !== "string" || !id.trim() || id.length > 255) return failed("invalid_response", res.status, true);
    observation.valid = true;
    d360Log("d360.send_completed", correlation, { http_status: res.status, duration_ms: Date.now() - started });
    return { sent: true, status: "sent", delivery_mode: "360dialog", http_status: res.status, outbound_message_id: id };
  } catch (error) {
    if (!res) observe(c, null);
    return failed(error.name === "TimeoutError" ? "timeout" : res ? "invalid_response" : "network", res?.status, true);
  }
}
