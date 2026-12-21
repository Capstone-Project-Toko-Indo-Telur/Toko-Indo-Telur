
import "dotenv/config";
import express from "express";
import cors from "cors";
import { fileURLToPath } from "node:url";
import { accessSync } from "node:fs";
import { pool, baileysPool } from "./config/database.js";
import productRoutes from "./routes/products.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import chatbotRoutes from "./routes/chatbot.routes.js";
import { authorizeSandbox, receiveSandbox } from "./controllers/360dialog.controller.js";
import { d360Log, sandboxRoute } from "./services/360dialog.service.js";
import authRoutes from "./routes/auth.routes.js";
import { requireAuth } from "./auth.js";
import { createRateLimiter } from "./middleware/rate-limit.middleware.js";
import {
  getBaileysConnectionStatus,
  startBaileysClient,
  stopBaileysClient,
} from "./services/baileys.service.js";
import { getWhatsappConfig } from "./services/chatbot.service.js";

const app = express();
const PORT = process.env.PORT || 3000;
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
  app.set("trust proxy", trustProxyHops);
}

export const apiRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.API_RATE_LIMIT_MAX || 240),
});
export const restoreRateLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: Number(process.env.RESTORE_RATE_LIMIT_MAX || 15),
  message: "Terlalu banyak permintaan pemulihan data. Coba lagi dalam beberapa menit.",
  keyFn: (req) => (req.user?.id ? `user:${req.user.id}` : req.ip || req.socket?.remoteAddress || "unknown"),
});

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  next();
});

// Serve only Vite's web build. The repository-level dist/ may contain private APKs.
if (process.env.SERVE_FRONTEND === "true") {
  const web = fileURLToPath(new URL("../../frontend/dist/", import.meta.url));
  const index = web + "index.html";
  accessSync(index);
  const webHeaders = (res) => {
    res.set("Content-Security-Policy", [
      "default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
      "form-action 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'",
    ].join("; "));
    res.set("Cache-Control", "no-cache");
  };
  app.get(["/", "/index.html", "/produk", "/nota-baru"], (_req, res) => {
    webHeaders(res);
    res.sendFile(index);
  });
  app.get("/service-worker.js", (_req, res) => {
    webHeaders(res);
    res.sendFile(web + "service-worker.js");
  });
  app.use("/assets", express.static(web + "assets", { immutable: true, maxAge: "1y", index: false }));
}

const frontendOrigin = new URL(process.env.FRONTEND_URL || "http://localhost:5173").origin;
app.use(cors({ origin: frontendOrigin }));
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api", apiRateLimiter);

// Only browser requests to session-based routes. Native Android sends no Origin.
app.use(["/api/auth", "/api/dashboard", "/api/products"], (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("Origin");
  const site = req.get("Sec-Fetch-Site");
  if (origin === frontendOrigin || site === "same-origin") return next();
  if (site === "cross-site" || (origin && origin !== req.protocol + "://" + req.get("host"))) {
    return res.status(403).json({ success: false, message: "Asal permintaan tidak diizinkan." });
  }
  next();
});

function captureWebhookRawBody(req, _res, buf) {
  if (req.originalUrl && req.originalUrl.split("?")[0] === "/api/chatbot/webhook") {
    req.rawBody = buf;
  }
}

app.use("/api/auth", express.json(), authRoutes);
// Auth runs before the 10 MB restore parser so anonymous requests are rejected without reading big bodies.
app.use("/api/dashboard", requireAuth);
app.use("/api/dashboard/restore", restoreRateLimiter, express.json({ limit: "10mb" }));
app.use("/api/dashboard", express.json({ limit: "1mb" }), dashboardRoutes);
// Sandbox needs a tighter limit before the shared parser. Meta retains its raw HMAC body.
app.post(sandboxRoute, createRateLimiter({ max: 60, windowMs: 60000 }),
  authorizeSandbox, express.json({ limit: "64kb", inflate: false }), receiveSandbox,
  (error, _req, res, _next) => {
    const status = [400, 413, 415].includes(error.status) ? error.status : 500;
    d360Log("d360.webhook_rejected", res.locals.correlation, { http_status: status });
    res.sendStatus(status);
  });
app.use(express.json({ verify: captureWebhookRawBody }));
app.use(express.urlencoded({ extended: false, verify: captureWebhookRawBody }));
// GET stays public: the AI chatbot reads the catalog server-to-server. Writes need a signed-in user.
app.use("/api/products", (req, res, next) => (req.method === "GET" ? next() : requireAuth(req, res, next)), productRoutes);
app.use("/api/chatbot", chatbotRoutes);

// Cek backend
app.get("/api/health", (req, res) => {
  const waConfig = getWhatsappConfig();
  const baileys = getBaileysConnectionStatus();
  res.json({
    success: true,
    message: "Toko Indo Telur API berjalan",
    data: {
      whatsapp_provider: waConfig.provider,
      ...(waConfig.provider === "baileys" && { whatsapp_status: baileys.status }),
      ...waConfig.diagnostics,
      whatsapp_connected: waConfig.provider === "baileys"
        ? baileys.connected
        : waConfig.provider === "360dialog"
          ? waConfig.diagnostics.whatsapp_credentials_valid === true && waConfig.outboundConfigured
          : waConfig.outboundConfigured,
    },
  });
});

// Cek koneksi database (khusus pengguna terautentikasi)
app.get("/api/db-check", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        current_database() AS database,
        NOW() AS server_time
    `);

    res.status(200).json({
      success: true,
      message: "PostgreSQL berhasil terhubung!",
      data: result.rows[0],
    });
  } catch (error) {
    console.error("Database connection error:", error.message);

    res.status(500).json({
      success: false,
      message: "Gagal terhubung ke database",
    });
  }
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "Format JSON tidak valid.",
    });
  }

  if (error.type === "entity.too.large" || error.status === 413) {
    return res.status(413).json({
      success: false,
      message: req.originalUrl.startsWith("/api/dashboard/restore")
        ? "File backup terlalu besar."
        : "Ukuran request terlalu besar.",
    });
  }

  if (error.code === "23505") {
    return res.status(409).json({
      success: false,
      message: "SKU produk sudah digunakan",
    });
  }

  if (error.code === "23503" || error.code === "23001") {
    return res.status(409).json({
      success: false,
      message: "Produk tidak dapat dihapus karena masih memiliki riwayat transaksi atau stok",
    });
  }

  console.error("API error:", error.message);
  return res.status(500).json({
    success: false,
    message: "Terjadi kesalahan pada server",
  });
});

export { app };

if (/[\\/]src[\\/]server\.js$/.test(process.argv[1] ?? "")) {
  const httpServer = app.listen(PORT, process.env.BIND_HOST || undefined, () => {
    console.log(`Server berjalan di port ${PORT}`);
    if (getWhatsappConfig().provider === "baileys") {
      startBaileysClient().catch(() => {
        console.error("[Baileys] Gagal memulai client.");
      });
    }
  });

  let shutdownStarted = false;
  const shutdown = async (signal) => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    console.log(`Menerima ${signal}, menutup server dan koneksi WhatsApp...`);
    await stopBaileysClient(signal).catch(() => {
      console.error("[Baileys] Penyimpanan sesi saat shutdown gagal.");
      process.exitCode = 1;
    });
    await new Promise((resolve) => httpServer.close(resolve));
    await Promise.allSettled([pool.end(), baileysPool.end()]);
    process.exit(process.exitCode ?? 0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
