import crypto from "node:crypto";
import { sandboxConfig, sandboxHealth, sendSandboxText } from "./360dialog.service.js";
import { pool } from "../config/database.js";
import { isBaileysReady, sendBaileysTextReply } from "./baileys.service.js";

const DEFAULT_AI_SERVICE_URL = "https://winsencoded-toko-indo-telur-ai.hf.space";
const DEFAULT_AI_TIMEOUT_MS = 20000;
const DEFAULT_OUTBOUND_TIMEOUT_MS = 10000;
const MIN_LEASE_GRACE_MS = 30000;
const MIN_LEASE_DURATION_MS = 60000;
const DEFAULT_GRAPH_API_VERSION = "v21.0";
const DEFAULT_META_GRAPH_BASE_URL = "https://graph.facebook.com";
const WEBHOOK_DEDUP_TTL_MS = 15 * 60 * 1000;
const WEBHOOK_DEDUP_MAX_ENTRIES = 5000;
const CHATBOT_SETTINGS_ROW_ID = 1;

const processedWebhookMessages = new Map();
const testProviderEndpoints = {
  metaGraphBaseUrl: null,
};

const ACTIVE_PRODUCTS_SELECT_SQL = `
  SELECT
    id,
    sku,
    name,
    description,
    price,
    stock,
    unit,
    is_active
  FROM products
  WHERE is_active = TRUE
  ORDER BY name ASC, id ASC
`;

function parseBooleanEnv(rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === "") {
    return defaultValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "no", "off"].includes(normalized)) {
    return false;
  }
  return defaultValue;
}

function getDefaultChatbotStockAutoReplyEnabled() {
  return parseBooleanEnv(
    process.env.CHATBOT_AUTO_REPLY_STOCK_ENABLED,
    true,
  );
}

