ALTER TABLE transactions DROP CONSTRAINT transactions_fulfillment_status_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_fulfillment_status_check
  CHECK (fulfillment_status IN ('draft','ready','delivered','cancelled'));
ALTER TABLE transactions ADD COLUMN reversals JSONB NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(reversals) = 'array');
ALTER TABLE transactions ADD COLUMN paid_amount NUMERIC(14,2) CHECK (paid_amount >= 0);
UPDATE transactions SET paid_amount=total_amount WHERE payment_status='paid';
