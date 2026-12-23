ALTER TABLE submissions ADD COLUMN idempotency_key text;
ALTER TABLE submissions ADD COLUMN daemon_accepted_at timestamptz;
ALTER TABLE submissions ADD CONSTRAINT submissions_idempotency_key_format
  CHECK (idempotency_key IS NULL OR char_length(idempotency_key) BETWEEN 1 AND 128);
CREATE UNIQUE INDEX submissions_user_idempotency_key_idx
  ON submissions(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
