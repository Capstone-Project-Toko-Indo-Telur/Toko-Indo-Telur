ALTER TABLE webhook_deliveries
  DROP CONSTRAINT ck_webhook_deliveries_provider,
  ADD CONSTRAINT ck_webhook_deliveries_provider CHECK (
    provider IN ('meta_whatsapp','baileys_whatsapp','twilio_whatsapp','simulator','360dialog')
  );

-- Provider receipts can race the HTTP acknowledgement. Join by outbound ID
-- rather than overwriting the application's delivery/lease state.
CREATE TABLE d360_receipts (
  message_id varchar(255) PRIMARY KEY,
  provider_status text NOT NULL CHECK (provider_status IN ('sent','failed','delivered','read')),
  provider_status_at timestamptz NOT NULL
);
CREATE TABLE d360_budget (
  recipient_hash text PRIMARY KEY,
  attempts smallint NOT NULL CHECK (attempts BETWEEN 1 AND 5),
  blocked boolean NOT NULL DEFAULT false
);
ALTER TABLE d360_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE d360_budget ENABLE ROW LEVEL SECURITY;
