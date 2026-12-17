CREATE TABLE test_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    problem_id uuid NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    input text NOT NULL,
    expected_output text NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    is_hidden boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (problem_id, position),
    UNIQUE (id, problem_id)
);
