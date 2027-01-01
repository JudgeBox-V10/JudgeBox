-- NULL indicates that no reliable preview is available (including legacy rows).
-- FALSE means a captured preview is complete, even if the program printed nothing.
ALTER TABLE evaluation_results
  ADD COLUMN stdout_preview_truncated boolean,
  ADD COLUMN stderr_preview_truncated boolean;
