import { callbackLifetime, callbackProof, sandboxRoute } from "../src/services/360dialog.service.js";

const origin = process.argv[2];
const token = process.env.D360_WEBHOOK_TOKEN || "";
if (!process.stdout.isTTY || !/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i.test(origin || "") ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(token)) {
  console.error("Gunakan terminal privat, origin HTTPS Railway tanpa slash akhir, dan token webhook QA.");
  process.exitCode = 1;
} else {
  const expires = Math.floor(Date.now() / 1000) + callbackLifetime;
  console.log("URL privat 15 menit. Jangan bagikan atau simpan di log.");
  console.log(`${origin}${sandboxRoute}?expires=${expires}&proof=${callbackProof(token, expires)}`);
}
