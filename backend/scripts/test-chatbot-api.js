import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import http from "node:http";
import pg from "pg";

const useLiveAi = process.argv.includes("--live");
const sampleProducts = [
  {
    id: 1,
    sku: "TLR-RAK30",
    name: "Telur Ayam Ras 1 Rak",
    description: "Telur ayam ras segar isi 30 butir per rak",
    price: "58000.00",
    stock: "24.000",
    unit: "rak",
    is_active: true,
  },
  {
    id: 2,
    sku: "GUL-1KG",
    name: "Gula Pasir 1 kg",
    description: "Gula pasir putih kemasan 1 kg",
    price: "17500.00",
    stock: "40.000",
    unit: "kg",
    is_active: true,
  },
];

let mockAiRespondCalls = 0;

function formatRupiahMock(price) {
  return "Rp" + Number(price).toLocaleString("id-ID", { maximumFractionDigits: 0 });
}

function findProductInList(products, msg) {
  if (!Array.isArray(products)) return null;
  const active = products.filter((item) => item && item.is_active !== false);
  const tokens = msg
    .replace(/[^a-z0-9\s]/gi, " ")
    .toLowerCase()
    .split(/\s+/)
    .map((token) => {
      if (token === "telor") return "telur";
      if (token === "gulaa") return "gula";
      return token.replace(/([aeiou])\1+$/, "$1");
    })
    .filter((token) => token && !["harga", "stok", "berapa", "brp", "ada", "cek", "rahasia"].includes(token));

  let best = null;
  let bestScore = 0;
  for (const item of active) {
    const nameLower = String(item.name || "").toLowerCase();
    const matchedTokens = tokens.filter((token) => nameLower.includes(token)).length;
    if (matchedTokens > bestScore) {
      bestScore = matchedTokens;
      best = item;
    }
  }
  if (msg.includes("bebek") && !String(best?.name || "").toLowerCase().includes("bebek")) {
    return null;
  }
  return bestScore > 0 ? best : null;
}

function startMockAiServer() {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString("utf-8");
    const body = rawBody ? JSON.parse(rawBody) : {};

    res.setHeader("Content-Type", "application/json");

    if (req.method === "GET" && req.url === "/ai/health") {
      res.writeHead(200);
      res.end(
        JSON.stringify({
          success: true,
          message: "Mock AI Service OK",
          data: {
            status: "ok",
            model_loaded: true,
            model_name: "tfidf_linear_svc",
            gemini_configured: true,
          },
        }),
      );
      return;
    }

    if (req.method === "POST" && req.url === "/ai/predict-intent") {
      const msg = String(body.message || "").toLowerCase();
      const intent = msg.includes("harga")
        ? "cek_harga"
        : msg.includes("stok") || msg.includes("telor") || msg.includes("telur")
          ? "cek_stok"
          : msg.includes("pesan")
            ? "format_pesanan"
            : msg.includes("halo")
              ? "sapaan"
              : "lainnya";
      res.writeHead(200);
      res.end(
        JSON.stringify({
          success: true,
          message: "Prediksi intent berhasil",
          data: {
            original_message: body.message,
            normalized_message: msg.replace("telor", "telur"),
            intent,
            confidence: 0.95,
            scores: { [intent]: 0.95 },
          },
        }),
      );
      return;
    }

    if (req.method === "POST" && req.url === "/ai/chatbot/respond") {
      mockAiRespondCalls += 1;
      const msg = String(body.message || "").toLowerCase();
      if (msg === "__empty_reply__") {
        res.end(JSON.stringify({ success: true, data: { reply: " " } }));
        return;
      }

      if (msg.includes("__timeout_test__")) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (msg.includes("__error_500_test__")) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, message: "Internal AI Error" }));
        return;
      }

      if (Array.isArray(body.products)) {
        const invalidProduct = body.products.find((item) => Number(item?.price) < 0);
        if (invalidProduct) {
          res.writeHead(422);
          res.end(
            JSON.stringify({
              success: false,
              message: "products.0.price: Harga produk tidak boleh bernilai negatif.",
              data: null,
            }),
          );
          return;
        }
      }

      if (msg.includes("stok") && body.auto_reply_stock_enabled === false) {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            message: "Respons chatbot berhasil dibuat",
            data: {
              intent: "cek_stok",
              confidence: 0.96,
              reply: "Mohon maaf, fitur jawaban stok otomatis sedang dinonaktifkan sementara. Pemilik toko akan membalas secara manual.",
              source: "fallback_rule",
              fallback_used: false,
              fallback_reason: "auto_reply_stock_disabled",
              query_status: "not_applicable",
              matched_product: null,
              auto_reply_stock_enabled: false,
              disclaimer_included: false,
            },
          }),
        );
        return;
      }

      if (msg.includes("harga") || msg.includes("stok")) {
        const intent = msg.includes("harga") ? "cek_harga" : "cek_stok";
        const matched = findProductInList(body.products, msg);
        if (!matched) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              success: true,
              message: "Respons chatbot berhasil dibuat",
              data: {
                intent,
                confidence: 0.91,
                reply: "Maaf, produk tersebut belum ditemukan pada katalog aktif kami. Silakan konfirmasi langsung ke pemilik toko.",
                source: body.simulate_failure ? "fallback_rule" : "gemini",
                fallback_used: Boolean(body.simulate_failure),
                fallback_reason: body.simulate_failure ? "simulated_failure" : null,
                query_status: "not_found",
                matched_product: null,
                auto_reply_stock_enabled: Boolean(body.auto_reply_stock_enabled),
                disclaimer_included: false,
              },
            }),
          );
          return;
        }

        const formattedPrice = formatRupiahMock(matched.price);
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            message: "Respons chatbot berhasil dibuat",
            data: {
              intent,
              confidence: 0.96,
              reply:
                intent === "cek_harga"
                  ? `Harga ${matched.name} saat ini ${formattedPrice}/${matched.unit} dengan status stok tersedia (perkiraan, mohon konfirmasi pemilik).`
                  : `Stok ${matched.name} berstatus tersedia (perkiraan ${Number(matched.stock)} ${matched.unit}).`,
              source: body.simulate_failure ? "fallback_rule" : "gemini",
              fallback_used: Boolean(body.simulate_failure),
              fallback_reason: body.simulate_failure ? "simulated_failure" : null,
              query_status: "matched",
              matched_product: {
                id: matched.id,
                sku: matched.sku ?? null,
                name: matched.name,
                price: Number(matched.price),
                formatted_price: formattedPrice,
                stock: Number(matched.stock),
                unit: matched.unit,
                stock_status: Number(matched.stock) > 0 ? "tersedia" : "habis",
                is_active: true,
              },
              auto_reply_stock_enabled: Boolean(body.auto_reply_stock_enabled),
              disclaimer_included: true,
            },
          }),
        );
        return;
      }

      if (msg.includes("halo")) {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            message: "Respons chatbot berhasil dibuat",
            data: {
              intent: "sapaan",
              confidence: 0.94,
              reply: "Halo! Selamat datang di Toko Indo Telur.",
              source: "gemini",
              fallback_used: false,
              fallback_reason: null,
              query_status: "not_applicable",
              matched_product: null,
              auto_reply_stock_enabled: Boolean(body.auto_reply_stock_enabled),
              disclaimer_included: false,
            },
          }),
        );
        return;
      }

      if (msg.includes("pesan")) {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            message: "Respons chatbot berhasil dibuat",
            data: {
              intent: "format_pesanan",
              confidence: 0.92,
              reply: "Format pemesanan: Nama/Toko, Daftar Barang & Jumlah, Alamat Pengantaran.",
              source: "gemini",
              fallback_used: false,
              fallback_reason: null,
              query_status: "not_applicable",
              matched_product: null,
              auto_reply_stock_enabled: Boolean(body.auto_reply_stock_enabled),
              disclaimer_included: false,
            },
          }),
        );
        return;
      }

      res.writeHead(200);
      res.end(
        JSON.stringify({
          success: true,
          message: "Respons chatbot berhasil dibuat",
          data: {
            intent: "lainnya",
            confidence: 0.85,
            reply: "Mohon maaf, pesan Anda di luar cakupan otomatis kami. Pemilik toko akan segera membantu membalas.",
            source: "fallback_rule",
            fallback_used: false,
            fallback_reason: null,
            query_status: "not_applicable",
            matched_product: null,
            auto_reply_stock_enabled: Boolean(body.auto_reply_stock_enabled),
            disclaimer_included: false,
          },
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ success: false, message: "Not found" }));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

