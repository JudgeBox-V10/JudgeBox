-- Immutable, server-only evaluation data captured when a submission is created.
ALTER TABLE submissions
  ADD COLUMN evaluation_time_limit_ms bigint,
  ADD COLUMN evaluation_memory_limit_bytes bigint,
  ADD CONSTRAINT submission_eval_time_check CHECK (evaluation_time_limit_ms > 0),
  ADD CONSTRAINT submission_eval_memory_check CHECK (evaluation_memory_limit_bytes > 0);

CREATE TABLE submission_test_cases (
  submission_id uuid NOT NULL,
  problem_id uuid NOT NULL,
  test_case_id uuid NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  input text NOT NULL,
  expected_output text NOT NULL,
  is_hidden boolean NOT NULL,
  PRIMARY KEY (submission_id, test_case_id),
  UNIQUE (submission_id, position),
  FOREIGN KEY (submission_id, problem_id) REFERENCES submissions(id, problem_id) ON DELETE CASCADE,
  FOREIGN KEY (test_case_id, problem_id) REFERENCES test_cases(id, problem_id)
);
ALTER TABLE submissions
  ADD COLUMN passed_test_count integer CHECK (passed_test_count >= 0),
  ADD COLUMN failed_test_count integer CHECK (failed_test_count >= 0);
ALTER TABLE evaluation_results ADD COLUMN cpu_time_ms bigint CHECK (cpu_time_ms >= 0);