export function getAiServiceConfig() {
  const rawUrl = (process.env.AI_SERVICE_URL || DEFAULT_AI_SERVICE_URL).trim();
  const baseUrl = rawUrl.replace(/\/+$/, "");
  const apiKey = (process.env.AI_SERVICE_API_KEY || "").trim();
  const parsedTimeout = Number(process.env.AI_SERVICE_TIMEOUT_MS || DEFAULT_AI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout
    : DEFAULT_AI_TIMEOUT_MS;

  return {
    baseUrl,
    apiKey,
    apiKeyConfigured: Boolean(apiKey),
    timeoutMs,
    allowAiSampleFallback: parseBooleanEnv(
      process.env.CHATBOT_ALLOW_AI_SAMPLE_FALLBACK,
      true,
    ),
  };
}

export function getWhatsappConfig() {
  const rawProvider = (process.env.WHATSAPP_PROVIDER || "meta").trim().toLowerCase();
  const provider = ["meta", "baileys", "360dialog"].includes(rawProvider) ? rawProvider : "invalid";
  const verifyToken = (process.env.WHATSAPP_VERIFY_TOKEN || "").trim();
  const appSecret = (process.env.WHATSAPP_APP_SECRET || "").trim();
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const graphApiVersion = (
    process.env.WHATSAPP_GRAPH_API_VERSION || DEFAULT_GRAPH_API_VERSION
  ).trim();

  const parsedOutboundTimeout = Number(
    process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS || DEFAULT_OUTBOUND_TIMEOUT_MS,
  );
  const outboundTimeoutMs =
    Number.isFinite(parsedOutboundTimeout) && parsedOutboundTimeout > 0
      ? parsedOutboundTimeout
      : DEFAULT_OUTBOUND_TIMEOUT_MS;

  return {
    provider,
    verifyToken,
    verifyTokenConfigured: Boolean(verifyToken),
    appSecret,
    appSecretConfigured: Boolean(appSecret),
    accessToken,
    phoneNumberId,
    graphApiVersion,
    outboundConfigured: provider === "360dialog" ? sandboxConfig().allowed
      : provider === "meta" && Boolean(accessToken && phoneNumberId),
    diagnostics: provider === "360dialog" ? sandboxHealth() : {},
    outboundTimeoutMs,
  };
}

function getProcessingLeaseDurationMs() {
  const { timeoutMs } = getAiServiceConfig();
  return Math.max(MIN_LEASE_DURATION_MS, timeoutMs + MIN_LEASE_GRACE_MS);
}

function getDeliveryLeaseDurationMs() {
  const { outboundTimeoutMs } = getWhatsappConfig();
  return Math.max(MIN_LEASE_DURATION_MS, outboundTimeoutMs + MIN_LEASE_GRACE_MS);
}

export function setTestProviderEndpoints({ metaGraphBaseUrl = null } = {}) {
  testProviderEndpoints.metaGraphBaseUrl = metaGraphBaseUrl;
}

export function timingSafeStringEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyMetaWebhookSignature({ rawBody, signatureHeader, appSecret }) {
  if (!appSecret) {
    return {
      ok: false,
      status: 503,
      reason: "app_secret_not_configured",
      message: "WHATSAPP_APP_SECRET belum dikonfigurasi pada server.",
    };
  }

  if (typeof signatureHeader !== "string" || !signatureHeader.trim()) {
    return {
      ok: false,
      status: 401,
      reason: "signature_missing",
      message: "Header X-Hub-Signature-256 wajib disertakan.",
    };
  }

  const match = /^sha256=([a-fA-F0-9]{64})$/.exec(signatureHeader.trim());
  if (!match) {
    return {
      ok: false,
      status: 401,
      reason: "signature_invalid",
      message: "Signature X-Hub-Signature-256 tidak valid.",
    };
  }

  if (!Buffer.isBuffer(rawBody)) {
    return {
      ok: false,
      status: 400,
      reason: "raw_body_missing",
      message: "Raw request body tidak tersedia untuk verifikasi signature.",
    };
  }

  const expectedDigest = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest();
  const providedDigest = Buffer.from(match[1], "hex");

  if (
    expectedDigest.length !== providedDigest.length
    || !crypto.timingSafeEqual(expectedDigest, providedDigest)
  ) {
    return {
      ok: false,
      status: 401,
      reason: "signature_invalid",
      message: "Signature X-Hub-Signature-256 tidak valid.",
    };
  }

  return { ok: true };
}

function pruneExpiredWebhookMessages(now) {
  for (const [key, entry] of processedWebhookMessages.entries()) {
    if (entry.expiresAt <= now) {
      processedWebhookMessages.delete(key);
    }
  }
}

export function claimWebhookMessage(provider, messageId) {
  if (typeof messageId !== "string" || !messageId.trim()) {
    return { duplicate: false };
  }

  const now = Date.now();
  pruneExpiredWebhookMessages(now);

  const key = `${provider}:${messageId.trim()}`;
  const existing = processedWebhookMessages.get(key);
  if (existing && existing.expiresAt > now) {
    return { duplicate: true };
  }

  if (processedWebhookMessages.size >= WEBHOOK_DEDUP_MAX_ENTRIES) {
    const oldestKey = processedWebhookMessages.keys().next().value;
    if (oldestKey !== undefined) {
      processedWebhookMessages.delete(oldestKey);
    }
  }

  processedWebhookMessages.set(key, {
    status: "processing",
    expiresAt: now + WEBHOOK_DEDUP_TTL_MS,
  });
  return { duplicate: false };
}

export function completeWebhookMessage(provider, messageId) {
  if (typeof messageId !== "string" || !messageId.trim()) {
    return;
  }
  const key = `${provider}:${messageId.trim()}`;
  processedWebhookMessages.set(key, {
    status: "processed",
    expiresAt: Date.now() + WEBHOOK_DEDUP_TTL_MS,
  });
}

export function releaseWebhookMessage(provider, messageId) {
  if (typeof messageId !== "string" || !messageId.trim()) {
    return;
  }
  processedWebhookMessages.delete(`${provider}:${messageId.trim()}`);
}

export function resetProcessedWebhookMessages() {
  processedWebhookMessages.clear();
}

export async function getChatbotSettingsState(dbPool = pool) {
  const { rows } = await dbPool.query(
    `SELECT auto_reply_stock_enabled, updated_at
     FROM chatbot_settings
     WHERE id = $1`,
    [CHATBOT_SETTINGS_ROW_ID],
  );

  if (rows.length === 0) {
    return {
      auto_reply_stock_enabled: getDefaultChatbotStockAutoReplyEnabled(),
      updated_at: null,
    };
  }

  return {
    auto_reply_stock_enabled: Boolean(rows[0].auto_reply_stock_enabled),
    updated_at: rows[0].updated_at
      ? new Date(rows[0].updated_at).toISOString()
      : null,
  };
}

export async function setChatbotSettingsState({ auto_reply_stock_enabled, dbPool = pool }) {
  const { rows: [row] } = await dbPool.query(
    `INSERT INTO chatbot_settings (id, auto_reply_stock_enabled)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE
       SET auto_reply_stock_enabled = EXCLUDED.auto_reply_stock_enabled,
           updated_at = NOW()
     RETURNING auto_reply_stock_enabled, updated_at`,
    [CHATBOT_SETTINGS_ROW_ID, auto_reply_stock_enabled],
  );

  return {
    auto_reply_stock_enabled: Boolean(row.auto_reply_stock_enabled),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Strictly READ-ONLY query to PostgreSQL active products (BR-08).
 * Never mutates products, stock, or stock_movements.
 */
export async function fetchActiveProductsReadOnly(dbPool = pool) {
  const result = await dbPool.query(ACTIVE_PRODUCTS_SELECT_SQL);
  return result.rows.map((row) => ({
    id: row.id,
    sku: row.sku ?? null,
    name: row.name,
    description: row.description ?? null,
    price: row.price,
    stock: row.stock,
    unit: row.unit ?? "pcs",
    is_active: Boolean(row.is_active),
  }));
}

async function fetchJsonWithTimeout(
  url,
  { method = "GET", headers = {}, body, timeoutMs, serviceLabel = "Layanan AI", rejectRedirects = false },
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const serializedBody =
    typeof body === "string"
      ? body
      : body !== undefined
        ? JSON.stringify(body)
        : undefined;

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: serializedBody,
      redirect: rejectRedirects ? "error" : "follow",
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsedBody = null;
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = { raw: rawText };
      }
    }

    return {
      ok: response.ok,
      status: response.status,
      body: parsedBody,
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error(`${serviceLabel} melebihi batas waktu respons.`);
      timeoutError.code = serviceLabel === "Layanan AI" ? "AI_TIMEOUT" : "EXTERNAL_TIMEOUT";
      throw timeoutError;
    }
    const networkError = new Error(`${serviceLabel} sedang tidak dapat dihubungi.`);
    networkError.code = serviceLabel === "Layanan AI" ? "AI_UNREACHABLE" : "EXTERNAL_UNREACHABLE";
    throw networkError;
  } finally {
    clearTimeout(timer);
  }
}

