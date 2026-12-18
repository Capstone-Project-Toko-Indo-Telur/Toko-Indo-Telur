import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { callbackProof, sandboxConfig, sendSandboxText, setSandboxMock } from "../src/services/360dialog.service.js";
import { getWhatsappConfig, listWebhookDeliveries, dispatchWhatsappReply, sendMetaWhatsappTextReply } from "../src/services/chatbot.service.js";

export async function testSandbox({ pool, request, adminRequest }) {
  const saved = { ...process.env };
  const token = randomBytes(32).toString("hex");
  const phone = "6281111222233";
  const key = "sandbox-fixture-not-a-key";
  const endpoint = "/api/chatbot/webhook/360dialog";
  const headers = { "x-d360-webhook-token": token };
  const post = body => request("POST", endpoint, body, { headers });
  const message = (id, text = "halo") => ({ id, from: phone, type: "text", text: { body: text } });
  const entry = (...items) => ({ changes: items.map(value => ({ field: "messages", value })) });
  const incoming = (...messages) => post({ entry: [entry({ messages })] });
  const status = (id, state, recipient = { recipient_id: phone }) => post({ entry: [
    entry({ statuses: [{ id, status: state, timestamp: "1730000000", ...recipient }] }),
  ] });
  const calls = [];
  let mode = 201;
  let checks = 0;
  let early;
  const mock = createServer(async (req, res) => {
    if (req.headers["d360-api-key"] !== key) return res.writeHead(401).end();
    if (req.method === "GET" && req.url === "/v1/configs/webhook") {
      checks++;
      return res.end(JSON.stringify({ url: "https://example.invalid/" + token }));
    }
    if (req.url !== "/v1/messages" || req.method !== "POST") return res.writeHead(404).end();
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    const id = "out." + calls.length;
    if (mode === "network") return req.socket.destroy();
    if (mode === "timeout") return setTimeout(() => res.end(), 800);
    if (mode === "invalid") return res.writeHead(201).end("not-json");
    if (mode === "redirect") return res.writeHead(307, { Location: "/v1/messages" }).end();
    if (early) { early = false; await status(id, "delivered"); }
    res.writeHead(mode).end(JSON.stringify(mode === 201 ? { messages: [{ id }] } : { error: { code: 123, message: key } }));
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const previous = console.info;
  const logs = [];
  try {
    console.info = line => logs.push(line);
    assert.equal(process.env.NODE_ENV, "test");
    Object.assign(process.env, { WHATSAPP_PROVIDER: "bogus", D360_WEBHOOK_TOKEN: token,
      D360_API_BASE_URL: "https://waba-sandbox.360dialog.io", D360_RECIPIENT_TYPE: "phone",
      D360_TEST_RECIPIENT: phone, D360_MAX_TEST_SENDS: "5", D360_OUTBOUND_ENABLED: "true", D360_API_KEY: "" });
    assert.equal(getWhatsappConfig().provider, "invalid");
    process.env.WHATSAPP_PROVIDER = "360dialog";
    assert.equal((await incoming(message("off"))).status, 404);
    process.env.D360_API_KEY = key;
    assert.equal(sandboxConfig().configured, true);
    assert.equal(sandboxConfig().allowed, false); // test without mock: network forbidden
    assert.equal((await sendSandboxText({ to: phone, text: "test" })).reason, "sandbox_disabled");
    const url = process.env.D360_API_BASE_URL;
    process.env.D360_API_BASE_URL = "https://example.invalid";
    assert.equal(sandboxConfig().configured, false);
    process.env.D360_API_BASE_URL = url;
    setSandboxMock("http://127.0.0.1:" + mock.address().port);
    assert.equal((await request("POST", endpoint, {})).status, 401);
    assert.equal((await post({ entry: [] })).status, 400);
    assert.equal((await request("POST", endpoint, undefined, {
      rawText: "{", headers: { ...headers, "Content-Type": "application/json" },
    })).status, 400);
    assert.equal((await request("POST", "/api/chatbot/webhook", {
      object: "whatsapp_business_account", entry: [],
    })).status, 401);
    assert.equal((await post({ entry: ["x".repeat(66000)] })).status, 413);
    assert.equal((await request("GET", "/api/health")).body.data.whatsapp_credentials_valid, null);
    assert.equal(checks, 0);
    const diagnostic = await adminRequest("POST", "/api/chatbot/360dialog/check", {});
    assert.equal(diagnostic.body.data.whatsapp_credentials_valid, true);
    assert.equal(diagnostic.body.data.whatsapp_live_enabled, false);
    assert.ok(!diagnostic.text.includes(token));
    assert.equal(checks, 1);
    process.env.D360_OUTBOUND_ENABLED = "false";
    await incoming(message("disabled"));
    assert.equal((await sendSandboxText({ to: phone, text: "test" })).sent, false);
    process.env.D360_OUTBOUND_ENABLED = "true";
    assert.equal((await sendSandboxText({ to: "not-allowed", text: "test" })).reason, "recipient_mismatch");
    assert.equal((await sendSandboxText({ to: phone, text: " " })).reason, "invalid_reply");
    assert.equal((await dispatchWhatsappReply({ provider: "meta_whatsapp", to: phone, text: "no" })).sent, false);
    assert.equal((await sendMetaWhatsappTextReply({ to: phone, text: "no",
      graphBaseUrl: "http://127.0.0.1:" + mock.address().port })).reason, "whatsapp_credentials_not_configured");
    assert.equal((await dispatchWhatsappReply({ provider: "baileys_whatsapp", to: phone, text: "no" })).sent, false);
    await incoming(null, { ...message("wrong"), from: "123" }, { ...message("image"), type: "image" }, message("empty", " "));
    await status("unrelated", "read");
    assert.equal(calls.length, 0);
    const batch = { entry: [entry({ statuses: [] }, { messages: [message("a"), message("b", "stok telur")] }),
      entry({ messages: [message("c", "stok telur bebek")] })] };
    const responses = await Promise.all([post(batch), post(batch)]);
    assert.deepEqual(responses.map(r => r.status), [200, 200]);
    assert.equal(calls.length, 3);
    assert.ok(calls.every(m => m.to === phone && !m.recipient && m.text.body && m.recipient_type === "individual"));
    await status("out.1", "sent");
    await status("out.1", "delivered");
    await Promise.all(["read", "read", "sent"].map(s => status("out.1", s)));
    await status("out.2", "failed");
    early = true;
    await incoming(message("d", "__error_500_test__"));
    await incoming(message("e", "__empty_reply__"));
    await incoming(message("f"));
    assert.equal(calls.length, 5);
    assert.ok(calls.slice(3).every(m => m.text.body.includes("gangguan koneksi")));
    const records = await listWebhookDeliveries({ limit: 200 });
    const receipt = id => records.find(row => row.provider === "360dialog" && row.outbound_message_id === id);
    assert.equal(receipt("out.1").provider_status, "read");
    assert.equal(receipt("out.2").provider_status, "failed");
    assert.equal(receipt("out.4").provider_status, "delivered");
    assert.equal(receipt("out.4").delivery_status, "sent");
    assert.equal(receipt("out.2").delivery_status, "sent");

    const bsuid = "ID.fixture_123";
    process.env.D360_RECIPIENT_TYPE = "bsuid";
    process.env.D360_TEST_RECIPIENT = bsuid;
    await incoming(message("no-phone"));
    await incoming({ ...message("bs"), from: undefined, from_user_id: bsuid });
    assert.equal(calls.length, 6);
    assert.equal(calls.at(-1).recipient, bsuid);
    assert.ok(!("to" in calls.at(-1)));
    await status("out.6", "read", { recipient_user_id: bsuid });
    assert.equal((await pool.query("SELECT provider_status FROM d360_receipts WHERE message_id='out.6'")).rows[0].provider_status, "read");
    await pool.query("ALTER TABLE webhook_deliveries RENAME TO unavailable_ledger");
    try {
      assert.equal((await incoming({ ...message("db"), from_user_id: bsuid })).status, 503);
      assert.equal(calls.length, 6);
    } finally { await pool.query("ALTER TABLE unavailable_ledger RENAME TO webhook_deliveries"); }

    await pool.query("INSERT INTO chatbot_settings(id,auto_reply_stock_enabled) VALUES (1,false) ON CONFLICT(id) DO UPDATE SET auto_reply_stock_enabled=false");
    const fromBsuid = (id, text) => incoming({ ...message(id, text), from: undefined, from_user_id: bsuid });
    await fromBsuid("toggle", "stok telur");
    assert.match(calls.at(-1).text.body, /dinonaktifkan/);
    await pool.query("ALTER TABLE products RENAME TO unavailable_catalog");
    try {
      await fromBsuid("no-catalog", "harga telur");
      assert.match(calls.at(-1).text.body, /gangguan koneksi/);
    } finally { await pool.query("ALTER TABLE unavailable_catalog RENAME TO products"); }
    mode = "timeout";
    const beforeTimeout = calls.length;
    await fromBsuid("uncertain", "halo");
    await fromBsuid("uncertain", "halo");
    assert.equal(calls.length, beforeTimeout + 1);
    assert.equal((await pool.query("SELECT delivery_status FROM webhook_deliveries WHERE provider='360dialog' AND external_message_id='uncertain'")).rows[0].delivery_status, "unknown");

    for (mode of [400, 401, 403, 500, "network", "timeout", "invalid", "redirect", 429]) {
      const to = process.env.D360_TEST_RECIPIENT = "fixture-" + mode;
      const before = calls.length;
      const result = await sendSandboxText({ to, text: "fixture message" });
      assert.equal(calls.length, before + 1);
      assert.equal(result.status, [400, 401, 403, 429].includes(mode) ? "failed" : "unknown");
      if (typeof mode === "number") assert.equal(result.http_status, mode);
      if (mode === 429) assert.equal((await sendSandboxText({ to, text: "blocked" })).reason, "sandbox_disabled");
      assert.equal(calls.length, before + 1);
    }
    mode = 201;
    const originalFetch = globalThis.fetch;
    const space = "https://fixture-demo.hf.space";
    const expires = Math.floor(Date.now() / 1000) + 900;
    const proof = callbackProof(token, expires);
    const payload = { entry: [entry({ messages: [message("staging-1")] })] };
    const callback = (until, signed) => request("POST", endpoint + "?expires=" + until + "&proof=" + signed, payload);
    const beforeStaging = calls.length;
    let aiCalls = 0;
    let aiOptions;
    try {
      Object.assign(process.env, { RAILWAY_ENVIRONMENT_ID: "fixture", RAILWAY_ENVIRONMENT_NAME: "production",
        D360_STAGING_ENABLED: "true", D360_TEST_RECIPIENT: phone, D360_RECIPIENT_TYPE: "phone", AI_SERVICE_URL: space });
      assert.equal((await callback(expires, proof)).status, 404);
      process.env.RAILWAY_ENVIRONMENT_NAME = "Staging";
      process.env.D360_STAGING_ENABLED = "false";
      assert.equal((await callback(expires, proof)).status, 404);
      process.env.D360_STAGING_ENABLED = "true";
      for (const url of ["", "http://fixture.hf.space", space + ".example.org", space + "/path", "https://user@fixture.hf.space"]) {
        process.env.AI_SERVICE_URL = url;
        assert.equal(sandboxConfig().configured, false);
      }
      process.env.AI_SERVICE_URL = space;
      process.env.NODE_ENV = "production";
      process.env.D360_OUTBOUND_ENABLED = "false";
      assert.equal(sandboxConfig().configured, true);
      assert.equal(sandboxConfig().allowed, false);
      process.env.NODE_ENV = "test";
      process.env.D360_OUTBOUND_ENABLED = "true";
      // Use a separate mock identity: the phone fixture already exhausted its five slots.
      const stagingPhone = "6289990001112";
      process.env.D360_TEST_RECIPIENT = stagingPhone;
      payload.entry[0].changes[0].value.messages[0].from = stagingPhone;
      globalThis.fetch = async (url, options) => {
        if (url === space + "/ai/chatbot/respond") {
          aiCalls++;
          aiOptions = options;
          return Response.json({ success: true, data: { intent: "sapaan", source: "fixture", reply: "fixture reply" } });
        }
        if (!String(url).startsWith("http://127.0.0.1:")) throw new Error("nonlocal test URL");
        return originalFetch(url, options);
      };
      assert.equal((await post(payload)).status, 401);
      for (const until of [expires - 950, expires + 500]) {
        assert.equal((await callback(until, callbackProof(token, until))).status, 401);
      }
      assert.equal((await callback(expires, "invalid")).status, 401);
      assert.equal(aiCalls, 0);
      assert.equal((await callback(expires, proof)).status, 200);
      assert.equal((await callback(expires, proof)).status, 200);
      assert.equal(aiCalls, 1);
      assert.equal(aiOptions.redirect, "error");
      assert.ok(JSON.parse(aiOptions.body).products.length);
      assert.ok(!aiOptions.body.includes(stagingPhone));
      assert.equal(calls.length, beforeStaging + 1);
      assert.equal(calls.at(-1).text.body, "fixture reply");
      assert.equal(calls.at(-1).to, stagingPhone);
      console.log("OK: Railway Staging opt-in, production blocked, expiring callback and mock HF");
    } finally {
      globalThis.fetch = originalFetch;
      for (const name of ["NODE_ENV", "RAILWAY_ENVIRONMENT_NAME", "RAILWAY_ENVIRONMENT_ID", "AI_SERVICE_URL"]) {
        if (saved[name] === undefined) delete process.env[name];
        else process.env[name] = saved[name];
      }
    }
    for (const secret of [key, token, proof, phone, bsuid, "fixture message", "stok telur"]) {
      assert.ok(!logs.join("").includes(secret));
    }
    console.log("OK: 360dialog config, auth, batch, quota, receipts, AI, DB, phone/BSUID and outbound failures");
  } finally {
    console.info = previous;
    setSandboxMock(null);
    for (const name of Object.keys(process.env)) {
      if (!name.startsWith("D360_") && name !== "WHATSAPP_PROVIDER") continue;
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    mock.close();
  }
}
