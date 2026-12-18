import {
  beginOrInspectWebhookDelivery,
  checkAiServiceHealth,
  claimWebhookMessage,
  completeWebhookMessage,
  dispatchWhatsappReply,
  getAiServiceConfig,
  getChatbotSettingsState,
  getWebhookDeliveryById,
  getWhatsappConfig,
  isProviderOutboundConfigured,
  listWebhookDeliveries,
  markWebhookProcessingFailed,
  parseIncomingWebhookPayload,
  recordWebhookDeliveryAttempt,
  releaseWebhookMessage,
  recoverStaleWebhookDeliveries,
  requestChatbotRespond,
  requestPredictIntent,
  retryWebhookDeliveryById,
  sanitizeWebhookDeliveryRecord,
  saveWebhookAiResult,
  setChatbotSettingsState,
  timingSafeStringEqual,
  verifyMetaWebhookSignature,
} from "../services/chatbot.service.js";
import { getBaileysConnectionStatus } from "../services/baileys.service.js";

const VALID_DELIVERY_STATUSES = new Set([
  "pending",
  "processing",
  "sent",
  "failed",
  "unknown",
]);

function isValidDeliveryId(value) {
  return typeof value === "string" && /^[1-9]\d{0,17}$/.test(value);
}

function validateNonEmptyMessage(rawMessage) {
  if (typeof rawMessage !== "string") {
    return { error: "Pesan wajib berupa teks." };
  }
  const trimmed = rawMessage.trim();
  if (trimmed.length === 0) {
    return { error: "Pesan tidak boleh kosong atau hanya spasi." };
  }
  if (rawMessage.length > 2000) {
    return { error: "Pesan maksimal 2000 karakter." };
  }
  return { value: rawMessage };
}

export async function getChatbotHealth(req, res) {
  const aiConfig = getAiServiceConfig();
  const waConfig = getWhatsappConfig();
  const baileysStatus = getBaileysConnectionStatus();
  let settings;

  try {
    settings = await getChatbotSettingsState();
  } catch (error) {
    console.error("Chatbot settings database read failed:", error.code || error.message);
    return res.status(500).json({
      success: false,
      message: "Gagal membaca pengaturan chatbot dari database.",
    });
  }

  try {
    const aiHealth = await checkAiServiceHealth();
    return res.status(200).json({
      success: true,
      message: "Status integrasi chatbot backend berhasil diambil",
      data: {
        backend_status: "ok",
        ai_service_reachable: aiHealth.ok,
        ai_service_http_status: aiHealth.status,
        ai_service_api_key_configured: aiConfig.apiKeyConfigured,
        whatsapp_provider: waConfig.provider,
        ...waConfig.diagnostics,
        whatsapp_verify_token_configured: waConfig.verifyTokenConfigured,
        whatsapp_app_secret_configured: waConfig.appSecretConfigured,
        whatsapp_outbound_configured: waConfig.provider === "baileys"
          ? baileysStatus.connected
          : waConfig.outboundConfigured,
        whatsapp_baileys: baileysStatus,
        auto_reply_stock_enabled: settings.auto_reply_stock_enabled,
        ai_health: aiHealth.ok ? aiHealth.body?.data ?? null : null,
      },
    });
  } catch (error) {
    return res.status(200).json({
      success: true,
      message: "Backend chatbot berjalan, namun layanan AI sedang tidak dapat dihubungi",
      data: {
        backend_status: "ok",
        ai_service_reachable: false,
        ai_service_error: error.code || "AI_UNREACHABLE",
        ai_service_api_key_configured: aiConfig.apiKeyConfigured,
        whatsapp_provider: waConfig.provider,
        ...waConfig.diagnostics,
        whatsapp_verify_token_configured: waConfig.verifyTokenConfigured,
        whatsapp_app_secret_configured: waConfig.appSecretConfigured,
        whatsapp_outbound_configured: waConfig.provider === "baileys"
          ? baileysStatus.connected
          : waConfig.outboundConfigured,
        whatsapp_baileys: baileysStatus,
        auto_reply_stock_enabled: settings.auto_reply_stock_enabled,
        ai_health: null,
      },
    });
  }
}