function buildAiHeaders(apiKey, hasJsonBody = false) {
  const headers = {};
  if (hasJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }
  return headers;
}

export async function checkAiServiceHealth() {
  const config = getAiServiceConfig();
  return fetchJsonWithTimeout(`${config.baseUrl}/ai/health`, {
    method: "GET",
    rejectRedirects: getWhatsappConfig().provider === "360dialog",
    headers: buildAiHeaders(config.apiKey, false),
    timeoutMs: config.timeoutMs,
  });
}

export async function requestPredictIntent(message) {
  const config = getAiServiceConfig();
  return fetchJsonWithTimeout(`${config.baseUrl}/ai/predict-intent`, {
    method: "POST",
    headers: buildAiHeaders(config.apiKey, true),
    body: { message },
    timeoutMs: config.timeoutMs,
  });
}

export function buildBackendEmergencyFallbackReply() {
  return (
    "Mohon maaf, asisten otomatis Toko Indo Telur sedang mengalami gangguan koneksi sementara. "
    + "Pesan Anda sudah kami terima dan pemilik toko akan segera membalas secara manual."
  );
}

export async function requestChatbotRespond({
  rejectRedirects = false,
  message,
  senderId = null,
  channel = "simulator",
  products = undefined,
  useGenerative = true,
  autoReplyStockEnabled = undefined,
  simulateFailure = false,
  dbPool = pool,
}) {
  const config = getAiServiceConfig();
  const effectiveStockAutoReply = typeof autoReplyStockEnabled === "boolean"
    ? autoReplyStockEnabled
    : (await getChatbotSettingsState(dbPool)).auto_reply_stock_enabled;

  let resolvedProducts = products;
  let catalogSource = "request_payload";

  if (resolvedProducts === undefined || resolvedProducts === null) {
    try {
      resolvedProducts = await fetchActiveProductsReadOnly(dbPool);
      catalogSource = "postgres_readonly";
    } catch (error) {
      if (channel === "whatsapp_baileys") throw Error("catalog_unavailable");
      console.warn(
        "Read-only PostgreSQL product lookup unavailable for chatbot:",
        error.message,
      );
      if (config.allowAiSampleFallback) {
        resolvedProducts = null;
        catalogSource = "ai_service_fallback";
      } else {
        resolvedProducts = [];
        catalogSource = "unavailable";
      }
    }
  }

  const aiPayload = {
    message,
    sender_id: senderId,
    ...(channel === "whatsapp_baileys" && { session_id: "baileys:" + hashRecipient("baileys_whatsapp", senderId) }),
    channel,
    products: resolvedProducts,
    use_generative: useGenerative,
    auto_reply_stock_enabled: effectiveStockAutoReply,
    simulate_failure: simulateFailure,
  };

  try {
    const aiResponse = await fetchJsonWithTimeout(
      `${config.baseUrl}/ai/chatbot/respond`,
      {
        method: "POST",
        headers: buildAiHeaders(config.apiKey, true),
        body: aiPayload,
        rejectRedirects,
        timeoutMs: config.timeoutMs,
      },
    );

    if (aiResponse.ok && aiResponse.body?.success && aiResponse.body?.data) {
      return {
        status: 200,
        degraded: false,
        data: {
          ...aiResponse.body.data,
          backend_catalog_source: catalogSource,
        },
      };
    }

    if (aiResponse.status === 400 || aiResponse.status === 422) {
      const errorMessage =
        aiResponse.body?.message
        || aiResponse.body?.detail?.[0]?.msg
        || "Input pesan tidak valid.";
      return {
        status: aiResponse.status,
        degraded: false,
        errorMessage,
      };
    }

    return {
      status: 200,
      degraded: true,
      data: {
        sender_id: senderId,
        channel,
        original_message: message,
        intent: "lainnya",
        confidence: 0,
        reply: buildBackendEmergencyFallbackReply(),
        source: "backend_fallback",
        fallback_used: true,
        fallback_reason: `ai_service_http_${aiResponse.status}`,
        query_status: "not_applicable",
        matched_product: null,
        auto_reply_stock_enabled: effectiveStockAutoReply,
        disclaimer_included: false,
        backend_catalog_source: catalogSource,
      },
    };
  } catch (error) {
    console.error("AI service call failed:", error.code === "AI_TIMEOUT" ? "AI_TIMEOUT" : "AI_UNREACHABLE");
    return {
      status: 200,
      degraded: true,
      data: {
        sender_id: senderId,
        channel,
        original_message: message,
        intent: "lainnya",
        confidence: 0,
        reply: buildBackendEmergencyFallbackReply(),
        source: "backend_fallback",
        fallback_used: true,
        fallback_reason: error.code || "ai_service_unavailable",
        query_status: "not_applicable",
        matched_product: null,
        auto_reply_stock_enabled: effectiveStockAutoReply,
        disclaimer_included: false,
        backend_catalog_source: catalogSource,
      },
    };
  }
}

/**
 * Extract incoming customer chat message from:
 * 1) Meta WhatsApp Cloud API webhook payload
 * 2) Direct simulator JSON payload (message / sender_id)
 */
