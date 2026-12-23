ALTER TABLE test_cases
ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();