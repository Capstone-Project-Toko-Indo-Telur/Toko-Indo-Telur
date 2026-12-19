CREATE TABLE baileys_auth (
  session_id text PRIMARY KEY,
  snapshot bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON baileys_auth FROM PUBLIC;
ALTER TABLE baileys_auth ENABLE ROW LEVEL SECURITY;
-- Only the table owner (migration/runtime role) can access this private store.
