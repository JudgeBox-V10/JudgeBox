ALTER TABLE problems
    ADD COLUMN difficulty text NOT NULL DEFAULT 'Easy'
        CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
    ADD COLUMN input_specification text NOT NULL DEFAULT '',
    ADD COLUMN output_specification text NOT NULL DEFAULT '',
    ADD COLUMN problem_constraints text NOT NULL DEFAULT '',
    ADD COLUMN creator_id uuid REFERENCES users(id) ON DELETE RESTRICT,
    ADD COLUMN status text NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
    ADD CONSTRAINT problems_time_limit_supported_check
        CHECK (time_limit_ms BETWEEN 10 AND 5000),
    ADD CONSTRAINT problems_memory_limit_supported_check
        CHECK (memory_limit_bytes BETWEEN 1048576 AND 134217728
            AND memory_limit_bytes % 1048576 = 0),
    ADD CONSTRAINT problems_published_title_check
        CHECK (status <> 'PUBLISHED' OR char_length(btrim(title)) > 0),
    ADD CONSTRAINT problems_published_description_check
        CHECK (status <> 'PUBLISHED' OR char_length(btrim(description)) > 0);

CREATE INDEX problems_status_updated_idx ON problems (status, updated_at DESC, id);
CREATE INDEX problems_difficulty_status_idx ON problems (difficulty, status, title);
CREATE INDEX problems_creator_status_idx ON problems (creator_id, status, updated_at DESC);

CREATE OR REPLACE FUNCTION judgebox_set_problem_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS problems_updated_at_trigger ON problems;
CREATE TRIGGER problems_updated_at_trigger
    BEFORE UPDATE ON problems
    FOR EACH ROW EXECUTE FUNCTION judgebox_set_problem_updated_at();