export function parseIncomingWebhookPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { kind: "invalid", error: "Body webhook harus berupa objek JSON." };
  }

  // 1. Meta WhatsApp Cloud API format
  if (body.object === "whatsapp_business_account") {
    if (!Array.isArray(body.entry)) {
      return {
        kind: "invalid",
        error: "Payload Meta WhatsApp tidak valid: entry harus berupa array.",
      };
    }

    const value = body.entry?.[0]?.changes?.[0]?.value;
    const messages = value?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      // Status updates (sent/delivered/read) should be acknowledged cleanly
      return { kind: "ignored_event", reason: "no_user_messages" };
    }

    const firstMsg = messages[0];
    if (firstMsg.type !== "text" || typeof firstMsg.text?.body !== "string") {
      return { kind: "ignored_event", reason: `unsupported_message_type:${firstMsg.type || "unknown"}` };
    }

    return {
      kind: "message",
      provider: "meta_whatsapp",
      channel: "whatsapp_test",
      senderId: String(firstMsg.from || "wa-test-user"),
      messageId: firstMsg.id || null,
      message: firstMsg.text.body,
    };
  }

  // 2. Direct simulator payload (Risiko #7 fallback)
  if (typeof body.message === "string") {
    return {
      kind: "message",
      provider: "simulator",
      channel: typeof body.channel === "string" && body.channel.trim()
        ? body.channel.trim()
        : "simulator",
      senderId: typeof body.sender_id === "string" && body.sender_id.trim()
        ? body.sender_id.trim()
        : "simulator-user",
      messageId: null,
      message: body.message,
      products: Array.isArray(body.products) ? body.products : undefined,
      useGenerative: typeof body.use_generative === "boolean" ? body.use_generative : true,
      autoReplyStockEnabled:
        typeof body.auto_reply_stock_enabled === "boolean"
          ? body.auto_reply_stock_enabled
          : undefined,
      simulateFailure: Boolean(body.simulate_failure),
    };
  }

  return {
    kind: "invalid",
    error: "Format payload webhook tidak dikenali. Gunakan format Meta WhatsApp atau simulator ({ message }).",
  };
}

function sanitizeProviderErrorMessage(rawMessage) {
  if (typeof rawMessage !== "string" || !rawMessage.trim()) {
    return null;
  }
  return rawMessage.trim().slice(0, 300);
}

function classifyOutboundHttpFailure(status) {
  if (status === 408 || status === 429 || status >= 500) {
    return { status: "pending", failureKind: "temporary" };
  }
  return { status: "failed", failureKind: "definitive" };
}

