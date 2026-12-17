-- Izinkan metode pembayaran qris pada transactions.

ALTER TABLE transactions
  DROP CONSTRAINT ck_transactions_payment_method,
  DROP CONSTRAINT ck_transactions_payment_state,
  ADD CONSTRAINT ck_transactions_payment_method
    CHECK (payment_method IS NULL OR payment_method IN ('cash', 'transfer', 'qris')),
  ADD CONSTRAINT ck_transactions_payment_state
    CHECK (
      (payment_status = 'unpaid' AND payment_method IS NULL AND paid_at IS NULL)
      OR
      (payment_status IN ('paid', 'partial') AND payment_method IS NOT NULL AND payment_method IN ('cash', 'transfer', 'qris'))
    );