export async function getChatbotSettings(req, res) {
  try {
    return res.status(200).json({
      success: true,
      message: "Pengaturan chatbot berhasil diambil",
      data: await getChatbotSettingsState(),
    });
  } catch (error) {
    console.error("Chatbot settings database read failed:", error.code || error.message);
    return res.status(500).json({
      success: false,
      message: "Gagal membaca pengaturan chatbot dari database.",
    });
  }
}

export async function updateChatbotSettings(req, res) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body request harus berupa objek JSON.",
    });
  }

  if (typeof body.auto_reply_stock_enabled !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "auto_reply_stock_enabled wajib berupa boolean (true/false).",
    });
  }

  let updated;
  try {
    updated = await setChatbotSettingsState({
      auto_reply_stock_enabled: body.auto_reply_stock_enabled,
    });
  } catch (error) {
    console.error("Chatbot settings database write failed:", error.code || error.message);
    return res.status(500).json({
      success: false,
      message: "Gagal menyimpan pengaturan chatbot ke database.",
    });
  }

  return res.status(200).json({
    success: true,
    message: updated.auto_reply_stock_enabled
      ? "Jawaban stok otomatis chatbot diaktifkan"
      : "Jawaban stok otomatis chatbot dinonaktifkan",
    data: updated,
  });
}

export async function predictChatbotIntent(req, res) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body request harus berupa objek JSON.",
    });
  }

  const { value: message, error } = validateNonEmptyMessage(body.message);
  if (error) {
    return res.status(400).json({
      success: false,
      message: error,
    });
  }

  try {
    const aiResponse = await requestPredictIntent(message);
    if (aiResponse.ok && aiResponse.body?.success) {
      return res.status(200).json({
        success: true,
        message: "Prediksi intent berhasil melalui backend",
        data: aiResponse.body.data,
      });
    }

    if (aiResponse.status === 400 || aiResponse.status === 422) {
      return res.status(aiResponse.status).json({
        success: false,
        message:
          aiResponse.body?.message
          || aiResponse.body?.detail?.[0]?.msg
          || "Input prediksi intent tidak valid.",
      });
    }

    return res.status(502).json({
      success: false,
      message: "Layanan AI gagal memproses prediksi intent.",
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: err.message || "Layanan AI sedang tidak tersedia.",
    });
  }
}

export async function respondChatbot(req, res) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body request harus berupa objek JSON.",
    });
  }

  const { value: message, error } = validateNonEmptyMessage(body.message);
  if (error) {
    return res.status(400).json({
      success: false,
      message: error,
    });
  }

  if (body.products !== undefined && body.products !== null && !Array.isArray(body.products)) {
    return res.status(400).json({
      success: false,
      message: "products harus berupa array atau null.",
    });
  }

  if (
    body.auto_reply_stock_enabled !== undefined
    && body.auto_reply_stock_enabled !== null
    && typeof body.auto_reply_stock_enabled !== "boolean"
  ) {
    return res.status(400).json({
      success: false,
      message: "auto_reply_stock_enabled harus berupa boolean atau null.",
    });
  }

  if (
    body.use_generative !== undefined
    && body.use_generative !== null
    && typeof body.use_generative !== "boolean"
  ) {
    return res.status(400).json({
      success: false,
      message: "use_generative harus berupa boolean atau null.",
    });
  }

  if (
    body.simulate_failure !== undefined
    && body.simulate_failure !== null
    && typeof body.simulate_failure !== "boolean"
  ) {
    return res.status(400).json({
      success: false,
      message: "simulate_failure harus berupa boolean atau null.",
    });
  }

  const result = await requestChatbotRespond({
    message,
    senderId: typeof body.sender_id === "string" ? body.sender_id : null,
    channel: typeof body.channel === "string" && body.channel.trim()
      ? body.channel.trim()
      : "simulator",
    products: body.products,
    useGenerative: typeof body.use_generative === "boolean" ? body.use_generative : true,
    autoReplyStockEnabled:
      typeof body.auto_reply_stock_enabled === "boolean"
        ? body.auto_reply_stock_enabled
        : undefined,
    simulateFailure: Boolean(body.simulate_failure),
  });

  if (result.errorMessage) {
    return res.status(result.status).json({
      success: false,
      message: result.errorMessage,
    });
  }

  return res.status(200).json({
    success: true,
    message: result.degraded
      ? "Respons fallback backend berhasil dibuat saat layanan AI terkendala"
      : "Respons chatbot berhasil dibuat melalui backend",
    data: result.data,
  });
}

