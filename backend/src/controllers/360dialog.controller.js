import { randomUUID, createHash } from "node:crypto";
import { pool } from "../config/database.js";
import {
  beginOrInspectWebhookDelivery, saveWebhookAiResult, markWebhookProcessingFailed,
  requestChatbotRespond, recordWebhookDeliveryAttempt, timingSafeStringEqual,
  getChatbotSettingsState, fetchActiveProductsReadOnly, buildBackendEmergencyFallbackReply, getAiServiceConfig,
} from "../services/chatbot.service.js";
import {
  callbackLifetime, callbackProof, sandboxAiAllowed, sandboxConfig, sendSandboxText, d360Log,
} from "../services/360dialog.service.js";

const provider = "360dialog";
const channel = "whatsapp_360dialog";
const array = value => Array.isArray(value) ? value : [];
const validId = id => typeof id === "string" && /^[^\s\x00-\x1f]{1,255}$/.test(id);
const statuses = ["sent", "failed", "delivered", "read"];

export function authorizeSandbox(req, res, next) {
  const c = sandboxConfig();
  const id = randomUUID();
  d360Log("d360.webhook_received", id);
  let authorized = false;
  if (c.staging) {
    const { expires, proof } = req.query;
    const now = Math.floor(Date.now() / 1000);
    authorized = typeof expires === "string" && /^\d{10}$/.test(expires) &&
      Number(expires) > now && Number(expires) <= now + callbackLifetime &&
      timingSafeStringEqual(proof, callbackProof(c.token, expires));
  } else {
    authorized = timingSafeStringEqual(req.get("x-d360-webhook-token"), c.token);
  }
  const status = !c.configured ? 404 : !authorized
    ? 401 : !req.is("application/json") ? 415 : 0;
  if (status) {
    d360Log("d360.webhook_rejected", id, { http_status: status });
    return res.sendStatus(status);
  }
  res.locals.correlation = id;
  next();
}

export function parseSandbox(body, c) {
  if (!Array.isArray(body?.entry) || !body.entry.length ||
      (body.object !== undefined && body.object !== "whatsapp_business_account")) return null;
  const events = [];
  let recognized = false;
  for (const entry of body.entry) {
    for (const change of array(entry?.changes)) {
      if (change?.field !== "messages") continue;
      const value = change.value;
      if (Array.isArray(value?.messages) || Array.isArray(value?.statuses)) recognized = true;
      for (const s of array(value?.statuses)) {
        const recipient = c.type === "phone" ? s?.recipient_id : s?.recipient_user_id;
        if (recipient === c.recipient && validId(s.id) && statuses.includes(s.status) &&
            /^\d{1,11}$/.test(String(s.timestamp))) {
          events.push({ id: s.id, status: s.status, timestamp: Number(s.timestamp) });
        }
      }
      for (const m of array(value?.messages)) {
        const sender = c.type === "phone" ? m?.from : m?.from_user_id;
        if (sender === c.recipient && validId(m.id) && m.type === "text" &&
            typeof m.text?.body === "string" && m.text.body.trim() && m.text.body.length <= 2000) {
          events.push({ id: m.id, sender, text: m.text.body.trim() });
        }
      }
    }
  }
  return recognized ? events : null;
}

async function receipt(event, correlation) {
  // A status can arrive while the outbound HTTP response is still in flight.
  const saved = await pool.query(
    `INSERT INTO d360_receipts (message_id, provider_status, provider_status_at)
     SELECT $1::varchar, $2::text, to_timestamp($3) WHERE EXISTS (
       SELECT 1 FROM webhook_deliveries WHERE provider='360dialog' AND
         (outbound_message_id=$1 OR (delivery_status='processing' AND delivery_claim_token IS NOT NULL)))
     ON CONFLICT (message_id) DO UPDATE SET
       provider_status=EXCLUDED.provider_status, provider_status_at=EXCLUDED.provider_status_at
     WHERE array_position($4::text[], EXCLUDED.provider_status) >
           array_position($4::text[], d360_receipts.provider_status)`,
    [event.id, event.status, event.timestamp, statuses]);
  if (saved.rowCount) d360Log("d360.delivery_status_updated", correlation, { status: event.status });
}

async function processText(event, correlation) {
  const claim = await beginOrInspectWebhookDelivery({
    provider, channel, externalMessageId: event.id, senderId: event.sender,
  });
  if (claim.action !== "process_ai") return d360Log("d360.duplicate_message", correlation);
  const { id: deliveryId, processing_claim_token: processingClaimToken } = claim.record;
  d360Log("d360.message_accepted", correlation, { deliveryId });
  const started = Date.now();
  d360Log("chatbot.ai_started", correlation);
  let data;
  try {
    if (!sandboxAiAllowed(getAiServiceConfig().baseUrl, sandboxConfig().staging)) throw new Error("ai_origin_rejected");
    const settings = await getChatbotSettingsState();
    const products = await fetchActiveProductsReadOnly();
    const result = await requestChatbotRespond({
      message: event.text, channel, products, useGenerative: false, rejectRedirects: true,
      senderId: createHash("sha256").update(provider + ":" + event.sender).digest("hex"),
      autoReplyStockEnabled: settings.auto_reply_stock_enabled,
    });
    data = result.data;
    if (typeof data?.reply !== "string" || !data.reply.trim() || data.reply.length > 4096) {
      throw new Error("invalid_reply");
    }
    d360Log(result.degraded ? "chatbot.ai_failed" : "chatbot.ai_completed", correlation,
      { duration_ms: Date.now() - started, fallback: result.degraded, catalog: "postgres_readonly" });
  } catch {
    d360Log("chatbot.ai_failed", correlation, { duration_ms: Date.now() - started, fallback: true });
    data = { intent: "lainnya", source: "backend_fallback", reply: buildBackendEmergencyFallbackReply() };
  }
  let row;
  try {
    row = await saveWebhookAiResult({ deliveryId, provider, processingClaimToken,
      detectedIntent: String(data.intent || "lainnya").slice(0, 32),
      aiSource: String(data.source || "unknown").slice(0, 32), replyText: data.reply });
  } catch (error) {
    await markWebhookProcessingFailed({ deliveryId, processingClaimToken,
      errorCode: "storage_error", errorMessage: "Gagal menyimpan hasil." });
    throw error;
  }
  if (!row?.delivery_claim_token) return d360Log("d360.message_ignored", correlation);
  const deliveryResult = await sendSandboxText({ to: event.sender, text: data.reply, correlation });
  await recordWebhookDeliveryAttempt({ deliveryId, deliveryResult, deliveryClaimToken: row.delivery_claim_token });
}

export async function receiveSandbox(req, res) {
  const c = sandboxConfig();
  const correlation = res.locals.correlation;
  const events = parseSandbox(req.body, c);
  if (!events || events.length > 50) {
    d360Log("d360.webhook_rejected", correlation, { http_status: 400 });
    return res.sendStatus(400);
  }
  if (!events.length) d360Log("d360.message_ignored", correlation);
  let failed = false;
  for (const event of events) {
    try {
      if (event.status) await receipt(event, correlation);
      else if (sandboxConfig().allowed) await processText(event, correlation);
      else d360Log("d360.message_ignored", correlation, { reason: "outbound_disabled" });
    } catch {
      failed = true;
      d360Log("d360.webhook_rejected", correlation, { http_status: 503, reason: "storage_error" });
    }
  }
  return res.sendStatus(failed ? 503 : 200);
}
