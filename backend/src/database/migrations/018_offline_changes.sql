CREATE TABLE offline_changes (
  user_id bigint NOT NULL REFERENCES users(id),
  operation_id uuid NOT NULL,
  request jsonb NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);
ALTER TABLE offline_changes ENABLE ROW LEVEL SECURITY;
CREATE TABLE device_profiles (
  user_id bigint PRIMARY KEY REFERENCES users(id),
  value jsonb NOT NULL
);
ALTER TABLE device_profiles ENABLE ROW LEVEL SECURITY;