export function verifyWhatsappWebhook(req, res) {
  const waConfig = getWhatsappConfig();
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (!waConfig.verifyTokenConfigured) {
    return res.status(503).json({
      success: false,
      message: "WHATSAPP_VERIFY_TOKEN belum dikonfigurasi pada server.",
    });
  }

  if (
    mode === "subscribe"
    && timingSafeStringEqual(token, waConfig.verifyToken)
    && typeof challenge === "string"
    && challenge.length > 0
  ) {
    return res.status(200).type("text/plain").send(challenge);
  }

  return res.status(403).json({
    success: false,
    message: "Verifikasi webhook WhatsApp gagal.",
  });
}

export async function receiveWhatsappWebhook(req, res) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body webhook harus berupa objek JSON.",
    });
  }

  const waConfig = getWhatsappConfig();
  const metaSigHeader = req.get("x-hub-signature-256");
  const isMetaWebhook = body.object === "whatsapp_business_account";
  if (isMetaWebhook || metaSigHeader !== undefined) {
    const sigCheck = verifyMetaWebhookSignature({
      rawBody: req.rawBody,
      signatureHeader: metaSigHeader,
      appSecret: waConfig.appSecret,
    });
    if (!sigCheck.ok) {
      return res.status(sigCheck.status).json({
        success: false,
        message: sigCheck.message,
      });
    }
    if (waConfig.provider !== "meta") {
      return res.status(200).json({
        success: true,
        message: "Webhook Meta diabaikan karena provider aktif bukan meta",
        data: {
          ignored: true,
          reason: "inactive_provider",
          active_provider: waConfig.provider,
        },
      });
    }
  }

  const parsed = parseIncomingWebhookPayload(body);

  if (parsed.kind === "invalid") {
    return res.status(400).json({
      success: false,
      message: parsed.error,
    });
  }

  if (parsed.kind === "ignored_event") {
    return res.status(200).json({
      success: true,
      message: "Event webhook diterima tanpa pesan teks pelanggan",
      data: {
        ignored: true,
        reason: parsed.reason,
      },
    });
  }

  const { value: message, error } = validateNonEmptyMessage(parsed.message);
  if (error) {
    return res.status(400).json({
      success: false,
      message: error,
    });
  }

  let dbAvailable = true;
  let claimResult;
  try {
    claimResult = await beginOrInspectWebhookDelivery({
      provider: parsed.provider,
      externalMessageId: parsed.messageId,
      channel: parsed.channel,
      senderId: parsed.senderId,
    });
  } catch (dbError) {
    dbAvailable = false;
    console.warn(
      "Persistent webhook delivery tracking unavailable; falling back to in-memory dedup:",
      dbError.code || dbError.message,
    );
    const fallbackClaim = claimWebhookMessage(parsed.provider, parsed.messageId);
    if (fallbackClaim.duplicate) {
      claimResult = { action: "ignore", reason: "duplicate_message", record: null };
    } else {
      claimResult = { action: "process_ai", untracked: true, record: null };
    }
  }

  if (claimResult.action === "ignore") {
    return res.status(200).json({
      success: true,
      message: "Pesan webhook duplikat tidak diproses ulang",
      data: {
        ignored: true,
        duplicate: true,
        reason: claimResult.reason,
        provider: parsed.provider,
        message_id: parsed.messageId,
        delivery: claimResult.delivery ?? null,
        delivery_record: sanitizeWebhookDeliveryRecord(claimResult.record),
      },
    });
  }

  if (claimResult.action === "retry_delivery") {
    const existingRecord = claimResult.record;
    const delivery = await dispatchWhatsappReply({
      provider: parsed.provider,
      to: parsed.senderId,
      text: existingRecord.reply_text,
    });
    const updatedRecord = await recordWebhookDeliveryAttempt({
      deliveryId: existingRecord.id,
      deliveryResult: delivery,
      deliveryClaimToken: existingRecord.delivery_claim_token,
    });

    return res.status(200).json({
      success: true,
      message: delivery.sent
        ? "Pengiriman ulang balasan webhook berhasil"
        : "Pengiriman ulang balasan webhook belum berhasil",
      data: {
        provider: parsed.provider,
        message_id: parsed.messageId,
        retried: true,
        ai_reused: true,
        delivery,
        delivery_record: sanitizeWebhookDeliveryRecord(updatedRecord),
        chatbot: {
          intent: existingRecord.detected_intent,
          source: existingRecord.ai_source,
          reply: existingRecord.reply_text,
        },
      },
    });
  }

  const trackedDeliveryId = claimResult.record?.id || null;
  let chatbotResult;

  try {
    chatbotResult = await requestChatbotRespond({
      message,
      senderId: parsed.senderId,
      channel: parsed.channel,
      products: parsed.products,
      useGenerative: parsed.useGenerative ?? true,
      autoReplyStockEnabled: parsed.autoReplyStockEnabled,
      simulateFailure: parsed.simulateFailure ?? false,
    });

    if (chatbotResult.errorMessage) {
      if (trackedDeliveryId) {
        await markWebhookProcessingFailed({
          deliveryId: trackedDeliveryId,
          errorCode: `ai_http_${chatbotResult.status}`,
          errorMessage: chatbotResult.errorMessage,
          processingClaimToken: claimResult.record?.processing_claim_token,
        });
      } else if (!dbAvailable) {
        releaseWebhookMessage(parsed.provider, parsed.messageId);
      }
      return res.status(chatbotResult.status).json({
        success: false,
        message: chatbotResult.errorMessage,
      });
    }

    let deliveryRecord = null;
    if (trackedDeliveryId) {
      deliveryRecord = await saveWebhookAiResult({
        deliveryId: trackedDeliveryId,
        provider: parsed.provider,
        detectedIntent: chatbotResult.data.intent,
        aiSource: chatbotResult.data.source,
        replyText: chatbotResult.data.reply,
        processingClaimToken: claimResult.record?.processing_claim_token,
      });
      if (!deliveryRecord) {
        return res.status(200).json({
          success: true,
          message: "Pesan webhook telah diklaim ulang oleh worker lain.",
          data: {
            provider: parsed.provider,
            message_id: parsed.messageId,
            ignored: true,
            reason: "processing_lease_lost",
          },
        });
      }
    }

    const outboundConfigured = isProviderOutboundConfigured(parsed.provider);
    const delivery = await dispatchWhatsappReply({
      provider: parsed.provider,
      to: parsed.senderId,
      text: chatbotResult.data.reply,
    });

    if (trackedDeliveryId && outboundConfigured) {
      deliveryRecord = await recordWebhookDeliveryAttempt({
        deliveryId: trackedDeliveryId,
        deliveryResult: delivery,
        deliveryClaimToken: deliveryRecord.delivery_claim_token,
      });
    }

    if (!dbAvailable && (delivery.sent || !outboundConfigured)) {
      completeWebhookMessage(parsed.provider, parsed.messageId);
    }

    return res.status(200).json({
      success: true,
      message: delivery.sent
        ? "Pesan webhook diproses dan balasan terkirim ke provider"
        : outboundConfigured
          ? "Pesan webhook diproses, namun pengiriman balasan ke provider belum berhasil"
          : "Pesan webhook berhasil diproses dalam mode simulator",
      data: {
        provider: parsed.provider,
        message_id: parsed.messageId,
        delivery,
        delivery_record: sanitizeWebhookDeliveryRecord(deliveryRecord),
        chatbot: chatbotResult.data,
      },
    });
  } catch (err) {
    if (trackedDeliveryId) {
      await markWebhookProcessingFailed({
        deliveryId: trackedDeliveryId,
        errorCode: err.code || "webhook_processing_error",
        errorMessage: err.message,
        processingClaimToken: claimResult.record?.processing_claim_token,
      }).catch(() => {});
    } else if (!dbAvailable) {
      releaseWebhookMessage(parsed.provider, parsed.messageId);
    }
    throw err;
  }
}