function signMetaPayload(rawText, appSecret) {
  const digest = crypto
    .createHmac("sha256", appSecret)
    .update(rawText, "utf8")
    .digest("hex");
  return `sha256=${digest}`;
}

const originalAiUrl = process.env.AI_SERVICE_URL;
const originalAiTimeout = process.env.AI_SERVICE_TIMEOUT_MS;
const originalOutboundTimeout = process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS;
const originalVerifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
const originalAppSecret = process.env.WHATSAPP_APP_SECRET;
const originalAccessToken = process.env.WHATSAPP_ACCESS_TOKEN;
const originalPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
const originalPgOptions = process.env.PGOPTIONS;
const originalChatbotStockSetting = process.env.CHATBOT_AUTO_REPLY_STOCK_ENABLED;
const originalAdminApiKey = process.env.CHATBOT_ADMIN_API_KEY;
const originalSimulatorEnabled = process.env.CHATBOT_SIMULATOR_ENABLED;
const originalNodeEnv = process.env.NODE_ENV;

const testVerifyToken = "test-wa-verify-token";
const testAppSecret = "test-wa-app-secret-only-for-test";
const testAdminApiKey = "test-chatbot-admin-key-only-for-test";

let mockAi;
let adminPool;
let schema;
let schemaCreated = false;
let pool;
let server;
let reloadedPool;

if (process.env.PGDATABASE) {
  adminPool = new pg.Pool({
    host: process.env.PGHOST || "localhost",
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
  });
  schema = "chatbot_test_" + crypto.randomUUID().replaceAll("-", "");
  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  process.env.PGOPTIONS = "-c search_path=" + schema;
}

if (!useLiveAi) {
  mockAi = await startMockAiServer();
  process.env.AI_SERVICE_URL = mockAi.url;
} else {
  process.env.AI_SERVICE_URL =
    process.env.AI_SERVICE_URL || "https://winsencoded-toko-indo-telur-ai.hf.space";
}

process.env.WHATSAPP_PROVIDER = "meta";
process.env.WHATSAPP_VERIFY_TOKEN = testVerifyToken;
process.env.WHATSAPP_APP_SECRET = testAppSecret;
process.env.WHATSAPP_ACCESS_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.CHATBOT_ADMIN_API_KEY = testAdminApiKey;
process.env.CHATBOT_SIMULATOR_ENABLED = "true";
process.env.CHATBOT_AUTO_REPLY_STOCK_ENABLED = "true";
process.env.NODE_ENV = "test";

({ pool } = await import("../src/config/database.js"));
const {
  beginOrInspectWebhookDelivery,
  getChatbotSettingsState,
  getWebhookDeliveryById,
  recoverStaleWebhookDeliveries,
  requestChatbotRespond,
  resetProcessedWebhookMessages,
  setTestProviderEndpoints,
} = await import("../src/services/chatbot.service.js");

resetProcessedWebhookMessages();
setTestProviderEndpoints();

if (schemaCreated) {
  const { rows: [target] } = await pool.query("SELECT current_schema() AS name");
  assert.equal(target.name, schema, "Chatbot test DB operations must stay in isolated schema.");
  for (const filename of [
    "001_initial_schema.sql",
    "002_dashboard.sql",
    "003_payment_workflow.sql",
    "004_fix_payment_state_constraint.sql",
    "005_webhook_deliveries.sql",
    "006_product_units.sql",
    "007_webhook_processing_recovery.sql",
    "011_chatbot_settings.sql",
    "015_baileys_provider.sql",
    "016_360dialog_sandbox.sql",
  ]) {
    await pool.query(
      await readFile(new URL("../src/database/migrations/" + filename, import.meta.url), "utf8"),
    );
  }
  await pool.query("DELETE FROM chatbot_settings");
  const activeProduct = await pool.query(
    `INSERT INTO products (sku, name, description, category, price, unit, is_active)
     VALUES ('TLR-RAK30', 'Telur Ayam Ras 1 Rak', 'Telur ayam ras segar isi 30 butir per rak', 'Telur', 58000.00, 'rak', TRUE)
     RETURNING id`,
  );
  await pool.query(
    `INSERT INTO stock_movements (product_id, movement_type, quantity_change, notes)
     VALUES ($1, 'restock', 24, 'Stok awal uji chatbot read-only')`,
    [activeProduct.rows[0].id],
  );
  await pool.query(
    `INSERT INTO products (sku, name, description, category, price, unit, is_active)
     VALUES ('TLR-NONAKTIF', 'Telur Bebek Nonaktif', 'Produk arsip tidak aktif', 'Telur', 75000.00, 'rak', FALSE)`,
  );
}

const { app } = await import("../src/server.js");
server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

async function request(method, path, body, { headers = {}, rawText } = {}) {
  const finalHeaders = { ...headers };
  let finalBody;
  if (rawText !== undefined) {
    finalBody = rawText;
    if (!finalHeaders["Content-Type"]) {
      finalHeaders["Content-Type"] = "application/json";
    }
  } else if (body !== undefined) {
    finalBody = JSON.stringify(body);
    if (!finalHeaders["Content-Type"]) {
      finalHeaders["Content-Type"] = "application/json";
    }
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: Object.keys(finalHeaders).length ? finalHeaders : undefined,
    body: finalBody,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, text, body: json };
}

