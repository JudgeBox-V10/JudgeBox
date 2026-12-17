CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(80) NOT NULL CHECK (char_length(btrim(name)) > 0),
    email text NOT NULL CHECK (char_length(btrim(email)) > 0),
    password_hash text NOT NULL CHECK (char_length(password_hash) > 0),
    role text NOT NULL CHECK (role IN ('student', 'instructor')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE auth_sessions (
    jti uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
