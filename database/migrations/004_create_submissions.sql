CREATE TABLE submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    problem_id uuid NOT NULL REFERENCES problems(id),
    source_code text NOT NULL CHECK (char_length(source_code) > 0),
    language text NOT NULL DEFAULT 'cpp' CHECK (language = 'cpp'),
    status text NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED', 'COMPILING', 'RUNNING', 'COMPLETED', 'FAILED')),
    verdict text CHECK (verdict IN ('AC', 'WA', 'CE', 'TLE', 'RE', 'IE')),
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    UNIQUE (id, problem_id)
);
CREATE INDEX submissions_user_history_idx ON submissions(user_id, created_at DESC);
CREATE INDEX submissions_problem_idx ON submissions(problem_id);
CREATE INDEX submissions_status_idx ON submissions(status, created_at);
