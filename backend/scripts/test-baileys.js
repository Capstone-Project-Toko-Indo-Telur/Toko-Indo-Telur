import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DisconnectReason, useMultiFileAuthState } from "@whiskeysockets/baileys";
import {
  calculateReconnectDelayMs,
  extractIncomingBaileysMessage,
  getBaileysConnectionStatus,
  handleBaileysIncomingMessage,
  resetBaileysRuntimeForTest,
} from "../src/services/baileys.service.js";
import {
  getWhatsappConfig,
  resetProcessedWebhookMessages,
} from "../src/services/chatbot.service.js";

const origProvider = process.env.WHATSAPP_PROVIDER;
const origReceive = process.env.WHATSAPP_RECEIVE_ENABLED;
const origSessionDir = process.env.WHATSAPP_SESSION_DIR;
const origNodeEnv = process.env.NODE_ENV;

try {
  process.env.NODE_ENV = "test";
  process.env.WHATSAPP_PROVIDER = "meta";
  assert.equal(getWhatsappConfig().provider, "meta");
  assert.equal(getBaileysConnectionStatus().enabled, false);
  assert.equal(getBaileysConnectionStatus().status, "disabled");

  process.env.WHATSAPP_PROVIDER = "baileys";
  process.env.WHATSAPP_RECEIVE_ENABLED = "true";
  assert.equal(getWhatsappConfig().provider, "baileys");
  assert.equal(getBaileysConnectionStatus().enabled, true);

  const nowSec = 1_700_000_000;
  const baseMsg = {
    key: { id: "BAE-MSG-001", remoteJid: "6281234567890@s.whatsapp.net", fromMe: false },
    messageTimestamp: nowSec - 10,
    message: { conversation: "stok telur ada?" },
  };

  // 1. Valid direct message accepted
  const valid = extractIncomingBaileysMessage(baseMsg, { nowSeconds: nowSec, maxAgeSeconds: 300 });
  assert.equal(valid.accept, true);
  assert.equal(valid.provider, "baileys_whatsapp");
  assert.equal(valid.text, "stok telur ada?");

  // Extended text message accepted
  const ext = extractIncomingBaileysMessage({
    ...baseMsg,
    key: { ...baseMsg.key, id: "BAE-MSG-002" },
    message: { extendedTextMessage: { text: "harga telur rak brp" } },
  }, { nowSeconds: nowSec });
  assert.equal(ext.accept, true);
  assert.equal(ext.text, "harga telur rak brp");

  // 2. Ignore self, group, status, broadcast, newsletter, stub, stale/history messages
  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, key: { ...baseMsg.key, fromMe: true },
  }, { nowSeconds: nowSec }).reason, "from_me");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, key: { ...baseMsg.key, remoteJid: "1203630001@g.us" },
  }, { nowSeconds: nowSec }).reason, "group");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, key: { ...baseMsg.key, remoteJid: "status@broadcast" },
  }, { nowSeconds: nowSec }).reason, "status_broadcast");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, key: { ...baseMsg.key, remoteJid: "17000000@broadcast" },
  }, { nowSeconds: nowSec }).reason, "broadcast");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, key: { ...baseMsg.key, remoteJid: "1203630002@newsletter" },
  }, { nowSeconds: nowSec }).reason, "newsletter");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, messageTimestamp: nowSec - 600,
  }, { nowSeconds: nowSec, maxAgeSeconds: 300 }).reason, "stale_or_missing_timestamp");

  assert.equal(extractIncomingBaileysMessage({
    ...baseMsg, messageStubType: 1,
  }, { nowSeconds: nowSec }).reason, "protocol_stub");

  // 3. Reconnect exponential backoff & restartRequired
  assert.equal(calculateReconnectDelayMs(0, DisconnectReason.restartRequired), 1000);
  assert.equal(calculateReconnectDelayMs(0, 500), 3000);
  assert.equal(calculateReconnectDelayMs(1, 500), 6000);
  assert.equal(calculateReconnectDelayMs(5, 500), 60000);

  // 4. End-to-end handler wiring: AI respond + deduplication
  resetProcessedWebhookMessages();
  resetBaileysRuntimeForTest();
  let respondCalls = 0;
  let sendCalls = 0;
  const seen = new Set();

  const mockDeps = {
    nowSeconds: nowSec,
    beginOrInspectWebhookDelivery: async ({ provider, externalMessageId }) => {
      const k = `${provider}:${externalMessageId}`;
      if (seen.has(k)) {
        return { action: "ignore", reason: "already_sent", record: null };
      }
      seen.add(k);
      return {
        action: "process_ai",
        untracked: false,
        record: { id: 101, processing_claim_token: crypto.randomUUID() },
      };
    },
    requestChatbotRespond: async ({ message, senderId, channel }) => {
      respondCalls += 1;
      assert.equal(channel, "whatsapp_baileys");
      assert.equal(senderId, "6281234567890@s.whatsapp.net");
      return {
        status: 200,
        data: { intent: "cek_stok", source: "gemini", reply: `Jawaban untuk: ${message}` },
      };
    },
    saveWebhookAiResult: async ({ replyText }) => ({
      id: 101,
      reply_text: replyText,
      delivery_claim_token: crypto.randomUUID(),
    }),
    sendBaileysTextReply: async ({ to, text }) => {
      sendCalls += 1;
      assert.equal(to, "6281234567890@s.whatsapp.net");
      assert.match(text, /stok telur ada\?/);
      return { sent: true, status: "sent", delivery_mode: "baileys", outbound_message_id: "OUT-1" };
    },
    recordWebhookDeliveryAttempt: async () => ({ id: 101, delivery_status: "sent" }),
  };

  const first = await handleBaileysIncomingMessage(baseMsg, mockDeps);
  assert.equal(first.handled, true);
  assert.equal(first.sent, true);
  assert.equal(respondCalls, 1);
  assert.equal(sendCalls, 1);

  const dup = await handleBaileysIncomingMessage(baseMsg, mockDeps);
  assert.equal(dup.handled, false);
  assert.equal(dup.duplicate, true);
  assert.equal(respondCalls, 1);
  assert.equal(sendCalls, 1);

  // 5. Auth state persistence across restarts (useMultiFileAuthState reload)
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "baileys-session-test-"));
  try {
    const firstBoot = await useMultiFileAuthState(tmpDir);
    firstBoot.state.creds.me = { id: "6281111111111:1@s.whatsapp.net", name: "Toko Indo Telur QA" };
    await firstBoot.saveCreds();

    const secondBoot = await useMultiFileAuthState(tmpDir);
    assert.equal(secondBoot.state.creds.me?.id, "6281111111111:1@s.whatsapp.net");
    assert.equal(secondBoot.state.creds.me?.name, "Toko Indo Telur QA");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }

  console.log("OK: Baileys provider toggle, message filters, deduplication, backoff, and session persistence verified.");
} finally {
  if (origProvider === undefined) delete process.env.WHATSAPP_PROVIDER;
  else process.env.WHATSAPP_PROVIDER = origProvider;
  if (origReceive === undefined) delete process.env.WHATSAPP_RECEIVE_ENABLED;
  else process.env.WHATSAPP_RECEIVE_ENABLED = origReceive;
  if (origSessionDir === undefined) delete process.env.WHATSAPP_SESSION_DIR;
  else process.env.WHATSAPP_SESSION_DIR = origSessionDir;
  if (origNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = origNodeEnv;
}