export async function getChatbotDeliveries(req, res) {
  const status = typeof req.query.status === "string" && req.query.status.trim()
    ? req.query.status.trim()
    : undefined;

  if (status && !VALID_DELIVERY_STATUSES.has(status)) {
    return res.status(400).json({
      success: false,
      message: "Parameter status tidak valid. Gunakan pending, processing, sent, failed, atau unknown.",
    });
  }

  const rawLimit = req.query.limit;
  let limit = 50;
  if (rawLimit !== undefined) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
      return res.status(400).json({
        success: false,
        message: "Parameter limit harus berupa bilangan bulat antara 1 dan 200.",
      });
    }
    limit = parsedLimit;
  }

  const deliveries = await listWebhookDeliveries({ status, limit });
  return res.status(200).json({
    success: true,
    message: "Daftar delivery webhook berhasil diambil",
    data: deliveries,
  });
}

export async function getChatbotDeliveryDetail(req, res) {
  const { id } = req.params;
  if (!isValidDeliveryId(id)) {
    return res.status(400).json({
      success: false,
      message: "ID delivery tidak valid.",
    });
  }

  const record = await getWebhookDeliveryById(id);
  if (!record) {
    return res.status(404).json({
      success: false,
      message: "Data delivery webhook tidak ditemukan.",
    });
  }

  return res.status(200).json({
    success: true,
    message: "Detail delivery webhook berhasil diambil",
    data: record,
  });
}