export async function sendMetaWhatsappTextReply({
  to,
  text,
  graphBaseUrl,
}) {
  const wa = getWhatsappConfig();
  if (wa.provider !== "meta" || !wa.outboundConfigured) {
    return {
      sent: false,
      status: "pending",
      delivery_mode: "simulator",
      reason: "whatsapp_credentials_not_configured",
    };
  }

  const base = (
    graphBaseUrl
    || testProviderEndpoints.metaGraphBaseUrl
    || DEFAULT_META_GRAPH_BASE_URL
  ).replace(/\/+$/, "");
  const endpoint = `${base}/${wa.graphApiVersion}/${wa.phoneNumberId}/messages`;

  try {
    const response = await fetchJsonWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${wa.accessToken}`,
      },
      body: {
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: text },
      },
      timeoutMs: wa.outboundTimeoutMs,
      serviceLabel: "WhatsApp Cloud API",
    });

    if (response.ok) {
      return {
        sent: true,
        status: "sent",
        delivery_mode: "whatsapp_cloud_api",
        http_status: response.status,
        outbound_message_id: response.body?.messages?.[0]?.id || null,
      };
    }

    const classified = classifyOutboundHttpFailure(response.status);
    console.error(`WhatsApp Cloud API outbound error: HTTP ${response.status}`);

    return {
      sent: false,
      status: classified.status,
      failure_kind: classified.failureKind,
      delivery_mode: "whatsapp_cloud_api",
      http_status: response.status,
      reason: `whatsapp_http_${response.status}`,
      error_message: sanitizeProviderErrorMessage(response.body?.error?.message),
    };
  } catch (error) {
    const isTimeout = error.code === "EXTERNAL_TIMEOUT";
    console.error("WhatsApp Cloud API outbound send error:", error.code || "whatsapp_send_failed");
    return {
      sent: false,
      status: isTimeout ? "unknown" : "pending",
      failure_kind: isTimeout ? "ambiguous_timeout" : "temporary",
      delivery_mode: "whatsapp_cloud_api",
      http_status: null,
      reason: error.code || "EXTERNAL_UNREACHABLE",
      error_message: isTimeout
        ? "Permintaan pengiriman Meta melebihi batas waktu; status di provider tidak dapat dipastikan."
        : "Layanan Meta WhatsApp Cloud API tidak dapat dihubungi.",
    };
  }
}

export async function dispatchWhatsappReply({ provider, to, text }) {
  const activeProvider = getWhatsappConfig().provider;
  if (provider === "360dialog") return sendSandboxText({ to, text });
  if (provider === "meta_whatsapp") {
    if (activeProvider !== "meta") {
      return {
        sent: false,
        status: "failed",
        failure_kind: "definitive",
        delivery_mode: "whatsapp_cloud_api",
        reason: "meta_provider_inactive",
        error_message: "WHATSAPP_PROVIDER aktif bukan meta; balasan Meta dilewati.",
      };
    }
    return sendMetaWhatsappTextReply({ to, text });
  }
  if (provider === "baileys_whatsapp") {
    return sendBaileysTextReply({ to, text });
  }
  return {
    sent: false,
    status: "pending",
    delivery_mode: "simulator",
    reason: "simulator_channel",
  };
}

export function isProviderOutboundConfigured(provider) {
  const wa = getWhatsappConfig();
  if (provider === "360dialog") return wa.provider === "360dialog" && wa.outboundConfigured;
  if (provider === "meta_whatsapp") {
    return wa.provider === "meta" && wa.outboundConfigured;
  }
  if (provider === "baileys_whatsapp") {
    return isBaileysReady();
  }
  return false;
}

function hashRecipient(provider, senderId) {
  if (typeof senderId !== "string" || !senderId.trim()) {
    return null;
  }
  return crypto
    .createHash("sha256")
    .update(`${provider}:${senderId.trim()}`, "utf8")
    .digest("hex");
}

export function sanitizeWebhookDeliveryRecord(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    provider: row.provider,
    external_message_id: row.external_message_id,
    channel: row.channel,
    recipient_hash: row.recipient_hash,
    detected_intent: row.detected_intent,
    ai_source: row.ai_source,
    has_reply_text: Boolean(row.reply_text),
    processing_status: row.processing_status,
    delivery_status: row.delivery_status,
    failure_kind: row.failure_kind,
    outbound_message_id: row.outbound_message_id,
    ...(row.provider === "360dialog" && {
      provider_status: row.provider_status ?? null,
      provider_status_at: row.provider_status_at ?? null,
    }),
    attempt_count: Number(row.attempt_count ?? 0),
    last_http_status: row.last_http_status,
    last_error_code: row.last_error_code,
    last_error_message: row.last_error_message,
    last_attempt_at: row.last_attempt_at,
    processing_started_at: row.processing_started_at,
    processing_lease_expires_at: row.processing_lease_expires_at,
    delivery_started_at: row.delivery_started_at,
    delivery_lease_expires_at: row.delivery_lease_expires_at,
    sent_at: row.sent_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function buildDuplicateDeliveryView(row) {
  if (row.delivery_status === "sent") {
    return {
      sent: true,
      status: "sent",
      delivery_mode: "whatsapp_cloud_api",
      outbound_message_id: row.outbound_message_id,
    };
  }
  if (row.delivery_status === "unknown") {
    return {
      sent: false,
      status: "unknown",
      failure_kind: row.failure_kind || "ambiguous_timeout",
      delivery_mode: "whatsapp_cloud_api",
      reason: row.last_error_code || "EXTERNAL_TIMEOUT",
    };
  }
  if (row.delivery_status === "failed") {
    return {
      sent: false,
      status: "failed",
      failure_kind: row.failure_kind || "definitive",
      delivery_mode: "whatsapp_cloud_api",
      http_status: row.last_http_status,
      reason: row.last_error_code || "delivery_failed",
    };
  }
  const outboundConfigured = isProviderOutboundConfigured(row.provider);
  return {
    sent: false,
    status: row.delivery_status,
    delivery_mode: outboundConfigured ? "whatsapp_cloud_api" : "simulator",
    reason: row.last_error_code || "duplicate_message",
  };
}

export async function beginOrInspectWebhookDelivery({
  provider,
  externalMessageId,
  channel,
  senderId,
  dbPool = pool,
}) {
  if (typeof externalMessageId !== "string" || !externalMessageId.trim()) {
    return { action: "process_ai", untracked: true, record: null };
  }

  const normalizedId = externalMessageId.trim();
  const recipientHash = hashRecipient(provider, senderId);
  const outboundConfigured = isProviderOutboundConfigured(provider);
  const recipientRef = outboundConfigured && typeof senderId === "string" && senderId.trim()
    ? senderId.trim()
    : null;
  const processingLeaseMs = getProcessingLeaseDurationMs();
  const deliveryLeaseMs = getDeliveryLeaseDurationMs();
  const processingClaimToken = crypto.randomUUID();

  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");

    const inserted = await client.query(
      `INSERT INTO webhook_deliveries (
        provider, external_message_id, channel, recipient_hash, recipient_ref,
        processing_status, delivery_status, processing_started_at, processing_lease_expires_at,
        processing_claim_token
      ) VALUES ($1, $2, $3, $4, $5, 'processing', 'processing', NOW(), NOW() + ($6 * INTERVAL '1 millisecond'), $7)
      ON CONFLICT (provider, external_message_id) DO NOTHING
      RETURNING *`,
      [provider, normalizedId, channel, recipientHash, recipientRef, processingLeaseMs, processingClaimToken],
    );

    if (inserted.rowCount > 0) {
      await client.query("COMMIT");
      return { action: "process_ai", untracked: false, record: inserted.rows[0] };
    }

    const existingRes = await client.query(
      `SELECT *
       FROM webhook_deliveries
       WHERE provider = $1 AND external_message_id = $2
       FOR UPDATE`,
      [provider, normalizedId],
    );
    const existing = existingRes.rows[0];
    // A repeated message ID cannot authorize delivery to another JID.
    if (provider === "baileys_whatsapp" && existing.recipient_hash !== recipientHash) {
      await client.query("COMMIT");
      return { action: "ignore", reason: "recipient_mismatch" };
    }
    // Sandbox replay must never spend another request, even after failure.
    if (provider === "360dialog" && existing.processing_status !== "processing") {
      await client.query("COMMIT");
      return { action: "ignore", reason: "duplicate_message", record: existing };
    }

    if (existing.processing_status === "processing") {
      const reclaimed = await client.query(
        `UPDATE webhook_deliveries
         SET processing_started_at = NOW(),
             processing_lease_expires_at = NOW() + ($3 * INTERVAL '1 millisecond'),
           processing_claim_token = $4,
             delivery_status = 'processing',
             recipient_ref = COALESCE($2, recipient_ref),
             failure_kind = NULL,
             last_error_code = NULL,
             last_error_message = NULL
         WHERE id = $1
           AND reply_text IS NULL
           AND (processing_lease_expires_at IS NULL OR processing_lease_expires_at <= NOW())
         RETURNING *`,
        [existing.id, recipientRef, processingLeaseMs, processingClaimToken],
      );
      if (reclaimed.rowCount > 0) {
        await client.query("COMMIT");
        return { action: "process_ai", untracked: false, record: reclaimed.rows[0] };
      }
      await client.query("COMMIT");
      return {
        action: "ignore",
        reason: "already_processing",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    if (existing.processing_status === "failed") {
      const reclaimed = await client.query(
        `UPDATE webhook_deliveries
         SET processing_status = 'processing',
             delivery_status = 'processing',
             recipient_ref = COALESCE($2, recipient_ref),
           processing_started_at = NOW(),
           processing_lease_expires_at = NOW() + ($3 * INTERVAL '1 millisecond'),
           processing_claim_token = $4,
           delivery_started_at = NULL,
           delivery_lease_expires_at = NULL,
           delivery_claim_token = NULL,
           failure_kind = NULL,
             last_error_code = NULL,
             last_error_message = NULL
         WHERE id = $1
         RETURNING *`,
        [existing.id, recipientRef, processingLeaseMs, processingClaimToken],
      );
      await client.query("COMMIT");
      return { action: "process_ai", untracked: false, record: reclaimed.rows[0] };
    }

    // processing_status === 'ready' (AI reply already stored)
    if (existing.delivery_status === "sent") {
      await client.query("COMMIT");
      return {
        action: "ignore",
        reason: "already_sent",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    if (existing.delivery_status === "processing") {
      const markedUnknown = await client.query(
        `UPDATE webhook_deliveries
         SET delivery_status = 'unknown',
             failure_kind = 'ambiguous_timeout',
             last_error_code = 'DELIVERY_LEASE_EXPIRED',
             last_error_message = 'Lease pengiriman kedaluwarsa; penerimaan oleh provider tidak dapat dipastikan.',
             delivery_started_at = NULL,
             delivery_lease_expires_at = NULL
         WHERE id = $1
           AND processing_status = 'ready'
           AND reply_text IS NOT NULL
           AND (delivery_lease_expires_at IS NULL OR delivery_lease_expires_at <= NOW())
         RETURNING *`,
        [existing.id],
      );
      await client.query("COMMIT");
      if (markedUnknown.rowCount > 0) {
        return {
          action: "ignore",
          reason: "delivery_status_unknown",
          record: markedUnknown.rows[0],
          delivery: buildDuplicateDeliveryView(markedUnknown.rows[0]),
        };
      }
      return {
        action: "ignore",
        reason: "already_processing",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    if (existing.delivery_status === "unknown") {
      await client.query("COMMIT");
      return {
        action: "ignore",
        reason: "delivery_status_unknown",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    if (existing.delivery_status === "failed") {
      await client.query("COMMIT");
      return {
        action: "ignore",
        reason: "delivery_failed_definitively",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    // delivery_status === 'pending'
    if (provider === "baileys_whatsapp" && Date.now() - new Date(existing.created_at).getTime() > 300000) {
      await client.query("COMMIT");
      return { action: "ignore", reason: "expired" };
    }
    if (!outboundConfigured) {
      await client.query("COMMIT");
      return {
        action: "ignore",
        reason: "duplicate_message",
        record: existing,
        delivery: buildDuplicateDeliveryView(existing),
      };
    }

    const claimedForRetry = await client.query(
      `UPDATE webhook_deliveries
       SET delivery_status = 'processing',
           recipient_ref = COALESCE($2, recipient_ref),
           delivery_started_at = NOW(),
           delivery_lease_expires_at = NOW() + ($3 * INTERVAL '1 millisecond'),
           delivery_claim_token = $4
       WHERE id = $1
       RETURNING *`,
      [existing.id, recipientRef, deliveryLeaseMs, crypto.randomUUID()],
    );
    await client.query("COMMIT");
    return {
      action: "retry_delivery",
      untracked: false,
      record: claimedForRetry.rows[0],
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function saveWebhookAiResult({
  deliveryId,
  provider,
  detectedIntent,
  aiSource,
  replyText,
  processingClaimToken,
  dbPool = pool,
}) {
  if (!deliveryId) return null;
  const outboundConfigured = isProviderOutboundConfigured(provider);
  const nextDeliveryStatus = outboundConfigured ? "processing" : "pending";
  const reasonCode = outboundConfigured ? null : "whatsapp_credentials_not_configured";
  const deliveryLeaseMs = getDeliveryLeaseDurationMs();

  const { rows } = await dbPool.query(
    `UPDATE webhook_deliveries
     SET processing_status = 'ready',
         detected_intent = $2,
         ai_source = $3,
         reply_text = $4,
         delivery_status = $5::varchar,
         last_error_code = $6,
         processing_started_at = NULL,
         processing_lease_expires_at = NULL,
         processing_claim_token = NULL,
         delivery_started_at = CASE WHEN $5::text = 'processing' THEN NOW() ELSE NULL END,
         delivery_lease_expires_at = CASE
           WHEN $5::text = 'processing' THEN NOW() + ($7 * INTERVAL '1 millisecond')
           ELSE NULL
         END,
         delivery_claim_token = CASE WHEN $5::text = 'processing' THEN $8::uuid ELSE NULL END
     WHERE id = $1
       AND processing_status = 'processing'
       AND processing_claim_token = $9
     RETURNING *`,
    [
      deliveryId,
      detectedIntent,
      aiSource,
      replyText,
      nextDeliveryStatus,
      reasonCode,
      deliveryLeaseMs,
      crypto.randomUUID(),
      processingClaimToken,
    ],
  );
  return rows[0] || null;
}

export async function markWebhookProcessingFailed({
  deliveryId,
  errorCode,
  errorMessage,
  processingClaimToken,
  dbPool = pool,
}) {
  if (!deliveryId) return null;
  const { rows } = await dbPool.query(
    `UPDATE webhook_deliveries
     SET processing_status = 'failed',
         delivery_status = 'failed',
         failure_kind = 'definitive',
         last_error_code = $2,
         last_error_message = $3,
         processing_started_at = NULL,
         processing_lease_expires_at = NULL,
         processing_claim_token = NULL,
         delivery_started_at = NULL,
         delivery_lease_expires_at = NULL,
         delivery_claim_token = NULL
     WHERE id = $1
       AND processing_status = 'processing'
       AND processing_claim_token = $4
     RETURNING *`,
    [
      deliveryId,
      errorCode || "processing_failed",
      sanitizeProviderErrorMessage(errorMessage),
      processingClaimToken,
    ],
  );
  return rows[0] || null;
}

export async function recordWebhookDeliveryAttempt({
  deliveryId,
  deliveryResult,
  deliveryClaimToken,
  dbPool = pool,
}) {
  if (!deliveryId) return null;
  if (deliveryResult.sent) {
    const { rows } = await dbPool.query(
      `UPDATE webhook_deliveries
       SET delivery_status = 'sent',
           failure_kind = NULL,
           outbound_message_id = $2,
           attempt_count = attempt_count + 1,
           last_http_status = $3,
           last_error_code = NULL,
           last_error_message = NULL,
           last_attempt_at = NOW(),
           sent_at = NOW(),
           recipient_ref = NULL,
           delivery_started_at = NULL,
           delivery_lease_expires_at = NULL,
           delivery_claim_token = NULL
       WHERE id = $1
         AND delivery_status = 'processing'
         AND delivery_claim_token = $4
       RETURNING *`,
      [
        deliveryId,
        deliveryResult.outbound_message_id || null,
        deliveryResult.http_status ?? null,
        deliveryClaimToken,
      ],
    );
    return rows[0] || null;
  }

  const { rows } = await dbPool.query(
    `UPDATE webhook_deliveries
     SET delivery_status = $2,
         failure_kind = $3,
         attempt_count = attempt_count + 1,
         last_http_status = $4,
         last_error_code = $5,
         last_error_message = $6,
         last_attempt_at = NOW(),
         delivery_started_at = NULL,
         delivery_lease_expires_at = NULL,
         delivery_claim_token = NULL
     WHERE id = $1
       AND delivery_status = 'processing'
       AND delivery_claim_token = $7
     RETURNING *`,
    [
      deliveryId,
      deliveryResult.status || "pending",
      deliveryResult.failure_kind || null,
      deliveryResult.http_status ?? null,
      deliveryResult.reason || null,
      sanitizeProviderErrorMessage(deliveryResult.error_message),
      deliveryClaimToken,
    ],
  );
  return rows[0] || null;
}

const deliveryView = `SELECT d.*, r.provider_status, r.provider_status_at
  FROM webhook_deliveries d LEFT JOIN d360_receipts r
  ON d.provider = '360dialog' AND d.outbound_message_id = r.message_id`;

export async function listWebhookDeliveries({ status, limit = 50, dbPool = pool } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  if (status) {
    const { rows } = await dbPool.query(
      `${deliveryView}
       WHERE delivery_status = $1
       ORDER BY updated_at DESC, id DESC
       LIMIT $2`,
      [status, safeLimit],
    );
    return rows.map(sanitizeWebhookDeliveryRecord);
  }

  const { rows } = await dbPool.query(
    `${deliveryView}
     ORDER BY updated_at DESC, id DESC
     LIMIT $1`,
    [safeLimit],
  );
  return rows.map(sanitizeWebhookDeliveryRecord);
}

export async function getWebhookDeliveryById(id, dbPool = pool) {
  const { rows } = await dbPool.query(
    `${deliveryView} WHERE id = $1`,
    [id],
  );
  return rows[0] ? sanitizeWebhookDeliveryRecord(rows[0]) : null;
}

export async function retryWebhookDeliveryById({
  id,
  confirmUnknownRetry = false,
  forceRetry = false,
  dbPool = pool,
}) {
  const client = await dbPool.connect();
  let claimedRow;
  const deliveryLeaseMs = getDeliveryLeaseDurationMs();
  const deliveryClaimToken = crypto.randomUUID();

  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT * FROM webhook_deliveries WHERE id = $1 FOR UPDATE",
      [id],
    );
    const row = rows[0];
    if (!row) {
      await client.query("COMMIT");
      return { status: 404, error: "Data delivery webhook tidak ditemukan." };
    }

    if (row.provider === "360dialog") {
      await client.query("COMMIT");
      return { status: 409, error: "Sandbox tidak mengizinkan pengiriman ulang." };
    }
    if (row.delivery_status === "sent") {
      await client.query("COMMIT");
      return {
        status: 409,
        error: "Balasan sudah berhasil dikirim sebelumnya dan tidak dikirim ulang.",
      };
    }

    if (row.delivery_status === "processing") {
      await client.query("COMMIT");
      return { status: 409, error: "Pengiriman sedang diproses." };
    }

    if (row.processing_status !== "ready" || !row.reply_text) {
      await client.query("COMMIT");
      return { status: 409, error: "Balasan AI belum tersedia untuk dikirim ulang." };
    }

    if (row.delivery_status === "unknown" && !confirmUnknownRetry) {
      await client.query("COMMIT");
      return {
        status: 409,
        error:
          "Status pengiriman sebelumnya unknown (timeout). Sertakan confirm_unknown_retry: true hanya setelah memastikan pesan belum diterima pelanggan.",
      };
    }

    if (row.delivery_status === "failed" && !forceRetry) {
      await client.query("COMMIT");
      return {
        status: 409,
        error:
          "Pengiriman sebelumnya gagal secara definitif. Sertakan force_retry: true untuk mencoba ulang secara manual setelah memperbaiki konfigurasi.",
      };
    }

    if (!isProviderOutboundConfigured(row.provider)) {
      await client.query("COMMIT");
      return {
        status: 503,
        error: `Kredensial outbound untuk ${row.provider} belum dikonfigurasi pada server.`,
      };
    }

    if (!row.recipient_ref) {
      await client.query("COMMIT");
      return {
        status: 409,
        error: "Tujuan pengiriman tidak tersedia pada catatan delivery ini.",
      };
    }

    const updated = await client.query(
      `UPDATE webhook_deliveries
         SET delivery_status = 'processing',
           delivery_started_at = NOW(),
           delivery_lease_expires_at = NOW() + ($2 * INTERVAL '1 millisecond'),
           delivery_claim_token = $3
       WHERE id = $1
       RETURNING *`,
        [row.id, deliveryLeaseMs, deliveryClaimToken],
    );
    claimedRow = updated.rows[0];
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const deliveryResult = await dispatchWhatsappReply({
    provider: claimedRow.provider,
    to: claimedRow.recipient_ref,
    text: claimedRow.reply_text,
  });

  const persisted = await recordWebhookDeliveryAttempt({
    deliveryId: claimedRow.id,
    deliveryResult,
    deliveryClaimToken: claimedRow.delivery_claim_token,
    dbPool,
  });

  return {
    status: 200,
    delivery: deliveryResult,
    record: sanitizeWebhookDeliveryRecord(persisted),
  };
}

export async function recoverStaleWebhookDeliveries({
  limit = 50,
  dbPool = pool,
} = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const client = await dbPool.connect();
  const summary = {
    inspected: 0,
    released_processing: 0,
    marked_unknown: 0,
    ignored: 0,
  };

  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT *
       FROM webhook_deliveries
       WHERE (
         processing_status = 'processing'
         AND reply_text IS NULL
         AND (processing_lease_expires_at IS NULL OR processing_lease_expires_at <= NOW())
       ) OR (
         processing_status = 'ready'
         AND delivery_status = 'processing'
         AND reply_text IS NOT NULL
         AND (delivery_lease_expires_at IS NULL OR delivery_lease_expires_at <= NOW())
       )
       ORDER BY id ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [safeLimit],
    );

    summary.inspected = rows.length;
    for (const row of rows) {
      if (row.processing_status === "processing" && !row.reply_text) {
        await client.query(
          `UPDATE webhook_deliveries
           SET processing_status = 'failed',
               delivery_status = 'failed',
               failure_kind = 'temporary',
               last_error_code = 'PROCESSING_LEASE_EXPIRED',
               last_error_message = 'Lease pemrosesan AI kedaluwarsa sebelum balasan tersimpan.',
               processing_started_at = NULL,
               processing_lease_expires_at = NULL,
               processing_claim_token = NULL,
               delivery_started_at = NULL,
               delivery_lease_expires_at = NULL,
               delivery_claim_token = NULL
           WHERE id = $1`,
          [row.id],
        );
        summary.released_processing += 1;
      } else if (row.processing_status === "ready" && row.delivery_status === "processing") {
        await client.query(
          `UPDATE webhook_deliveries
           SET delivery_status = 'unknown',
               failure_kind = 'ambiguous_timeout',
               last_error_code = 'DELIVERY_LEASE_EXPIRED',
               last_error_message = 'Lease pengiriman kedaluwarsa; penerimaan Meta tidak dapat dipastikan.',
               delivery_started_at = NULL,
               delivery_lease_expires_at = NULL,
               delivery_claim_token = NULL
           WHERE id = $1`,
          [row.id],
        );
        summary.marked_unknown += 1;
      } else {
        summary.ignored += 1;
      }
    }
    await client.query("COMMIT");
    return summary;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function purgeExpiredWebhookDeliveries({
  retentionDays = 30,
  dbPool = pool,
} = {}) {
  const days = Math.max(1, Math.floor(Number(retentionDays) || 30));
  const { rowCount } = await dbPool.query(
    `DELETE FROM webhook_deliveries
     WHERE delivery_status <> 'processing'
       AND created_at < NOW() - make_interval(days => $1)`,
    [days],
  );
  return { deletedCount: rowCount };
}
