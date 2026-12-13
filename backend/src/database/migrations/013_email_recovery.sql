ALTER TABLE users ADD COLUMN email TEXT CHECK (email = lower(btrim(email))),
  ADD COLUMN email_verified_at TIMESTAMPTZ CHECK (email_verified_at IS NULL OR email IS NOT NULL);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

-- Challenges issued before the channel change must not become valid email codes.
UPDATE password_reset_codes SET used_at = now() WHERE used_at IS NULL;
CREATE TABLE email_verification_codes (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX email_verification_user_idx ON email_verification_codes(user_id, created_at DESC);
ALTER TABLE email_verification_codes ENABLE ROW LEVEL SECURITY;
