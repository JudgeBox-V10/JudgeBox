CREATE TABLE evaluation_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id uuid NOT NULL,
    test_case_id uuid NOT NULL,
    problem_id uuid NOT NULL,
    verdict text NOT NULL CHECK (verdict IN ('AC', 'WA', 'CE', 'TLE', 'RE', 'IE')),
    execution_time_ms bigint CHECK (execution_time_ms >= 0),
    memory_bytes bigint CHECK (memory_bytes >= 0),
    exit_code integer,
    termination_signal integer CHECK (termination_signal > 0),
    actual_output text,
    compiler_diagnostics text,
    runtime_diagnostics text,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (submission_id, problem_id) REFERENCES submissions(id, problem_id) ON DELETE CASCADE,
    FOREIGN KEY (test_case_id, problem_id) REFERENCES test_cases(id, problem_id),
    UNIQUE (submission_id, test_case_id)
);
CREATE INDEX evaluation_results_test_case_idx ON evaluation_results(test_case_id);