export async function retryChatbotDelivery(req, res) {
  const { id } = req.params;
  if (!isValidDeliveryId(id)) {
    return res.status(400).json({
      success: false,
      message: "ID delivery tidak valid.",
    });
  }

  const body = req.body ?? {};
  if (typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body request harus berupa objek JSON.",
    });
  }

  if (
    body.confirm_unknown_retry !== undefined
    && typeof body.confirm_unknown_retry !== "boolean"
  ) {
    return res.status(400).json({
      success: false,
      message: "confirm_unknown_retry wajib berupa boolean.",
    });
  }

  if (body.force_retry !== undefined && typeof body.force_retry !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "force_retry wajib berupa boolean.",
    });
  }

  const result = await retryWebhookDeliveryById({
    id,
    confirmUnknownRetry: Boolean(body.confirm_unknown_retry),
    forceRetry: Boolean(body.force_retry),
  });

  if (result.error) {
    return res.status(result.status).json({
      success: false,
      message: result.error,
    });
  }

  return res.status(200).json({
    success: true,
    message: result.delivery.sent
      ? "Retry delivery webhook berhasil dikirim"
      : "Retry delivery webhook diproses namun belum berhasil",
    data: {
      delivery: result.delivery,
      delivery_record: result.record,
    },
  });
}

export async function recoverStaleChatbotDeliveries(req, res) {
  const body = req.body ?? {};
  if (typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      success: false,
      message: "Body request harus berupa objek JSON.",
    });
  }

  const rawLimit = body.limit;
  if (
    rawLimit !== undefined
    && (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 200)
  ) {
    return res.status(400).json({
      success: false,
      message: "limit harus berupa bilangan bulat antara 1 dan 200.",
    });
  }

  const summary = await recoverStaleWebhookDeliveries({ limit: rawLimit ?? 50 });
  return res.status(200).json({
    success: true,
    message: "Pemeriksaan recovery delivery webhook selesai.",
    data: summary,
  });
}
