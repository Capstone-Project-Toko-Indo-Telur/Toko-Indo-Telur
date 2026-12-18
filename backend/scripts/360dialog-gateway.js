// QA-only origin for Cloudflared. Never tunnel the Express app directly.
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";

const token = process.env.D360_WEBHOOK_TOKEN;
if (process.env.NODE_ENV !== "qa" || !/^[a-f0-9]{64}$/.test(token ?? "")) {
  throw new Error("Gateway memerlukan QA dan token acak 32 byte hex.");
}
const route = "/api/chatbot/webhook/360dialog";
const expected = Buffer.from(route + "/" + token);
const gateway = createServer(async (req, res) => {
  const path = Buffer.from(req.url);
  if (req.method !== "POST" || path.length !== expected.length || !timingSafeEqual(path, expected)) {
    return res.writeHead(404).end();
  }
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json" || req.headers["content-encoding"]) {
    return res.writeHead(415).end();
  }
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    const result = await fetch("http://127.0.0.1:53100" + route, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "content-type": "application/json", "x-d360-webhook-token": token },
      body: Buffer.concat(chunks),
    });
    await result.body?.cancel();
    res.writeHead(result.status).end();
  } catch {
    res.writeHead(502).end();
  }
});
gateway.requestTimeout = 10000;
gateway.listen(53102, "127.0.0.1", () => console.info("Gateway QA: loopback 53102, 15 menit."));
setTimeout(() => gateway.close(), 15 * 60_000).unref();
