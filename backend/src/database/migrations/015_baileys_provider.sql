-- Izinkan provider baileys_whatsapp pada tabel webhook_deliveries
-- agar deduplikasi dan pelacakan pengiriman Baileys persisten di PostgreSQL.

ALTER TABLE webhook_deliveries
  DROP CONSTRAINT ck_webhook_deliveries_provider,
  ADD CONSTRAINT ck_webhook_deliveries_provider
    CHECK (provider IN ('meta_whatsapp', 'baileys_whatsapp', 'twilio_whatsapp', 'simulator'));
