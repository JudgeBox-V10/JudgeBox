-- Demo identities are distinct from ordinary registered accounts.
ALTER TABLE users ADD COLUMN demo_role text
  CHECK (demo_role IS NULL OR demo_role IN ('student', 'instructor'));
ALTER TABLE users ADD CONSTRAINT users_demo_role_matches
  CHECK (demo_role IS NULL OR demo_role = role);
CREATE UNIQUE INDEX users_single_demo_instructor ON users (demo_role)
  WHERE demo_role = 'instructor';