function adminRequest(method, path, body, options = {}) {
  return request(method, path, body, {
    ...options,
    headers: {
      Authorization: `Bearer ${testAdminApiKey}`,
      ...options.headers,
    },
  });
}

try {
  console.log(`Testing Express chatbot routes against ${useLiveAi ? "LIVE" : "MOCK"} AI (${process.env.AI_SERVICE_URL})...`);

  // 1. Health check & no secret leak
  const health = await request("GET", "/api/chatbot/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.success, true);
  assert.equal(health.body.data.ai_service_reachable, true);
  assert.equal(health.body.data.whatsapp_verify_token_configured, true);
  assert.equal(health.body.data.whatsapp_app_secret_configured, true);
  assert.ok(!health.text.includes(testVerifyToken));
  assert.ok(!health.text.includes(testAppSecret));
  console.log("OK: GET /api/chatbot/health (AI reachable + no secrets exposed)");

  // 2. Admin API key protection and settings toggle (Risiko #3)
  const missingAdminKey = await request("GET", "/api/chatbot/settings");
  assert.equal(missingAdminKey.status, 401);
  assert.ok(!missingAdminKey.text.includes(testAdminApiKey));

  const unauthenticatedAdminRoutes = [
    ["PUT", "/api/chatbot/settings", { auto_reply_stock_enabled: true }],
    ["POST", "/api/chatbot/respond", { message: "halo" }],
    ["GET", "/api/chatbot/deliveries"],
    ["GET", "/api/chatbot/deliveries/1"],
    ["POST", "/api/chatbot/deliveries/1/retry", {}],
    ["POST", "/api/chatbot/deliveries/recover-stale", {}],
  ];
  for (const [method, path, body] of unauthenticatedAdminRoutes) {
    const response = await request(method, path, body);
    assert.equal(response.status, 401, `${method} ${path} must require an admin API key`);
    assert.ok(!response.text.includes(testAdminApiKey));
  }

  const incorrectAdminKey = await request("GET", "/api/chatbot/settings", undefined, {
    headers: { Authorization: "Bearer incorrect-admin-key" },
  });
  assert.equal(incorrectAdminKey.status, 401);

  const configuredAdminKey = await adminRequest("GET", "/api/chatbot/settings");
  assert.equal(configuredAdminKey.status, 200);
  assert.equal(configuredAdminKey.body.success, true);
  assert.equal(configuredAdminKey.body.data.auto_reply_stock_enabled, true);
  assert.equal(configuredAdminKey.body.data.updated_at, null);
  assert.ok(!configuredAdminKey.text.includes(testAdminApiKey));

  const savedAdminKey = process.env.CHATBOT_ADMIN_API_KEY;
  delete process.env.CHATBOT_ADMIN_API_KEY;
  const unconfiguredAdminKey = await request("GET", "/api/chatbot/settings");
  assert.equal(unconfiguredAdminKey.status, 503);
  process.env.CHATBOT_ADMIN_API_KEY = savedAdminKey;

  const badSetting = await adminRequest("PUT", "/api/chatbot/settings", {
    auto_reply_stock_enabled: "bukan-boolean",
  });
  assert.equal(badSetting.status, 400);
  assert.equal(badSetting.body.success, false);

  const disableStock = await adminRequest("PUT", "/api/chatbot/settings", {
    auto_reply_stock_enabled: false,
  });
  assert.equal(disableStock.status, 200);
  assert.equal(disableStock.body.data.auto_reply_stock_enabled, false);

  const persistedSetting = await pool.query(
    "SELECT auto_reply_stock_enabled FROM chatbot_settings WHERE id = 1",
  );
  assert.equal(persistedSetting.rows[0].auto_reply_stock_enabled, false);

  reloadedPool = new pg.Pool({
    host: process.env.PGHOST || "localhost",
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
  });
  const reloadedSettings = await getChatbotSettingsState(reloadedPool);
  assert.equal(reloadedSettings.auto_reply_stock_enabled, false);
  assert.ok(reloadedSettings.updated_at);

  await pool.query("ALTER TABLE chatbot_settings RENAME TO chatbot_settings_unavailable");
  try {
    const failedSettingsRead = await adminRequest("GET", "/api/chatbot/settings");
    assert.equal(failedSettingsRead.status, 500);
    assert.equal(failedSettingsRead.body.success, false);

    const failedSettingsWrite = await adminRequest("PUT", "/api/chatbot/settings", {
      auto_reply_stock_enabled: true,
    });
    assert.equal(failedSettingsWrite.status, 500);
    assert.equal(failedSettingsWrite.body.success, false);
  } finally {
    await pool.query("ALTER TABLE chatbot_settings_unavailable RENAME TO chatbot_settings");
  }

  const unavailableDbPool = {
    query: async () => {
      const error = new Error("database unavailable in test");
      error.code = "ECONNREFUSED";
      throw error;
    },
  };
  await assert.rejects(
    () => getChatbotSettingsState(unavailableDbPool),
    /database unavailable in test/,
  );
  await assert.rejects(
    () => requestChatbotRespond({
      message: "stok telur ada?",
      products: sampleProducts,
      dbPool: unavailableDbPool,
    }),
    /database unavailable in test/,
  );

  const stockWhenDisabled = await adminRequest("POST", "/api/chatbot/respond", {
    message: "stok telur ada?",
    products: sampleProducts,
  });
  assert.equal(stockWhenDisabled.status, 200);
  assert.equal(stockWhenDisabled.body.data.intent, "cek_stok");
  assert.equal(stockWhenDisabled.body.data.auto_reply_stock_enabled, false);
  assert.equal(stockWhenDisabled.body.data.fallback_reason, "auto_reply_stock_disabled");

  await adminRequest("PUT", "/api/chatbot/settings", { auto_reply_stock_enabled: true });
  const stockWhenEnabled = await adminRequest("POST", "/api/chatbot/respond", {
    message: "stok telur ada?",
    products: sampleProducts,
  });
  assert.equal(stockWhenEnabled.status, 200);
  assert.equal(stockWhenEnabled.body.data.intent, "cek_stok");
  assert.equal(stockWhenEnabled.body.data.auto_reply_stock_enabled, true);
  assert.equal(stockWhenEnabled.body.data.query_status, "matched");
  console.log("OK: Admin API key protection + PostgreSQL chatbot settings default, persistence, reload & failure handling");

  // 3. Predict intent valid & invalid (TC-10 through backend; requires admin API key)
  const unauthIntent = await request("POST", "/api/chatbot/predict-intent", { message: "halo" });
  assert.equal(unauthIntent.status, 401);

  const invalidIntentEmpty = await adminRequest("POST", "/api/chatbot/predict-intent", { message: "   " });
  assert.equal(invalidIntentEmpty.status, 400);
  assert.equal(invalidIntentEmpty.body.success, false);

  const invalidIntentType = await adminRequest("POST", "/api/chatbot/predict-intent", { message: 12345 });
  assert.equal(invalidIntentType.status, 400);

  const invalidIntentTooLong = await adminRequest("POST", "/api/chatbot/predict-intent", {
    message: "a".repeat(2001),
  });
  assert.equal(invalidIntentTooLong.status, 400);

  const validIntent = await adminRequest("POST", "/api/chatbot/predict-intent", {
    message: "stok telor ada?",
  });
  assert.equal(validIntent.status, 200);
  assert.equal(validIntent.body.data.intent, "cek_stok");
  console.log("OK: POST /api/chatbot/predict-intent (auth + valid + invalid)");

  // 4. Respond chatbot scenarios & input validation (TC-07, TC-08, TC-10)
  const invalidRespond = await adminRequest("POST", "/api/chatbot/respond", { message: "" });
  assert.equal(invalidRespond.status, 400);

  const invalidProductsType = await adminRequest("POST", "/api/chatbot/respond", {
    message: "halo",
    products: "bukan-array",
  });
  assert.equal(invalidProductsType.status, 400);

  const invalidFlagType = await adminRequest("POST", "/api/chatbot/respond", {
    message: "halo",
    use_generative: "false",
  });
  assert.equal(invalidFlagType.status, 400);

  const invalidSimulateFlag = await adminRequest("POST", "/api/chatbot/respond", {
    message: "halo",
    simulate_failure: "false",
  });
  assert.equal(invalidSimulateFlag.status, 400);

  const invalidProductSchema = await adminRequest("POST", "/api/chatbot/respond", {
    message: "harga gula berapa?",
    products: [{ id: 1, name: "Gula", price: -500, stock: 5, unit: "kg", is_active: true }],
  });
  assert.equal(invalidProductSchema.status, 422);

  const greetingRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "halo",
    products: sampleProducts,
  });
  assert.equal(greetingRes.status, 200);
  assert.equal(greetingRes.body.data.intent, "sapaan");

  const orderRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "mau pesan",
    products: sampleProducts,
  });
  assert.equal(orderRes.status, 200);
  assert.equal(orderRes.body.data.intent, "format_pesanan");

  const priceRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "harga gulaa berapa?",
    products: sampleProducts,
  });
  assert.equal(priceRes.status, 200);
  assert.equal(priceRes.body.data.intent, "cek_harga");
  assert.ok(priceRes.body.data.reply.includes("17.500"));

  const unknownIntentRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "asdfghjkl 12345",
    products: sampleProducts,
  });
  assert.equal(unknownIntentRes.status, 200);
  assert.equal(unknownIntentRes.body.data.intent, "lainnya");

  const notFoundProductRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "stok emas batangan ada?",
    products: sampleProducts,
  });
  assert.equal(notFoundProductRes.status, 200);
  assert.equal(notFoundProductRes.body.data.query_status, "not_found");

  const simFailRes = await adminRequest("POST", "/api/chatbot/respond", {
    message: "harga gula berapa?",
    products: sampleProducts,
    simulate_failure: true,
  });
  assert.equal(simFailRes.status, 200);
  assert.equal(simFailRes.body.data.source, "fallback_rule");
  assert.equal(simFailRes.body.data.fallback_used, true);
  console.log("OK: POST /api/chatbot/respond (intents, validation, unknown fallback, simulate_failure)");

  // 5. Read-only PostgreSQL catalog check (BR-08) without products in payload
  if (schemaCreated) {
    const pgPriceRes = await adminRequest("POST", "/api/chatbot/respond", {
      message: "harga telur ayam berapa?",
    });
    assert.equal(pgPriceRes.status, 200);
    assert.equal(pgPriceRes.body.data.backend_catalog_source, "postgres_readonly");
    assert.equal(pgPriceRes.body.data.query_status, "matched");
    assert.equal(pgPriceRes.body.data.matched_product?.name, "Telur Ayam Ras 1 Rak");
    assert.ok(pgPriceRes.body.data.reply.includes("58.000"));

    const pgInactiveRes = await adminRequest("POST", "/api/chatbot/respond", {
      message: "harga telur bebek nonaktif berapa?",
    });
    assert.equal(pgInactiveRes.status, 200);
    assert.equal(pgInactiveRes.body.data.backend_catalog_source, "postgres_readonly");
    assert.equal(pgInactiveRes.body.data.query_status, "not_found");

    const { rows: [stockCheck] } = await pool.query(
      "SELECT stock FROM products WHERE sku = 'TLR-RAK30'",
    );
    const { rows: [txCount] } = await pool.query("SELECT COUNT(*)::int AS count FROM transactions");
    const { rows: [mvCount] } = await pool.query("SELECT COUNT(*)::int AS count FROM stock_movements");
    assert.equal(stockCheck.stock, "24.000");
    assert.equal(txCount.count, 0);
    assert.equal(mvCount.count, 1);
    console.log("OK: PostgreSQL read-only active catalog lookup (BR-08 verified in isolated schema)");
  }

  // 6. WhatsApp Webhook GET verification
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  const unconfiguredVerify = await request(
    "GET",
    "/api/chatbot/webhook?hub.mode=subscribe&hub.verify_token=test&hub.challenge=12345",
  );
  assert.equal(unconfiguredVerify.status, 503);
  process.env.WHATSAPP_VERIFY_TOKEN = testVerifyToken;

  const badVerify = await request(
    "GET",
    "/api/chatbot/webhook?hub.mode=subscribe&hub.verify_token=salah&hub.challenge=12345",
  );
  assert.equal(badVerify.status, 403);

  const okVerify = await request(
    "GET",
    `/api/chatbot/webhook?hub.mode=subscribe&hub.verify_token=${testVerifyToken}&hub.challenge=CHALLENGE_OK`,
  );
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.text, "CHALLENGE_OK");
  console.log("OK: GET /api/chatbot/webhook verification (503 unconfigured, 403 invalid, 200 valid)");

  // 7. WhatsApp Webhook POST Meta HMAC SHA-256 signature verification
  const metaPayloadObj = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "wamid.test-001",
                  from: "6280000000001",
                  type: "text",
                  text: { body: "halo" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const metaRaw = JSON.stringify(metaPayloadObj);

  delete process.env.WHATSAPP_APP_SECRET;
  const metaNoSecretConfigured = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaRaw, testAppSecret) },
  });
  assert.equal(metaNoSecretConfigured.status, 503);
  process.env.WHATSAPP_APP_SECRET = testAppSecret;

  const metaMissingSig = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
  });
  assert.equal(metaMissingSig.status, 401);

  const metaInvalidSig = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
    headers: { "X-Hub-Signature-256": "sha256=" + "0".repeat(64) },
  });
  assert.equal(metaInvalidSig.status, 401);

  const metaMalformedSig = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
    headers: { "X-Hub-Signature-256": "invalid-format" },
  });
  assert.equal(metaMalformedSig.status, 401);

  const metaTamperedBody = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw.replace("halo", "stok"),
    headers: { "X-Hub-Signature-256": signMetaPayload(metaRaw, testAppSecret) },
  });
  assert.equal(metaTamperedBody.status, 401);

  const callsBeforeValidMeta = mockAiRespondCalls;
  const metaWebhook = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaRaw, testAppSecret) },
  });
  assert.equal(metaWebhook.status, 200);
  assert.equal(metaWebhook.body.data.provider, "meta_whatsapp");
  assert.equal(metaWebhook.body.data.delivery.delivery_mode, "simulator");
  assert.equal(metaWebhook.body.data.chatbot.intent, "sapaan");
  if (!useLiveAi) {
    assert.equal(mockAiRespondCalls, callsBeforeValidMeta + 1);
  }

  // Duplicate Meta message must be ignored without calling AI again
  const duplicateMetaWebhook = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaRaw, testAppSecret) },
  });
  assert.equal(duplicateMetaWebhook.status, 200);
  assert.equal(duplicateMetaWebhook.body.data.ignored, true);
  assert.equal(duplicateMetaWebhook.body.data.duplicate, true);
  assert.equal(duplicateMetaWebhook.body.data.reason, "duplicate_message");
  if (!useLiveAi) {
    assert.equal(mockAiRespondCalls, callsBeforeValidMeta + 1);
  }

  // Signed Meta status event (no user messages)
  const metaStatusRaw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { statuses: [{ id: "wamid.s1", status: "delivered" }] } }] }],
  });
  const metaStatusRes = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaStatusRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaStatusRaw, testAppSecret) },
  });
  assert.equal(metaStatusRes.status, 200);
  assert.equal(metaStatusRes.body.data.ignored, true);
  assert.equal(metaStatusRes.body.data.reason, "no_user_messages");

  // Signed Meta unsupported message type (image)
  const metaImageRaw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [{ id: "wamid.img-1", from: "6280000000001", type: "image" }],
            },
          },
        ],
      },
    ],
  });
  const metaImageRes = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaImageRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaImageRaw, testAppSecret) },
  });
  assert.equal(metaImageRes.status, 200);
  assert.equal(metaImageRes.body.data.ignored, true);
  assert.equal(metaImageRes.body.data.reason, "unsupported_message_type:image");

  // Signed Meta empty text message rejected (400)
  const metaEmptyTextRaw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [{ id: "wamid.empty-1", from: "6280000000001", type: "text", text: { body: "   " } }],
            },
          },
        ],
      },
    ],
  });
  const metaEmptyTextRes = await request("POST", "/api/chatbot/webhook", undefined, {
    rawText: metaEmptyTextRaw,
    headers: { "X-Hub-Signature-256": signMetaPayload(metaEmptyTextRaw, testAppSecret) },
  });
  assert.equal(metaEmptyTextRes.status, 400);
  console.log("OK: POST /api/chatbot/webhook Meta signature (503/401/200), dedup, status & unsupported type");

  // 8. Simulator is opt-in outside production; signed Meta webhooks remain public
  process.env.CHATBOT_SIMULATOR_ENABLED = "false";
  const simulatorDisabled = await request("POST", "/api/chatbot/webhook", {
    message: "mau pesan",
    sender_id: "sim-disabled",
  });
  assert.equal(simulatorDisabled.status, 403);

  process.env.CHATBOT_SIMULATOR_ENABLED = "true";
  const simWebhook = await request("POST", "/api/chatbot/webhook", {
    message: "mau pesan",
    sender_id: "sim-01",
    products: sampleProducts,
  });
  assert.equal(simWebhook.status, 200);
  assert.equal(simWebhook.body.data.provider, "simulator");
  assert.equal(simWebhook.body.data.chatbot.intent, "format_pesanan");

  process.env.NODE_ENV = "production";
  const simulatorInProduction = await request("POST", "/api/chatbot/webhook", {
    message: "mau pesan",
    sender_id: "sim-production",
  });
  assert.equal(simulatorInProduction.status, 403);
  process.env.NODE_ENV = "test";

  const unrecognizedWebhook = await request("POST", "/api/chatbot/webhook", {
    unknown_field: "value",
  });
  assert.equal(unrecognizedWebhook.status, 400);
  console.log("OK: Simulator opt-in, production restriction & unrecognized webhook handling");

  // 9. Delivery reliability, retry, & outbox persistence (local mock Meta Graph API)
  if (!useLiveAi) {
    const err500Res = await adminRequest("POST", "/api/chatbot/respond", {
      message: "__error_500_test__",
      products: sampleProducts,
    });
    assert.equal(err500Res.status, 200);
    assert.equal(err500Res.body.data.source, "backend_fallback");
    assert.equal(err500Res.body.data.fallback_used, true);
    assert.equal(err500Res.body.data.fallback_reason, "ai_service_http_500");

    process.env.AI_SERVICE_TIMEOUT_MS = "50";
    const timeoutRes = await adminRequest("POST", "/api/chatbot/respond", {
      message: "__timeout_test__",
      products: sampleProducts,
    });
    assert.equal(timeoutRes.status, 200);
    assert.equal(timeoutRes.body.data.source, "backend_fallback");
    assert.equal(timeoutRes.body.data.fallback_used, true);
    assert.equal(timeoutRes.body.data.fallback_reason, "AI_TIMEOUT");
    process.env.AI_SERVICE_TIMEOUT_MS = "20000";

    process.env.AI_SERVICE_URL = "http://127.0.0.1:1";
    const downRes = await adminRequest("POST", "/api/chatbot/respond", {
      message: "halo",
      products: sampleProducts,
    });
    assert.equal(downRes.status, 200);
    assert.equal(downRes.body.data.source, "backend_fallback");
    assert.equal(downRes.body.data.fallback_used, true);
    process.env.AI_SERVICE_URL = mockAi.url;
    console.log("OK: Backend emergency fallback (HTTP 500, AI_TIMEOUT, AI_UNREACHABLE)");

    // Local mock Meta Graph API server
    let mockMetaSendCalls = 0;
    const metaPhoneMode = new Map();

    const mockProviderServer = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.setHeader("Content-Type", "application/json");

      mockMetaSendCalls += 1;
      const phoneIdMatch = /\/([^/]+)\/messages$/.exec(req.url);
      const phoneId = phoneIdMatch?.[1] || "ok";
      const mode = metaPhoneMode.get(phoneId) || phoneId;

      if (mode === "timeout") {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (mode === "400" || mode === "401" || mode === "429" || mode === "500") {
        const statusCode = Number(mode);
        res.writeHead(statusCode);
        res.end(JSON.stringify({ error: { message: `Meta error ${statusCode}` } }));
        return;
      }
      res.writeHead(200);
      res.end(JSON.stringify({
        messaging_product: "whatsapp",
        messages: [{ id: `wamid.out.${mockMetaSendCalls}` }],
      }));
    });
    await new Promise((resolve) => mockProviderServer.listen(0, "127.0.0.1", resolve));
    const mockProviderUrl = `http://127.0.0.1:${mockProviderServer.address().port}`;
    setTestProviderEndpoints({
      metaGraphBaseUrl: mockProviderUrl,
    });

    try {
      process.env.WHATSAPP_ACCESS_TOKEN = "test-wa-access-token";

      function buildSignedMeta(wamid, textBody = "halo") {
        const raw = JSON.stringify({
          object: "whatsapp_business_account",
          entry: [{
            changes: [{
              value: {
                messages: [{
                  id: wamid,
                  from: "6281111111111",
                  type: "text",
                  text: { body: textBody },
                }],
              },
            }],
          }],
        });
        return { raw, headers: { "X-Hub-Signature-256": signMetaPayload(raw, testAppSecret) } };
      }

      // 9.1 Meta delivery success -> sent, outbound_message_id saved, recipient_ref cleared, not resent
      process.env.WHATSAPP_PHONE_NUMBER_ID = "ok";
      const msgOk = buildSignedMeta("wamid.dlv.ok");
      const okRes = await request("POST", "/api/chatbot/webhook", undefined, {
        rawText: msgOk.raw,
        headers: msgOk.headers,
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.body.data.delivery.sent, true);
      assert.equal(okRes.body.data.delivery.status, "sent");
      assert.ok(okRes.body.data.delivery.outbound_message_id);
      assert.equal(okRes.body.data.delivery_record.delivery_status, "sent");
      assert.equal(okRes.body.data.delivery_record.attempt_count, 1);

      if (schemaCreated) {
        const { rows: [rowOk] } = await pool.query(
          "SELECT recipient_ref, outbound_message_id FROM webhook_deliveries WHERE external_message_id = 'wamid.dlv.ok'",
        );
        assert.equal(rowOk.recipient_ref, null);
        assert.ok(rowOk.outbound_message_id);
      }

      const callsAfterOk = mockMetaSendCalls;
      const aiCallsAfterOk = mockAiRespondCalls;
      const okDup = await request("POST", "/api/chatbot/webhook", undefined, {
        rawText: msgOk.raw,
        headers: msgOk.headers,
      });
      assert.equal(okDup.status, 200);
      assert.equal(okDup.body.data.duplicate, true);
      assert.equal(okDup.body.data.reason, "already_sent");
      assert.equal(mockMetaSendCalls, callsAfterOk);
      assert.equal(mockAiRespondCalls, aiCallsAfterOk);

      const retrySentDenied = await adminRequest(
        "POST",
        `/api/chatbot/deliveries/${okRes.body.data.delivery_record.id}/retry`,
        {},
      );
      assert.equal(retrySentDenied.status, 409);

      // 9.2 Meta HTTP 400 & 401 -> definitive failed, no auto-retry
      for (const code of ["400", "401"]) {
        process.env.WHATSAPP_PHONE_NUMBER_ID = code;
        const msgDef = buildSignedMeta(`wamid.dlv.${code}`);
        const defRes = await request("POST", "/api/chatbot/webhook", undefined, {
          rawText: msgDef.raw,
          headers: msgDef.headers,
        });
        assert.equal(defRes.status, 200);
        assert.equal(defRes.body.data.delivery.sent, false);
        assert.equal(defRes.body.data.delivery.status, "failed");
        assert.equal(defRes.body.data.delivery.failure_kind, "definitive");
        assert.equal(defRes.body.data.delivery_record.delivery_status, "failed");
        assert.equal(defRes.body.data.delivery_record.last_http_status, Number(code));

        const callsBeforeDup = mockMetaSendCalls;
        const defDup = await request("POST", "/api/chatbot/webhook", undefined, {
          rawText: msgDef.raw,
          headers: msgDef.headers,
        });
        assert.equal(defDup.status, 200);
        assert.equal(defDup.body.data.reason, "delivery_failed_definitively");
        assert.equal(mockMetaSendCalls, callsBeforeDup);

        const retryFailedDenied = await adminRequest(
          "POST",
          `/api/chatbot/deliveries/${defRes.body.data.delivery_record.id}/retry`,
          {},
        );
        assert.equal(retryFailedDenied.status, 409);
      }

      // 9.3 Meta HTTP 429 & 500 -> temporary pending, retry reuses saved AI reply without calling AI again
      for (const code of ["429", "500"]) {
        process.env.WHATSAPP_PHONE_NUMBER_ID = code;
        const msgTmp = buildSignedMeta(`wamid.dlv.${code}`);
        const aiBeforeTmp = mockAiRespondCalls;
        const tmpRes = await request("POST", "/api/chatbot/webhook", undefined, {
          rawText: msgTmp.raw,
          headers: msgTmp.headers,
        });
        assert.equal(tmpRes.status, 200);
        assert.equal(tmpRes.body.data.delivery.sent, false);
        assert.equal(tmpRes.body.data.delivery.status, "pending");
        assert.equal(tmpRes.body.data.delivery.failure_kind, "temporary");
        assert.equal(tmpRes.body.data.delivery_record.delivery_status, "pending");
        assert.equal(tmpRes.body.data.delivery_record.has_reply_text, true);
        assert.equal(mockAiRespondCalls, aiBeforeTmp + 1);

        // Provider recovers -> webhook retry must NOT call AI again and must succeed
        process.env.WHATSAPP_PHONE_NUMBER_ID = "ok";
        const retryRes = await request("POST", "/api/chatbot/webhook", undefined, {
          rawText: msgTmp.raw,
          headers: msgTmp.headers,
        });
        assert.equal(retryRes.status, 200);
        assert.equal(retryRes.body.data.retried, true);
        assert.equal(retryRes.body.data.ai_reused, true);
        assert.equal(retryRes.body.data.delivery.sent, true);
        assert.equal(retryRes.body.data.delivery_record.delivery_status, "sent");
        assert.equal(retryRes.body.data.delivery_record.attempt_count, 2);
        assert.equal(mockAiRespondCalls, aiBeforeTmp + 1);
      }

      // 9.4 Meta provider unreachable -> pending, controlled retry endpoint succeeds without AI call
      setTestProviderEndpoints({ metaGraphBaseUrl: "http://127.0.0.1:1" });
      const msgUnreach = buildSignedMeta("wamid.dlv.unreach");
      const aiBeforeUnreach = mockAiRespondCalls;
      const unreachRes = await request("POST", "/api/chatbot/webhook", undefined, {
        rawText: msgUnreach.raw,
        headers: msgUnreach.headers,
      });
      assert.equal(unreachRes.status, 200);
      assert.equal(unreachRes.body.data.delivery.sent, false);
      assert.equal(unreachRes.body.data.delivery.status, "pending");
      assert.equal(unreachRes.body.data.delivery.reason, "EXTERNAL_UNREACHABLE");
      const unreachDeliveryId = unreachRes.body.data.delivery_record.id;

      setTestProviderEndpoints({
        metaGraphBaseUrl: mockProviderUrl,
      });
      process.env.WHATSAPP_PHONE_NUMBER_ID = "ok";
      const controlledRetryRes = await adminRequest(
        "POST",
        `/api/chatbot/deliveries/${unreachDeliveryId}/retry`,
        {},
      );
      assert.equal(controlledRetryRes.status, 200);
      assert.equal(controlledRetryRes.body.data.delivery.sent, true);
      assert.equal(controlledRetryRes.body.data.delivery_record.delivery_status, "sent");
      assert.equal(controlledRetryRes.body.data.delivery_record.attempt_count, 2);
      assert.equal(mockAiRespondCalls, aiBeforeUnreach + 1);

      // 9.5 Meta timeout -> status 'unknown', NO auto-retry on duplicate webhook or unconfirmed retry
      process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS = "50";
      process.env.WHATSAPP_PHONE_NUMBER_ID = "timeout";
      const msgTimeout = buildSignedMeta("wamid.dlv.timeout");
      const timeoutDlvRes = await request("POST", "/api/chatbot/webhook", undefined, {
        rawText: msgTimeout.raw,
        headers: msgTimeout.headers,
      });
      assert.equal(timeoutDlvRes.status, 200);
      assert.equal(timeoutDlvRes.body.data.delivery.sent, false);
      assert.equal(timeoutDlvRes.body.data.delivery.status, "unknown");
      assert.equal(timeoutDlvRes.body.data.delivery_record.delivery_status, "unknown");
      assert.equal(timeoutDlvRes.body.data.delivery_record.last_error_code, "EXTERNAL_TIMEOUT");

      process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS = "10000";
      process.env.WHATSAPP_PHONE_NUMBER_ID = "ok";
      const callsBeforeTimeoutDup = mockMetaSendCalls;
      const timeoutDup = await request("POST", "/api/chatbot/webhook", undefined, {
        rawText: msgTimeout.raw,
        headers: msgTimeout.headers,
      });
      assert.equal(timeoutDup.status, 200);
      assert.equal(timeoutDup.body.data.reason, "delivery_status_unknown");
      assert.equal(mockMetaSendCalls, callsBeforeTimeoutDup);

      const unknownRetryBlocked = await adminRequest(
        "POST",
        `/api/chatbot/deliveries/${timeoutDlvRes.body.data.delivery_record.id}/retry`,
        {},
      );
      assert.equal(unknownRetryBlocked.status, 409);

      // 9.6 Persistence across simulated restart (clear in-memory state, inspect PostgreSQL via API)
      resetProcessedWebhookMessages();
      const deliveriesList = await adminRequest("GET", "/api/chatbot/deliveries?status=unknown");
      assert.equal(deliveriesList.status, 200);
      assert.ok(deliveriesList.body.data.some((d) => d.external_message_id === "wamid.dlv.timeout"));
      assert.ok(!deliveriesList.text.includes("6281111111111"));

      const detailRes = await adminRequest(
        "GET",
        `/api/chatbot/deliveries/${timeoutDlvRes.body.data.delivery_record.id}`,
      );
      assert.equal(detailRes.status, 200);
      assert.equal(detailRes.body.data.delivery_status, "unknown");

      if (schemaCreated) {
        const { rows: [dupCount] } = await pool.query(
          "SELECT COUNT(*)::int AS count FROM webhook_deliveries WHERE external_message_id = 'wamid.dlv.500'",
        );
        assert.equal(dupCount.count, 1);
      }

      // 9.7 Lease recovery: only PostgreSQL is authoritative for stale checks and claims.
      if (schemaCreated) {
        const activeLease = await beginOrInspectWebhookDelivery({
          provider: "meta_whatsapp",
          externalMessageId: "wamid.lease.active",
          channel: "whatsapp_test",
          senderId: "6281111111111",
          dbPool: pool,
        });
        assert.equal(activeLease.action, "process_ai");
        assert.ok(activeLease.record.processing_lease_expires_at);

        const activeDuplicate = await beginOrInspectWebhookDelivery({
          provider: "meta_whatsapp",
          externalMessageId: "wamid.lease.active",
          channel: "whatsapp_test",
          senderId: "6281111111111",
          dbPool: pool,
        });
        assert.equal(activeDuplicate.action, "ignore");
        assert.equal(activeDuplicate.reason, "already_processing");

        const staleAi = await pool.query(
          `INSERT INTO webhook_deliveries (
             provider, external_message_id, channel, recipient_hash, recipient_ref,
             processing_status, delivery_status, processing_started_at, processing_lease_expires_at
           ) VALUES (
             'meta_whatsapp', 'wamid.lease.ai-stale', 'whatsapp_test', 'hash-ai-stale', '6281111111111',
             'processing', 'processing', NOW() - INTERVAL '2 minutes', NOW() - INTERVAL '1 minute'
           ) RETURNING id`,
        );
        const staleAiId = staleAi.rows[0].id;

        const recoveredAi = await adminRequest("POST", "/api/chatbot/deliveries/recover-stale", {
          limit: 10,
        });
        assert.equal(recoveredAi.status, 200);
        assert.ok(recoveredAi.body.data.released_processing >= 1);
        assert.equal(recoveredAi.body.data.marked_unknown, 0);
        const releasedAi = await getWebhookDeliveryById(staleAiId, pool);
        assert.equal(releasedAi.processing_status, "failed");
        assert.equal(releasedAi.delivery_status, "failed");

        const aiCallsBeforeRedelivery = mockAiRespondCalls;
        const staleAiRedelivery = buildSignedMeta("wamid.lease.ai-stale", "halo");
        const staleAiRedeliveryResult = await request("POST", "/api/chatbot/webhook", undefined, {
          rawText: staleAiRedelivery.raw,
          headers: staleAiRedelivery.headers,
        });
        assert.equal(staleAiRedeliveryResult.status, 200);
        assert.equal(mockAiRespondCalls, aiCallsBeforeRedelivery + 1);
        const reclaimedAi = await getWebhookDeliveryById(staleAiId, pool);
        assert.equal(reclaimedAi.processing_status, "ready");

        const staleForConcurrentClaim = await pool.query(
          `INSERT INTO webhook_deliveries (
             provider, external_message_id, channel, recipient_hash, recipient_ref,
             processing_status, delivery_status, processing_started_at, processing_lease_expires_at
           ) VALUES (
             'meta_whatsapp', 'wamid.lease.concurrent', 'whatsapp_test', 'hash-concurrent', '6281111111111',
             'processing', 'processing', NOW() - INTERVAL '2 minutes', NOW() - INTERVAL '1 minute'
           ) RETURNING id`,
        );
        const [firstClaim, secondClaim] = await Promise.all([
          beginOrInspectWebhookDelivery({
            provider: "meta_whatsapp",
            externalMessageId: "wamid.lease.concurrent",
            channel: "whatsapp_test",
            senderId: "6281111111111",
            dbPool: pool,
          }),
          beginOrInspectWebhookDelivery({
            provider: "meta_whatsapp",
            externalMessageId: "wamid.lease.concurrent",
            channel: "whatsapp_test",
            senderId: "6281111111111",
            dbPool: pool,
          }),
        ]);
        assert.equal(
          [firstClaim, secondClaim].filter((result) => result.action === "process_ai").length,
          1,
        );
        assert.equal(
          [firstClaim, secondClaim].filter((result) => result.action === "ignore").length,
          1,
        );
        const concurrentRow = await getWebhookDeliveryById(staleForConcurrentClaim.rows[0].id, pool);
        assert.equal(concurrentRow.processing_status, "processing");

        const staleOutbound = await pool.query(
          `INSERT INTO webhook_deliveries (
             provider, external_message_id, channel, recipient_hash, recipient_ref,
             detected_intent, ai_source, reply_text, processing_status, delivery_status,
             delivery_started_at, delivery_lease_expires_at
           ) VALUES (
             'meta_whatsapp', 'wamid.lease.delivery-stale', 'whatsapp_test', 'hash-delivery-stale', '6281111111111',
             'sapaan', 'mock', 'Balasan tersimpan', 'ready', 'processing',
             NOW() - INTERVAL '2 minutes', NOW() - INTERVAL '1 minute'
           ) RETURNING id`,
        );
        const outboundCallsBeforeRecovery = mockMetaSendCalls;
        const recoveredOutbound = await adminRequest("POST", "/api/chatbot/deliveries/recover-stale", {
          limit: 10,
        });
        assert.equal(recoveredOutbound.status, 200);
        assert.ok(recoveredOutbound.body.data.marked_unknown >= 1);
        assert.equal(mockMetaSendCalls, outboundCallsBeforeRecovery);
        const unknownOutbound = await getWebhookDeliveryById(staleOutbound.rows[0].id, pool);
        assert.equal(unknownOutbound.delivery_status, "unknown");
        assert.equal(unknownOutbound.failure_kind, "ambiguous_timeout");
        const { rows: [unknownOutboundStored] } = await pool.query(
          "SELECT recipient_ref FROM webhook_deliveries WHERE id = $1",
          [staleOutbound.rows[0].id],
        );
        assert.equal(unknownOutboundStored.recipient_ref, "6281111111111");

        const unknownRetryWithoutConfirmation = await adminRequest(
          "POST",
          `/api/chatbot/deliveries/${staleOutbound.rows[0].id}/retry`,
          {},
        );
        assert.equal(unknownRetryWithoutConfirmation.status, 409);

        const unknownRetryWithConfirmation = await adminRequest(
          "POST",
          `/api/chatbot/deliveries/${staleOutbound.rows[0].id}/retry`,
          { confirm_unknown_retry: true },
        );
        assert.equal(unknownRetryWithConfirmation.status, 200);
        assert.equal(unknownRetryWithConfirmation.body.data.delivery.sent, true);

        const repeatedRecovery = await recoverStaleWebhookDeliveries({ limit: 10, dbPool: pool });
        assert.equal(repeatedRecovery.marked_unknown, 0);
        console.log("OK: PostgreSQL lease recovery (active lease, stale AI, concurrent claim, ambiguous outbound)");
      }

      console.log("OK: Delivery reliability (200/400/401/429/500/timeout/unreachable), retry, unknown guard & persistence");
    } finally {
      setTestProviderEndpoints();
      await new Promise((resolve) => mockProviderServer.close(resolve));
    }
  }

  if (schemaCreated && !useLiveAi) {
    const { testBaileysMessages } = await import("./test-baileys-messages.js");
    await testBaileysMessages(pool);
    const { testSandbox } = await import("./test-360dialog.js");
    await testSandbox({ pool, request, adminRequest });
  }
  console.log("ALL CHATBOT BACKEND INTEGRATION TESTS PASSED!");
} finally {
  if (originalAiUrl === undefined) delete process.env.AI_SERVICE_URL;
  else process.env.AI_SERVICE_URL = originalAiUrl;

  if (originalAiTimeout === undefined) delete process.env.AI_SERVICE_TIMEOUT_MS;
  else process.env.AI_SERVICE_TIMEOUT_MS = originalAiTimeout;

  if (originalOutboundTimeout === undefined) delete process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS;
  else process.env.WHATSAPP_OUTBOUND_TIMEOUT_MS = originalOutboundTimeout;

  if (originalVerifyToken === undefined) delete process.env.WHATSAPP_VERIFY_TOKEN;
  else process.env.WHATSAPP_VERIFY_TOKEN = originalVerifyToken;

  if (originalAppSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
  else process.env.WHATSAPP_APP_SECRET = originalAppSecret;

  if (originalAccessToken === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN;
  else process.env.WHATSAPP_ACCESS_TOKEN = originalAccessToken;

  if (originalPhoneNumberId === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  else process.env.WHATSAPP_PHONE_NUMBER_ID = originalPhoneNumberId;

  if (originalPgOptions === undefined) delete process.env.PGOPTIONS;
  else process.env.PGOPTIONS = originalPgOptions;

  if (originalChatbotStockSetting === undefined) delete process.env.CHATBOT_AUTO_REPLY_STOCK_ENABLED;
  else process.env.CHATBOT_AUTO_REPLY_STOCK_ENABLED = originalChatbotStockSetting;

  if (originalAdminApiKey === undefined) delete process.env.CHATBOT_ADMIN_API_KEY;
  else process.env.CHATBOT_ADMIN_API_KEY = originalAdminApiKey;

  if (originalSimulatorEnabled === undefined) delete process.env.CHATBOT_SIMULATOR_ENABLED;
  else process.env.CHATBOT_SIMULATOR_ENABLED = originalSimulatorEnabled;

  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mockAi) {
    await new Promise((resolve) => mockAi.server.close(resolve));
  }
  if (pool) {
    await pool.end();
  }
  if (reloadedPool) {
    await reloadedPool.end();
  }
  if (schemaCreated && adminPool) {
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  }
  if (adminPool) {
    await adminPool.end();
  }
}
