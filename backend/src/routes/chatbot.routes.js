import { baileysDiagnostics } from "../services/baileys.service.js";
import { Router } from "express";
import {
  getChatbotDeliveries,
  getChatbotDeliveryDetail,
  getChatbotHealth,
  getChatbotSettings,
  predictChatbotIntent,
  recoverStaleChatbotDeliveries,
  receiveWhatsappWebhook,
  respondChatbot,
  retryChatbotDelivery,
  updateChatbotSettings,
  verifyWhatsappWebhook,
} from "../controllers/chatbot.controller.js";
import {
  requireChatbotAdminApiKey,
  requireChatbotSimulator,
} from "../middleware/chatbot-security.middleware.js";
import { createRateLimiter } from "../middleware/rate-limit.middleware.js";
import { checkSandbox, sandboxConfig } from "../services/360dialog.service.js";

const router = Router();
export const chatbotRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.CHATBOT_RATE_LIMIT_MAX || 120),
});

router.use(chatbotRateLimiter);
router.get("/health", getChatbotHealth);
router.get("/baileys/diagnostics", requireChatbotAdminApiKey, (_req, res) => {
  res.json({ success: true, data: baileysDiagnostics() });
});
router.post("/360dialog/check", requireChatbotAdminApiKey, async (_req, res) => {
  if (!sandboxConfig().configured) return res.sendStatus(404);
  res.json({ success: true, data: await checkSandbox() });
});
router.get("/settings", requireChatbotAdminApiKey, getChatbotSettings);
router.put("/settings", requireChatbotAdminApiKey, updateChatbotSettings);
router.post("/predict-intent", requireChatbotAdminApiKey, predictChatbotIntent);
router.post("/respond", requireChatbotAdminApiKey, respondChatbot);
router.get("/deliveries", requireChatbotAdminApiKey, getChatbotDeliveries);
router.post("/deliveries/recover-stale", requireChatbotAdminApiKey, recoverStaleChatbotDeliveries);
router.get("/deliveries/:id", requireChatbotAdminApiKey, getChatbotDeliveryDetail);
router.post("/deliveries/:id/retry", requireChatbotAdminApiKey, retryChatbotDelivery);
router.get("/webhook", verifyWhatsappWebhook);
router.post("/webhook", (req, res, next) => {
  if (req.body?.object === "whatsapp_business_account") {
    return next();
  }
  return requireChatbotSimulator(req, res, next);
}, receiveWhatsappWebhook);

export default router;
