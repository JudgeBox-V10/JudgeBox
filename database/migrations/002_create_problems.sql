CREATE TABLE problems (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE CHECK (char_length(btrim(slug)) > 0),
    title text NOT NULL CHECK (char_length(btrim(title)) > 0),
    description text NOT NULL,
    time_limit_ms integer NOT NULL DEFAULT 5000 CHECK (time_limit_ms > 0),
    memory_limit_bytes bigint NOT NULL DEFAULT 134217728 CHECK (memory_limit_bytes > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
