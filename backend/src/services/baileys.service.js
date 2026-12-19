import { baileysPool } from "../config/database.js";
import { acquireOwner, postgresAuth, trackAuth } from "./baileys-auth.js";
import { createInbox } from "./baileys-queue.js";
import { createRequire } from "node:module";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import makeWASocket, {
  DisconnectReason,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  makeCacheableSignalKeyStore,
  normalizeMessageContent,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import {
  beginOrInspectWebhookDelivery,
  getWhatsappConfig,
  markWebhookProcessingFailed,
  recordWebhookDeliveryAttempt,
  requestChatbotRespond,
  saveWebhookAiResult,
} from "./chatbot.service.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DEFAULT_SESSION_DIR = path.resolve(REPO_ROOT, ".whatsapp-session");
const BACKOFF_INITIAL_MS = 3_000;
const BACKOFF_MAX_MS = 60_000;
const MAX_REPLY_LENGTH = 2000;

const version = createRequire(import.meta.url)("@whiskeysockets/baileys/package.json").version;
let flight, owner, ending;
const inbox = createInbox();
const stats = { received: 0, attempts: 0, dropped: 0 };
export function baileysDiagnostics() {
  return { ...getBaileysConnectionStatus(), ...stats, queue: inbox.depth, socket: runtime.activeSocketId,
    boot, pid: process.pid, node: process.version, version };
}
function safeLogger(socket) {
  const level = process.env.WHATSAPP_BAILEYS_LOG_LEVEL || "warn";
  return pino({ level: ["silent","error","warn","info","debug","trace"].includes(level) ? level : "warn",
    hooks: { logMethod(_args, _method, severity) { trace("library", socket, { severity }); } } });
}

const runtime = {
  sock: null,
  starting: false,
  shuttingDown: false,
  reconnectTimer: null,
  reconnectAttempts: 0,
  status: "idle", // idle | connecting | awaiting_qr | open | reconnecting | logged_out | conflict | stopped
  connectedAt: null,
  lastDisconnectCode: null,
  lastDisconnectAt: null,
  lastError: null,
  qrPending: false,
  activeSocketId: 0,
  replyTimestamps: [],
  credentialWriter: null,
};

export function createCredentialWriter(saveCreds, onError) {
  let pending = Promise.resolve();
  let lastError = null;
  return {
    save() {
      pending = pending.then(() => saveCreds()).then(() => {
        lastError = null;
      }).catch(error => {
        lastError = error;
        onError(error);
      });
      return pending;
    },
    async flush() {
      let current;
      do {
        current = pending;
        await current;
      } while (current !== pending);
      if (lastError) throw lastError;
    },
  };
}

const boot = randomUUID();
function trace(event, socket, fields = {}) {
  console.info(JSON.stringify({ service: "baileys", version, deployment: process.env.RAILWAY_DEPLOYMENT_ID || null, boot, pid: process.pid,
    time: new Date().toISOString(), socket, event, ...fields }));
}

export function disconnectDiagnostic(error) {
  // Never serialize error.message/data wholesale: they can contain auth material.
  const data = error?.data?.attrs ?? error?.data ?? {};
  // stream:error stores the reason in a child node's tag / attrs.type.
  // CB:failure instead supplies a flat attrs object with reason / location.
  const reasons = ["conflict", "replaced", "device_removed", "logged_out", "401", "516"];
  const reason = [data.type, data.reason, data.code, error?.data?.tag].find(value => reasons.includes(value)) ?? "unknown";
  const location = ["cco", "cln", "frc", "na"].includes(data.location) ? data.location : "unknown";
  return { reason, location };
}

function parsePositiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function getBaileysRuntimeConfig() {
  const wa = getWhatsappConfig();
  const rawDir = (process.env.WHATSAPP_SESSION_DIR || "").trim();
  const sessionDir = rawDir
    ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..", rawDir)
    : DEFAULT_SESSION_DIR;

  const isProd = process.env.NODE_ENV === "production";
  const pairingRaw = (process.env.WHATSAPP_PAIRING || "").trim().toLowerCase();
  const railway = Boolean(process.env.RAILWAY_SERVICE_ID || process.env.RAILWAY_ENVIRONMENT_ID ||
    process.env.RAILWAY_DEPLOYMENT_ID || process.env.RAILWAY_VOLUME_MOUNT_PATH);
  // Production pairing requires an explicit opt-in by the operator.
  const pairingEnabled = pairingRaw
    ? ["true", "1", "yes", "on"].includes(pairingRaw)
    : !isProd && !railway;

  const receiveRaw = (process.env.WHATSAPP_RECEIVE_ENABLED || "").trim().toLowerCase();
  const receiveEnabled = receiveRaw
    ? ["true", "1", "yes", "on"].includes(receiveRaw)
    : true;
  const pairingPhone = (process.env.WHATSAPP_PAIRING_PHONE || "").trim();

  return {
    enabled: wa.provider === "baileys",
    provider: wa.provider,
    sessionDir,
    railway,
    pairingEnabled,
    pairingPhone,
    pairingPhoneValid: !pairingPhone || /^[1-9][0-9]{6,14}$/.test(pairingPhone),
    receiveEnabled,
    maxMessageAgeSeconds: parsePositiveInt(process.env.WHATSAPP_BAILEYS_MAX_MSG_AGE_SEC, 300),
    maxRepliesPerMinute: parsePositiveInt(process.env.WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN, 10),
  };
}

export function createPairingHandler({ sock, state, config, isCurrent, log = console.log, warn = console.warn, renderQr = qrcode.generate }) {
  let requesting = false;
  let requested = false;
  let invalidReported = false;
  return async ({ qr, connection }) => {
    if (!qr || connection === "close" || !isCurrent() || state.creds.registered || !config.pairingEnabled) return;
    if (!config.pairingPhoneValid) {
      if (!invalidReported) warn("[Baileys] WHATSAPP_PAIRING_PHONE tidak valid. Gunakan 7–15 digit internasional, tanpa +, spasi, atau awalan 0.");
      invalidReported = true;
      return;
    }
    if (!config.pairingPhone) {
      log("[Baileys] Scan QR berikut di WhatsApp > Perangkat tertaut:");
      renderQr(qr, { small: true });
      return;
    }
    if (requesting || requested) return;
    requesting = true;
    try {
      const code = await sock.requestPairingCode(config.pairingPhone);
      requested = true;
      if (isCurrent() && !state.creds.registered) log("[Baileys] Kode pairing WhatsApp: " + String(code).replace(/[\r\n]/g, ""));
    } catch {
      // Do not log the provider error: it may contain the phone or pairing material.
      if (isCurrent()) warn("[Baileys] Permintaan kode pairing gagal. Akan dicoba lagi pada event pairing berikutnya.");
    } finally {
      requesting = false;
    }
  };
}

export function getBaileysConnectionStatus() {
  const config = getBaileysRuntimeConfig();
  return {
    provider: config.provider,
    enabled: config.enabled,
    status: config.enabled ? runtime.status : "disabled",
    connected: isBaileysReady(),
    qr_pending: runtime.qrPending,
    pairing_enabled: config.pairingEnabled,
    receive_enabled: config.receiveEnabled,
    reconnect_attempts: runtime.reconnectAttempts,
    connected_at: runtime.connectedAt,
    last_disconnect_code: runtime.lastDisconnectCode,
    last_disconnect_at: runtime.lastDisconnectAt,
    last_error: runtime.lastError,
  };
}

export function isBaileysReady() {
  return getBaileysRuntimeConfig().enabled && !runtime.shuttingDown && runtime.status === "open" && Boolean(runtime.sock);
}

export function extractIncomingBaileysMessage(msg, { nowSeconds = Math.floor(Date.now() / 1000), maxAgeSeconds = 300 } = {}) {
  if (!msg || typeof msg !== "object" || !msg.key) {
    return { accept: false, reason: "invalid_message" };
  }

  const remoteJid = msg.key.remoteJid;
  if (typeof remoteJid !== "string" || !remoteJid.trim()) {
    return { accept: false, reason: "missing_remote_jid" };
  }

  if (msg.key.fromMe) {
    return { accept: false, reason: "from_me" };
  }

  if (isJidStatusBroadcast(remoteJid) || remoteJid === "status@broadcast") {
    return { accept: false, reason: "status_broadcast" };
  }

  if (isJidBroadcast(remoteJid)) {
    return { accept: false, reason: "broadcast" };
  }

  if (isJidGroup(remoteJid)) {
    return { accept: false, reason: "group" };
  }

  if (isJidNewsletter(remoteJid)) {
    return { accept: false, reason: "newsletter" };
  }

  if (msg.broadcast || msg.isGroupStatus) {
    return { accept: false, reason: "broadcast_or_group_status" };
  }

  if (msg.messageStubType) {
    return { accept: false, reason: "protocol_stub" };
  }

  if (!/^[0-9]+(?::[0-9]+)?@(lid|s\.whatsapp\.net)$/.test(remoteJid)) return { accept: false, reason: "unsupported_jid" };
  const messageId = typeof msg.key.id === "string" ? msg.key.id.trim() : "";
  if (!messageId) {
    return { accept: false, reason: "missing_message_id" };
  }

  const rawTs = msg.messageTimestamp;
  const ts = typeof rawTs === "number"
    ? rawTs
    : typeof rawTs === "object" && rawTs !== null && typeof rawTs.toNumber === "function"
      ? rawTs.toNumber()
      : Number(rawTs);
  if (!Number.isFinite(ts) || ts <= 0 || ts > nowSeconds + 60 || (nowSeconds - ts) > maxAgeSeconds) {
    return { accept: false, reason: "stale_or_missing_timestamp" };
  }

  const content = normalizeMessageContent(msg.message);
  if (!content) {
    return { accept: false, reason: "empty_content" };
  }

  const body = content.conversation ?? content.extendedTextMessage?.text;
  const text = typeof body === "string" ? body.trim() : "";

  if (!text) {
    return { accept: false, reason: "non_text_or_empty" };
  }

  if (text.length > MAX_REPLY_LENGTH) {
    return { accept: false, reason: "message_too_long" };
  }

  return {
    accept: true,
    provider: "baileys_whatsapp",
    channel: "whatsapp_baileys",
    senderId: remoteJid,
    messageId,
    text,
  };
}

function consumeOutboundRateLimit(maxPerMinute, to) {
  const now = Date.now();
  const cutoff = now - 60_000;
  runtime.replyTimestamps = runtime.replyTimestamps.filter(entry => entry.ts > cutoff);
  const perSender = parsePositiveInt(process.env.WHATSAPP_BAILEYS_PER_RECIPIENT, 6);
  if (runtime.replyTimestamps.length >= maxPerMinute ||
      runtime.replyTimestamps.filter(entry => entry.to === to).length >= perSender) {
    return false;
  }
  runtime.replyTimestamps.push({ ts: now, to });
  return true;
}

const outbound = createInbox(16, 1);
export async function sendBaileysTextReply(options = {}) {
  const sock = options.sock === undefined ? runtime.sock : options.sock;
  const expires = Date.now() + 30000;
  return outbound.add("send", () => deliver({ expires, ...options, sock })) ?? { sent: false, status: "pending", failure_kind: "temporary", reason: "queue_full", delivery_mode: "baileys" };
}

async function deliver({ to, text, sock = runtime.sock, correlation, expires = Infinity } = {}) {
  const config = getBaileysRuntimeConfig();
  if (!config.enabled) {
    return {
      sent: false,
      status: "failed",
      failure_kind: "definitive",
      delivery_mode: "baileys",
      reason: "baileys_provider_disabled",
      error_message: "Provider aktif bukan Baileys.",
    };
  }

  if (Date.now() > expires || runtime.shuttingDown || !sock || sock !== runtime.sock || runtime.status !== "open") {
    return {
      sent: false,
      status: "pending",
      failure_kind: "temporary",
      delivery_mode: "baileys",
      reason: "baileys_not_connected",
      error_message: "Koneksi WhatsApp Baileys belum terhubung.",
    };
  }

  if (!consumeOutboundRateLimit(config.maxRepliesPerMinute, to)) {
    return {
      sent: false,
      status: "pending",
      failure_kind: "temporary",
      delivery_mode: "baileys",
      reason: "baileys_rate_limited",
      error_message: "Batas pengiriman balasan Baileys per menit tercapai.",
    };
  }

  const started = Date.now(), socket = runtime.activeSocketId;
  let timer;

  stats.attempts++;
  try {
    const sentMsg = await Promise.race([
      sock.sendMessage(to, { text }),
      new Promise((_,reject) => {
        timer = setTimeout(() => reject(new DOMException("deadline", "TimeoutError")),
          Math.min(25000, parsePositiveInt(process.env.WHATSAPP_BAILEYS_SEND_TIMEOUT_MS, 15000)));
      }),
    ]);
    return {
      sent: true,
      status: "sent",
      delivery_mode: "baileys",
      outbound_message_id: sentMsg?.key?.id || null,
    };
  } catch (error) {
    // A timeout after sendMessage starts does not establish non-delivery.
    const ambiguous = ![400, 403].includes(error?.output?.statusCode);
    trace("send.failed", runtime.activeSocketId, { ambiguous });
    return {
      sent: false,
      status: ambiguous ? "unknown" : "failed",
      failure_kind: ambiguous ? "ambiguous_timeout" : "definitive",
      delivery_mode: "baileys",
      reason: ambiguous ? "baileys_send_timeout" : "baileys_send_failed",
      error_message: ambiguous ? "Status pengiriman Baileys belum diketahui." : "Gagal mengirim balasan lewat Baileys.",
    };
  } finally {
    clearTimeout(timer);

    trace("outbound", socket, { correlation, duration_ms: Date.now()-started });
  }
}

export async function handleBaileysIncomingMessage(rawMsg, deps = {}) {
  const config = getBaileysRuntimeConfig();
  if (!config.enabled || !config.receiveEnabled) {
    return { handled: false, reason: "receive_disabled" };
  }

  const extracted = extractIncomingBaileysMessage(rawMsg, {
    nowSeconds: deps.nowSeconds,
    maxAgeSeconds: config.maxMessageAgeSeconds,
  });
  if (!extracted.accept) {
    return { handled: false, reason: extracted.reason };
  }

  const withDb = fn => args => fn({ ...args, dbPool: baileysPool });
  const beginDelivery = deps.beginOrInspectWebhookDelivery ?? withDb(beginOrInspectWebhookDelivery);
  const respondFn = deps.requestChatbotRespond ?? withDb(requestChatbotRespond);
  const saveAiFn = deps.saveWebhookAiResult ?? withDb(saveWebhookAiResult);
  const failFn = deps.markWebhookProcessingFailed ?? withDb(markWebhookProcessingFailed);
  const recordFn = deps.recordWebhookDeliveryAttempt ?? withDb(recordWebhookDeliveryAttempt);
  // An AI response can finish after reconnect. Never send it through a different socket.
  const correlation = randomUUID(), started = Date.now(), socket = runtime.activeSocketId;
  const origin = deps.sock ?? runtime.sock;
  const sendFn = deps.sendBaileysTextReply ?? (reply => sendBaileysTextReply({ ...reply, sock: origin, correlation, expires: deps.deadline ?? started + 30000 }));

  let claimResult;
  try {
    claimResult = await beginDelivery({
      provider: extracted.provider,
      externalMessageId: extracted.messageId,
      channel: extracted.channel,
      senderId: extracted.senderId,
    });
  } catch {
    trace("ledger.unavailable", socket, { correlation });
    return { handled: false, reason: "ledger_unavailable" };
  } finally {
    trace("ledger.claim", socket, { correlation, db_ms: Date.now()-started });
  }

  if (claimResult.action === "ignore") {
    return { handled: false, duplicate: true, reason: claimResult.reason };
  }

  if (!claimResult.record?.id || claimResult.untracked) {
    return { handled: false, reason: "ledger_unavailable" };
  }

  const deliveryId = claimResult.record.id;
  async function deliverClaim(record, text) {
    if (!record?.delivery_claim_token) return { handled: false, reason: "delivery_lease_lost" };
    try {
      const result = await sendFn({ to: extracted.senderId, text });
      const saved = await recordFn({
        deliveryId, deliveryResult: result, deliveryClaimToken: record.delivery_claim_token,
      });
      if (!saved) throw Error("lease_lost");
      return { handled: true, sent: result.sent, deliveryStatus: result.status };
    } catch {
      // Never roll a possibly sent message back to a retryable processing failure.
      // The existing delivery lease will be reconciled as unknown.
      trace("ledger.outcome_unconfirmed", socket, { correlation });
      return { handled: false, reason: "outcome_unconfirmed" };
    }
  }
  if (claimResult.action === "retry_delivery") {
    return { ...await deliverClaim(claimResult.record, claimResult.record.reply_text), retried: true };
  }

  const processingClaimToken = claimResult.record.processing_claim_token;
  if (claimResult.action !== "process_ai" || !processingClaimToken) {
    return { handled: false, reason: "processing_lease_lost" };
  }
  try {
    const aiStart = Date.now();
    const response = await respondFn({
      message: extracted.text, senderId: extracted.senderId, channel: extracted.channel, useGenerative: true,
    });
    trace("ai.complete", socket, { correlation, ai_ms: Date.now() - aiStart });
    if (response.errorMessage) {
      await failFn({ deliveryId, processingClaimToken, errorCode: "ai_http_" + response.status,
        errorMessage: "AI rejected input" });
      return { handled: false, reason: "ai_rejected_input" };
    }
    const { intent, source, reply } = response.data;
    const record = await saveAiFn({
      deliveryId, provider: extracted.provider, detectedIntent: intent, aiSource: source,
      replyText: reply, processingClaimToken,
    });
    if (!record) return { handled: false, reason: "processing_lease_lost" };
    return { ...await deliverClaim(record, reply), intent };
  } catch {
    await failFn({ deliveryId, processingClaimToken, errorCode: "baileys_processing_error",
      errorMessage: "Baileys processing failed" }).catch(() => {});
    trace("message.failed", socket, { correlation });
    return { handled: false, reason: "processing_error" };
  }
}

export function calculateReconnectDelayMs(attempts, statusCode) {
  if (!attempts && statusCode === DisconnectReason.restartRequired) {
    return 1_000;
  }
  const exp = Math.min(attempts, 5);
  return Math.min(BACKOFF_INITIAL_MS * (2 ** exp), BACKOFF_MAX_MS);
}

function clearReconnectTimer() {
  if (runtime.reconnectTimer) {
    clearTimeout(runtime.reconnectTimer);
    runtime.reconnectTimer = null;
  }
}

function scheduleReconnect(statusCode, adapters) {
  if (runtime.shuttingDown || runtime.reconnectTimer) {
    return;
  }
  if (runtime.reconnectAttempts >= 8) {
    runtime.status = "stopped";
    runtime.lastError = "retry_exhausted";
    return;
  }
  const delayMs = Math.round(calculateReconnectDelayMs(runtime.reconnectAttempts, statusCode) * (0.75 + Math.random()*0.25));
  runtime.reconnectAttempts += 1;
  runtime.status = "reconnecting";
  trace("reconnect.scheduled", runtime.activeSocketId, { attempt: runtime.reconnectAttempts, delayMs, code: statusCode });
  runtime.reconnectTimer = setTimeout(() => {
    runtime.reconnectTimer = null;
    startBaileysClient(adapters).catch(() => {
      console.error("[Baileys] Reconnect gagal.");
    });
  }, delayMs);
}

function closeActiveSocket() {
  const active = runtime.sock;
  runtime.sock = null;
  runtime.connectedAt = null;
  if (!active) return;
  try {
    active.ev.removeAllListeners();
  } catch {
    // ignore listener cleanup errors
  }
  try {
    const id = runtime.activeSocketId;
    return Promise.resolve(active.end(undefined)).catch(() => trace("end.failed", id));
  } catch {
    // ignore socket close errors
  }
}

export function startBaileysClient(adapters = {}) {
  if (runtime.shuttingDown) return Promise.resolve(null);
  if (!flight) flight = initialize(adapters).finally(() => { flight = null; });
  return flight;
}
async function initialize(adapters) {
  const { createSocket = makeWASocket, loadAuth = useMultiFileAuthState } = adapters;
  const config = getBaileysRuntimeConfig();
  if (!config.enabled) {
    return null;
  }

  if (runtime.shuttingDown || runtime.starting || ["closing", "logged_out", "conflict"].includes(runtime.status) || runtime.sock) {
    return runtime.sock;
  }

  clearReconnectTimer();
  runtime.starting = true;
  runtime.status = "connecting";
  runtime.lastError = null;
  const socketId = ++runtime.activeSocketId;

  try {
    const mount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
    const match = mount ? path.resolve(mount) === config.sessionDir : null;
    trace("startup", socketId, { default_dir: config.sessionDir === DEFAULT_SESSION_DIR,
      railway_mount_match: match, node: process.version, os: process.platform, arch: process.arch,
      uid: process.getuid?.() ?? null, pairing: config.pairingEnabled });
    const store = process.env.WHATSAPP_BAILEYS_AUTH_STORE || "file";
    const session = process.env.WHATSAPP_BAILEYS_SESSION_ID || "default";
    if (!["file","postgres"].includes(store) || !/^[a-zA-Z0-9_-]{1,64}$/.test(session)) {
      runtime.status = "stopped";
      runtime.lastError = "invalid_store";
      return null;
    }
    if (config.railway && store === "file") {
      // Metadata alone cannot distinguish a mounted volume from an image directory.
      const readMounts = adapters.readMounts ?? (() => readFile("/proc/self/mountinfo", "utf8"));
      const mounts = match ? await readMounts().catch(() => "") : "";
      const mounted = mounts.split("\n").some(line => {
        const target = line.split(" ")[4]?.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
        return target === config.sessionDir;
      });
      if (!mounted) {
        runtime.status = "stopped";
        runtime.lastError = "session_mount_unverified";
        trace("auth.mount_unverified", socketId);
        return null;
      }
    }
    let auth;
    try {
      const mockStorage = adapters.createSocket && (adapters.loadAuth || store === "file");
      if (!mockStorage && !owner) {
        owner = await acquireOwner(store === "file" ? "file" : "postgres:" + session, () => {
          runtime.lastError = "owner_lost";
          void stopBaileysClient().catch(() => {});
        });
        if (!owner) {
          runtime.status = "conflict";
          runtime.lastError = "session_owned";
          return null;
        }
      }
      auth = store === "postgres" && !adapters.loadAuth
        ? await postgresAuth(owner.client, session, process.env.WHATSAPP_BAILEYS_AUTH_KEY, config.pairingEnabled)
        : await loadAuth(config.sessionDir);
    } catch (error) {
      runtime.status = "stopped";
      runtime.lastError = "session_read_failed";
      trace("auth.read_failed", socketId, { code: ["EACCES", "EPERM", "EROFS", "EIO"].includes(error?.code) ? error.code : "read_failed" });
      return null;
    }
    if (runtime.shuttingDown) return null;
    const { state } = auth;
    if ((config.railway || store === "postgres") && !config.pairingEnabled && (!state.creds.me || !state.creds.account)) {
      runtime.status = "stopped";
      runtime.lastError = "session_incomplete";
      trace("auth.incomplete", socketId);
      return null;
    }
    const writer = trackAuth(auth, kind => {
      if (runtime.activeSocketId !== socketId) return;
      runtime.lastError = "session_write_failed";
      trace("auth.write_failed", socketId, { kind });
      if (runtime.sock) {
        runtime.status = "stopped";
        ending = closeActiveSocket();
      }
    });
    runtime.credentialWriter = writer;
    // Check real write access before opening a socket or printing a pairing code.
    await writer.save();
    await writer.flush();
    trace("auth.ready", socketId, { identity: Boolean(state.creds.me), account: Boolean(state.creds.account), storage_writable: true });

    if (runtime.shuttingDown) {
      return null;
    }

    const logger = safeLogger(socketId);
    const sock = createSocket({
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(writer.keys, logger),
      },
      logger,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldIgnoreJid: (jid) =>
        isJidGroup(jid) || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid),
    });

    runtime.sock = sock;
    const handlePairing = createPairingHandler({
      sock, state, config,
      isCurrent: () => runtime.activeSocketId === socketId && runtime.sock === sock && !runtime.shuttingDown,
    });

    sock.ev.on("creds.update", () => {
      if (runtime.sock !== sock) return;
      trace("creds.update", socketId, { identity: Boolean(state.creds.me), account: Boolean(state.creds.account) });
      void writer.save().then(() => {
        if (runtime.sock === sock) trace("auth.saved", socketId);
      });
    });

    sock.ev.on("connection.update", async (update) => {
      if (runtime.activeSocketId !== socketId || runtime.sock !== sock || runtime.shuttingDown) return;
      const { connection, lastDisconnect, qr } = update;

      trace("connection.update", socketId, {
        connection: ["connecting", "open", "close"].includes(connection) ? connection : null,
        qr: Boolean(qr), new_login: update.isNewLogin === true,
      });
      if (qr) {
        runtime.qrPending = true;
        runtime.status = "awaiting_qr";
        // Baileys 7.2.3 emits qr after the server's pair-device handshake.
        // Do not await here: close/open events must remain responsive.
        void handlePairing(update);
        if (!config.pairingEnabled) {
          console.warn("[Baileys] QR Code dibutuhkan tetapi WHATSAPP_PAIRING=false; pairing ditunda.");
        }
      }

      if (connection === "open") {
        await writer.save();
        try {
          await writer.flush();
        } catch {
          if (runtime.sock !== sock) return;
          closeActiveSocket();
          runtime.status = "stopped";
          return;
        }
        if (runtime.sock !== sock || runtime.shuttingDown) return;
        runtime.qrPending = false;
        // Reset the retry budget only after a stable connection.
        runtime.status = "open";
        runtime.connectedAt = new Date().toISOString();
        runtime.lastError = null;
        trace("auth.flushed", socketId, { phase: "open" });
      }

      if (connection === "close") {
        runtime.qrPending = false;
        runtime.status = "closing";
        const duration_ms = runtime.connectedAt ? Date.now()-Date.parse(runtime.connectedAt) : 0;
        runtime.connectedAt = null;
        if (duration_ms >= 60000) runtime.reconnectAttempts = 0;
        ending = closeActiveSocket();
        const raw = lastDisconnect?.error?.output?.statusCode;
        const statusCode = /^[1-5]\d{2}$/.test(String(raw)) ? Number(raw) : null;
        runtime.lastDisconnectCode = statusCode;
        runtime.lastDisconnectAt = new Date().toISOString();
        trace("disconnect", socketId, { duration_ms, code: statusCode,
          source: ["local", "server", "transport"].includes(lastDisconnect?.initiatedBy) ? lastDisconnect.initiatedBy : "unknown",
          ...disconnectDiagnostic(lastDisconnect?.error) });
        if (statusCode === DisconnectReason.loggedOut) {
          clearReconnectTimer();
          runtime.status = "logged_out";
          runtime.reconnectAttempts = 0;
          runtime.lastError = "logged_out";
        }
        try {
          await ending;
          await writer.flush(true);
          trace("auth.flushed", socketId, { phase: "close" });
          if (statusCode === DisconnectReason.loggedOut) return;
        } catch {
          if (statusCode !== DisconnectReason.loggedOut) runtime.status = "stopped";
          console.error("[Baileys] Reconnect dihentikan karena sesi gagal disimpan. Periksa izin dan kapasitas Volume.");
          return;
        }

        if (runtime.shuttingDown) {
          runtime.status = "stopped";
          return;
        }

        if ([403,411,500].includes(statusCode)) {
          runtime.status = "stopped";
          runtime.lastError = "disconnect_" + statusCode;
          return;
        }
        if (statusCode === DisconnectReason.connectionReplaced) {
          runtime.status = "conflict";
          runtime.lastError = "connection_replaced";
          console.error("[Baileys] Koneksi digantikan klien lain (440). Reconnect otomatis dihentikan.");
          return;
        }

        runtime.lastError = statusCode ? `disconnect_${statusCode}` : "connection_closed";
        scheduleReconnect(statusCode, adapters);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" || !Array.isArray(messages)) return;
      const current = () => runtime.sock === sock && runtime.status === "open" && !runtime.shuttingDown;
      const accepted = [];
      for (const msg of messages) {
        if (!current()) break;
        stats.received++;
        const item = extractIncomingBaileysMessage(msg, { maxAgeSeconds: config.maxMessageAgeSeconds });
        if (!item.accept) continue;
        const deadline = Date.now() + 30000;
        const job = inbox.add(item.senderId, () => current() && Date.now() <= deadline &&
          handleBaileysIncomingMessage(msg, { ...adapters.messageDeps, sock, deadline }));
        if (!job) { stats.dropped++; continue; }
        accepted.push(job.catch(() => trace("message.failed", socketId)));
      }
      trace("inbox", socketId, { ...stats, depth: inbox.depth });
      await Promise.all(accepted);
    });

    return sock;
  } catch (error) {
    const code = error?.output?.statusCode;
    if ([403,411,440,500].includes(code)) {
      runtime.status = code === 440 ? "conflict" : "stopped";
      runtime.lastError = "startup_" + code;
      runtime.lastDisconnectCode = code;
      trace("startup.rejected", socketId, { code });
      return null;
    }
    if (code === DisconnectReason.loggedOut) {
      runtime.status = "logged_out";
      runtime.lastError = "logged_out";
      runtime.lastDisconnectCode = DisconnectReason.loggedOut;
      runtime.lastDisconnectAt = new Date().toISOString();
      trace("startup.rejected", socketId, { code: DisconnectReason.loggedOut });
      return null;
    }
    if (runtime.lastError === "session_write_failed") {
      runtime.status = "stopped";
      return null;
    }
    runtime.lastError = "startup_failed";
    runtime.status = "reconnecting";
    closeActiveSocket();
    scheduleReconnect(null, adapters);
    return null;
  } finally {
    runtime.starting = false;
    if (!runtime.sock && !runtime.reconnectTimer && !runtime.shuttingDown) {
      owner?.release();
      owner = null;
    }
  }
}

export async function stopBaileysClient(signal) {
  trace("shutdown", runtime.activeSocketId, { signal: ["SIGINT", "SIGTERM"].includes(signal) ? signal : null });
  runtime.shuttingDown = true;
  clearReconnectTimer();
  runtime.qrPending = false;
  runtime.status = "stopping";
  await flight;
  await closeActiveSocket();
  await ending;
  await inbox.drain();
  await outbound.drain();
  try {
    if (runtime.credentialWriter) {
      await runtime.credentialWriter.flush(true);
      trace("auth.flushed", runtime.activeSocketId, { phase: "shutdown" });
    }
  } finally {
    owner?.release();
    owner = null;
    runtime.status = "stopped";
  }
}

export function resetBaileysRuntimeForTest() {
  clearReconnectTimer();
  closeActiveSocket();
  runtime.starting = false;
  runtime.shuttingDown = false;
  runtime.reconnectAttempts = 0;
  runtime.status = "idle";
  runtime.connectedAt = null;
  runtime.lastDisconnectCode = null;
  runtime.lastDisconnectAt = null;
  runtime.lastError = null;
  runtime.qrPending = false;
  runtime.activeSocketId = 0;
  runtime.replyTimestamps = [];
  runtime.credentialWriter = null;
}
