import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { handleBaileysIncomingMessage, getBaileysConnectionStatus, resetBaileysRuntimeForTest, startBaileysClient } from "../src/services/baileys.service.js";

// Called only inside the isolated chatbot schema with the local mock AI server.
export async function testBaileysMessages(pool) {
  const env = { ...process.env };
  const ev = new EventEmitter();
  const calls = [];
  let timeout = false;
  const socket = {
    ev, end() {},
    async sendMessage(to, content) {
      calls.push({ to, content });
      if (timeout) throw Object.assign(new Error("mock"), { output: { statusCode: 408 } });
      return { key: { id: "mock-" + calls.length } };
    },
  };
  const adapters = {
    loadAuth: async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {} }),
    createSocket: () => socket,
  };
  const pn = "6281234567890@s.whatsapp.net";
  const lid = "123456789012345@lid";
  const message = (id, remoteJid = pn, text = "stok telur ada?") => ({
    key: { id, remoteJid, remoteJidAlt: remoteJid === pn ? lid : pn, fromMe: false },
    messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text },
  });
  try {
    Object.assign(process.env, { WHATSAPP_PROVIDER: "baileys", WHATSAPP_PAIRING: "false",
      WHATSAPP_RECEIVE_ENABLED: "false", WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN: "20" });
    resetBaileysRuntimeForTest();
    await startBaileysClient(adapters);
    await startBaileysClient(adapters);
    assert.equal(ev.listenerCount("messages.upsert"), 1);
    const [connection] = ev.listeners("connection.update");
    const [upsert] = ev.listeners("messages.upsert");
    await connection({ connection: "open" });
    const notify = (...messages) => upsert({ messages, type: "notify" });
    await notify(message("disabled"));
    process.env.WHATSAPP_RECEIVE_ENABLED = "true";
    await upsert({ messages: [message("history")], type: "append" });
    const echo = message("echo", lid);
    echo.key.fromMe = true;
    await notify(echo);
    assert.equal(calls.length, 0);
    await Promise.all([notify(message("same")), notify(message("same"))]);
    await notify(message("same", lid), message("lid", lid), echo);
    assert.deepEqual(calls.map(call => call.to), [pn, lid]);
    assert.ok(calls.every(({ content }) => typeof content.text === "string" && content.text.length));
    process.env.AI_SERVICE_TIMEOUT_MS = "50";
    await notify(message("slow", pn, "__timeout_test__"));
    process.env.AI_SERVICE_TIMEOUT_MS = "20000";
    assert.equal(calls.length, 3);
    assert.equal(getBaileysConnectionStatus().connected, true);
    timeout = true;
    await notify(message("ambiguous"));
    await notify(message("ambiguous"));
    assert.equal(calls.length, 4, "ambiguous send must not replay automatically");
    assert.equal(getBaileysConnectionStatus().connected, true);
    const { rows } = await pool.query("SELECT external_message_id, delivery_status, ai_source FROM webhook_deliveries WHERE provider='baileys_whatsapp'");
    assert.equal(rows.length, 4);
    assert.equal(rows.find(row => row.external_message_id === "slow").ai_source, "backend_fallback");
    assert.equal(rows.find(row => row.external_message_id === "ambiguous").delivery_status, "unknown");
    // Simulate lost acknowledgement after send, then replay after the lease expires.
    timeout = false;
    const lost = await handleBaileysIncomingMessage(message("lost-ack"), {
      sock: socket, recordWebhookDeliveryAttempt: async () => { throw Error("db down"); },
    });
    assert.equal(lost.reason, "outcome_unconfirmed");
    assert.equal(calls.length, 5);
    await pool.query("UPDATE webhook_deliveries SET delivery_lease_expires_at=now()-interval '1 second' WHERE provider='baileys_whatsapp' AND external_message_id='lost-ack'");
    await notify(message("lost-ack"));
    const outcome = await pool.query("SELECT delivery_status FROM webhook_deliveries WHERE provider='baileys_whatsapp' AND external_message_id='lost-ack'");
    assert.equal(outcome.rows[0].delivery_status, "unknown");
    assert.equal(calls.length, 5);
    // Pending reply for PN must not be claimed by another sender.
    await pool.query("UPDATE webhook_deliveries SET delivery_status='pending' WHERE provider='baileys_whatsapp' AND external_message_id='same'");
    await notify(message("same", "555@lid"));
    assert.equal(calls.length, 5);
    // Finish a successful send while the original notify batch is still executing.
    socket.sendMessage = async (to, content) => {
      calls.push({ to, content });
      await connection({ connection: "close", lastDisconnect: { error: {
        output: { statusCode: 401 }, data: { tag: "conflict", attrs: { type: "device_removed" } },
      } } });
      return { key: { id: "final-reply" } };
    };
    await notify(message("last"), message("after-close"));
    assert.equal(ev.listenerCount("messages.upsert"), 0);
    await notify(message("stale"));
    const after = await pool.query("SELECT external_message_id, delivery_status FROM webhook_deliveries WHERE provider='baileys_whatsapp'");
    assert.equal(after.rowCount, 6);
    assert.equal(after.rows.find(row => row.external_message_id === "last").delivery_status, "sent");
    assert.equal(getBaileysConnectionStatus().status, "logged_out");
    assert.equal(calls.length, 6);
    console.log("OK: Baileys notify, PN/LID, duplicate, echo, AI/send timeout, stale listener and 401.");
  } finally {
    resetBaileysRuntimeForTest();
    for (const key of ["WHATSAPP_PROVIDER", "WHATSAPP_PAIRING", "WHATSAPP_RECEIVE_ENABLED",
      "WHATSAPP_BAILEYS_MAX_REPLIES_PER_MIN", "AI_SERVICE_TIMEOUT_MS"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  }
}
