import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DisconnectReason, getErrorCodeFromStreamError, useMultiFileAuthState } from "@whiskeysockets/baileys";
import {
  calculateReconnectDelayMs,
  createCredentialWriter,
  startBaileysClient,
  stopBaileysClient,
  disconnectDiagnostic,
  createPairingHandler,
  getBaileysRuntimeConfig,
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
  let completeWrite;
  const order = [];
  const writer = createCredentialWriter(async () => {
    order.push("start");
    await new Promise(resolve => { completeWrite = resolve; });
    order.push("saved");
  }, () => assert.fail("unexpected storage error"));
  void writer.save();
  await Promise.resolve();
  let drained = false;
  const flushing = writer.flush().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false, "shutdown must wait for pending credential writes");
  completeWrite();
  await flushing;
  assert.deepEqual(order, ["start", "saved"]);
  let failWrite = true, errors = 0;
  const failing = createCredentialWriter(async () => {
    if (failWrite) throw Object.assign(new Error("secret path"), { code: "EACCES" });
  }, () => errors++);
  await failing.save();
  await assert.rejects(failing.flush(), { code: "EACCES" });
  failWrite = false;
  await failing.save();
  await failing.flush();
  assert.equal(errors, 1);
  assert.deepEqual(disconnectDiagnostic({ data: { location: "cco", reason: "401", phone: "private", code: "private" } }),
    { location: "cco", reason: "401" });
  assert.deepEqual(disconnectDiagnostic({ data: { location: "secret", reason: "secret" } }),
    { location: "unknown", reason: "unknown" });
  assert.deepEqual(disconnectDiagnostic({ data: { tag: "conflict", attrs: { type: "device_removed", jid: "private" } } }),
    { reason: "device_removed", location: "unknown" });
  assert.deepEqual(disconnectDiagnostic({ data: { tag: "conflict", attrs: { type: "replaced" } } }),
    { reason: "replaced", location: "unknown" });
  assert.deepEqual(disconnectDiagnostic({ data: { tag: "private", attrs: { type: "secret" } } }),
    { reason: "unknown", location: "unknown" });
  const volume = await mkdtemp(path.join(os.tmpdir(), "baileys-volume-test-"));
  assert.equal(disconnectDiagnostic({ data: { attrs: { code: "516" } } }).reason, "516");
  const previousPairing = process.env.WHATSAPP_PAIRING;
  const originalInfo = console.info;
  const logs = [];
  try {
    console.info = line => logs.push(line);
    process.env.WHATSAPP_PROVIDER = "baileys";
    process.env.WHATSAPP_SESSION_DIR = volume;
    process.env.WHATSAPP_PAIRING = "true";
    process.env.NODE_ENV = "production";
    assert.equal(getBaileysRuntimeConfig().pairingEnabled, true);
    delete process.env.WHATSAPP_PAIRING;
    assert.equal(getBaileysRuntimeConfig().pairingEnabled, false);
    process.env.WHATSAPP_PAIRING = "true";
    process.env.NODE_ENV = "test";
    const previousService = process.env.RAILWAY_SERVICE_ID;
    const previousMount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
    try {
      process.env.RAILWAY_SERVICE_ID = "fixture";
      delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
      assert.equal(getBaileysRuntimeConfig().pairingEnabled, true);
      for (const mount of ["", path.join(volume, "wrong"), volume]) {
        process.env.RAILWAY_VOLUME_MOUNT_PATH = mount;
        await startBaileysClient({ readMounts: async () => "1 0 0:1 / / rw - overlay overlay rw",
          loadAuth: () => assert.fail("must not touch storage") });
        assert.equal(getBaileysConnectionStatus().last_error, "session_mount_unverified");
        assert.deepEqual(await readdir(volume), []);
        resetBaileysRuntimeForTest();
      }
      const readMounts = async () => "2 1 0:2 / " + volume.replaceAll(" ", "\\040") + " rw - ext4 fixture rw";
      process.env.WHATSAPP_PAIRING = "false";
      await startBaileysClient({ readMounts, createSocket: () => assert.fail("empty volume") });
      assert.equal(getBaileysConnectionStatus().last_error, "session_incomplete");
      assert.deepEqual(await readdir(volume), []);
      resetBaileysRuntimeForTest();
      process.env.WHATSAPP_PAIRING = "true";
      let created = false;
      await startBaileysClient({ readMounts, loadAuth: async () => ({
        state: { creds: {}, keys: {} }, saveCreds: async () => {},
      }), createSocket: () => {
        created = true;
        return { ev: { on() {}, removeAllListeners() {} }, end() {} };
      } });
      assert.equal(created, true, "explicit pairing permits a new Railway session");
      resetBaileysRuntimeForTest();
      await startBaileysClient({ readMounts, loadAuth: async () => { throw new Error("private-token"); } });
      assert.equal(getBaileysConnectionStatus().last_error, "session_read_failed");
      resetBaileysRuntimeForTest();
    } finally {
      if (previousService === undefined) delete process.env.RAILWAY_SERVICE_ID;
      else process.env.RAILWAY_SERVICE_ID = previousService;
      if (previousMount === undefined) delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
      else process.env.RAILWAY_VOLUME_MOUNT_PATH = previousMount;
    }
    const sockets = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const adapters = {
      async loadAuth(dir) {
        assert.equal(dir, volume);
        const auth = await useMultiFileAuthState(dir);
        return { state: auth.state, async saveCreds() {
          if (auth.state.creds.me) await gate;
          await auth.saveCreds();
        } };
      },
      createSocket({ auth }) {
        const events = {};
        const sock = { auth, events, ev: {
          on(name, handler) { events[name] = handler; },
          removeAllListeners() {},
        }, end() {} };
        sockets.push(sock);
        return sock;
      },
    };
    const close = (sock, statusCode) => sock.events["connection.update"]({
      connection: "close", lastDisconnect: { initiatedBy: "server",
        error: { output: { statusCode }, data: { reason: "private-token" } } },
    });
    const first = await startBaileysClient(adapters);
    process.env.WHATSAPP_RECEIVE_ENABLED = "true";
    const delayed = Promise.withResolvers();
    const oldReply = handleBaileysIncomingMessage({
      key: { id: "before-restart", remoteJid: "123456789@lid", fromMe: false },
      messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: "stok?" },
    }, {
      beginOrInspectWebhookDelivery: async () => ({ action: "process_ai", record: { id: 1, processing_claim_token: "qa" } }),
      requestChatbotRespond: () => delayed.promise,
      saveWebhookAiResult: async () => ({ delivery_claim_token: "qa" }),
      recordWebhookDeliveryAttempt: async () => ({ id: 1 }),
    });
    first.auth.creds.me = { id: "private-token" };
    first.events["creds.update"]();
    await first.events["connection.update"]({ isNewLogin: true });
    const restarting = close(first, 515);
    await startBaileysClient(adapters);
    assert.equal(sockets.length, 1);
    assert.equal(getBaileysConnectionStatus().reconnect_attempts, 0);
    release();
    await restarting;
    assert.equal(getBaileysConnectionStatus().reconnect_attempts, 1);
    for (let i = 0; i < 100 && sockets.length < 2; i++) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    const second = sockets[1];
    assert.equal(second.auth.creds.me.id, "private-token");
    await second.events["connection.update"]({ connection: "open" });
    assert.equal(getBaileysConnectionStatus().connected, true);
    let crossed = 0;
    first.sendMessage = second.sendMessage = async () => { crossed++; };
    delayed.resolve({ data: { intent: "cek_stok", reply: "fixture" } });
    assert.equal((await oldReply).deliveryStatus, "pending");
    assert.equal(crossed, 0, "delayed reply must not cross sockets");
    await writeFile(path.join(volume, "session-key.json"), "fixture");
    const before = await readdir(volume);
    const conflict = { tag: "conflict", attrs: { type: "device_removed", jid: "private-token" } };
    const stream = { tag: "stream:error", attrs: { code: "401" }, content: [conflict] };
    const { statusCode } = getErrorCodeFromStreamError(stream);
    assert.equal(statusCode, DisconnectReason.loggedOut);
    assert.equal(getErrorCodeFromStreamError({ ...stream, content: [
      { tag: "conflict", attrs: { type: "replaced" } },
    ] }).statusCode, DisconnectReason.connectionReplaced);
    await second.events["connection.update"]({
      connection: "close", lastDisconnect: { error: { output: { statusCode }, data: conflict } },
    });
    const events = logs.map(line => JSON.parse(line));
    const opened = events.find(row => row.event === "auth.flushed" && row.phase === "open");
    const removed = events.find(row => row.event === "disconnect" && row.reason === "device_removed");
    assert.ok(opened && removed && events.indexOf(opened) < events.indexOf(removed));
    for (const key of ["boot", "pid", "socket"]) assert.equal(removed[key], opened[key]);
    assert.equal(removed.code, 401);
    assert.equal(events.filter(row => row.event === "reconnect.scheduled").length, 1);
    assert.equal(await startBaileysClient(adapters), null);
    await close(first, 515);
    assert.equal(getBaileysConnectionStatus().status, "logged_out");
    assert.equal(getBaileysConnectionStatus().reconnect_attempts, 0);
    assert.deepEqual(await readdir(volume), before);
    assert.ok(before.includes("creds.json.bak"));
    assert.ok(!before.includes("creds.json.tmp"));
    assert.equal((await useMultiFileAuthState(volume)).state.creds.me.id, "private-token");
    assert.ok(!logs.join("").includes("private-token"));
    assert.deepEqual(logs.map(line => JSON.parse(line)).filter(row => row.event === "disconnect")
      .map(row => row.code), [515, 401]);
    resetBaileysRuntimeForTest();
    const shuttingDown = await startBaileysClient(adapters);
    shuttingDown.auth.creds.me.name = "fixture-shutdown";
    shuttingDown.events["creds.update"]();
    await stopBaileysClient("SIGTERM");
    assert.equal((await useMultiFileAuthState(volume)).state.creds.me.name, "fixture-shutdown");
    assert.ok(logs.some(line => JSON.parse(line).signal === "SIGTERM"));
    assert.equal(JSON.parse(logs.at(-1)).phase, "shutdown");
    resetBaileysRuntimeForTest();
    let failSave = false;
    const blocked = await startBaileysClient({
      ...adapters,
      async loadAuth(dir) {
        const auth = await useMultiFileAuthState(dir);
        return { state: auth.state, async saveCreds() {
          if (failSave) throw new Error("private-token");
          await auth.saveCreds();
        } };
      },
    });
    failSave = true;
    blocked.events["creds.update"]();
    await close(blocked, 515);
    assert.equal(getBaileysConnectionStatus().status, "stopped");
    assert.equal(getBaileysConnectionStatus().reconnect_attempts, 0);
    assert.ok(!logs.join("").includes("private-token"));
  } finally {
    console.info = originalInfo;
    resetBaileysRuntimeForTest();
    if (previousPairing === undefined) delete process.env.WHATSAPP_PAIRING;
    else process.env.WHATSAPP_PAIRING = previousPairing;
    await rm(volume, { recursive: true, force: true });
  }
  console.log("OK: pairing persistence, 515 restart, terminal 401, safe diagnostics and Volume retention.");
  const previousPhone = process.env.WHATSAPP_PAIRING_PHONE;
  try {
    process.env.WHATSAPP_PAIRING_PHONE = "+6281234567890";
    assert.equal(getBaileysRuntimeConfig().pairingPhoneValid, false);
    process.env.WHATSAPP_PAIRING_PHONE = "6281234567890";
    const config = { ...getBaileysRuntimeConfig(), pairingEnabled: true };
    const state = { creds: { registered: false } };
    const logs = [];
    let calls = 0, resolve, reject, active = true, qrCount = 0;
    const sock = { requestPairingCode(phone) {
      assert.equal(phone, config.pairingPhone);
      calls++;
      return new Promise((yes, no) => { resolve = yes; reject = no; });
    } };
    const options = { sock, state, config, isCurrent: () => active,
      log: line => logs.push(line), warn: line => logs.push(line), renderQr: () => qrCount++ };
    const handler = createPairingHandler(options);
    await handler({ connection: "connecting" });
    assert.equal(calls, 0);
    const first = handler({ qr: "private" });
    await handler({ qr: "private" });
    assert.equal(calls, 1);
    reject(new Error(config.pairingPhone));
    await first;
    const retry = handler({ qr: "private" });
    resolve("ABCD1234");
    await retry;
    await handler({ qr: "private" });
    assert.equal(calls, 2);
    assert.equal(logs.filter(line => line.includes("ABCD1234")).length, 1);
    assert.ok(logs.every(line => !line.includes(config.pairingPhone) && !line.includes("\n")));
    assert.equal(qrCount, 0);
    await createPairingHandler({ ...options, config: { ...config, pairingEnabled: false } })({ qr: "private" });
    state.creds.registered = true;
    await createPairingHandler(options)({ qr: "private" });
    state.creds.registered = false;
    assert.equal(calls, 2);
    await createPairingHandler({ ...options, config: { ...config, pairingPhone: "" } })({ qr: "private" });
    assert.equal(qrCount, 1);
    await createPairingHandler({ ...options, config: { ...config, pairingPhoneValid: false } })({ qr: "private" });
    assert.equal(calls, 2);
    const stale = createPairingHandler(options)({ qr: "private" });
    active = false;
    resolve("STALE123");
    await stale;
    assert.ok(!logs.some(line => line.includes("STALE123")));
    console.log("OK: pairing code retry, concurrency, validation, disabled/registered sessions, QR and stale socket.");
  } finally {
    if (previousPhone === undefined) delete process.env.WHATSAPP_PAIRING_PHONE;
    else process.env.WHATSAPP_PAIRING_PHONE = previousPhone;
  }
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
