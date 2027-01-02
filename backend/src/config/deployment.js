// Production startup must fail closed on example credentials. Errors name the
// setting, never its value, so migration/container logs remain safe to share.
function validateProductionConfig(config = process.env) {
  if (config.NODE_ENV !== "production") return;
  const placeholder = value => typeof value !== "string" || !value.trim() || /^replace-with-/i.test(value);
  if (placeholder(config.JWT_SECRET) || Buffer.byteLength(config.JWT_SECRET) < 32) {
    throw new Error("JWT_SECRET must be a unique secret of at least 32 bytes; replace the example value.");
  }
  let url, password, username, database;
  try {
    url = new URL(config.DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) throw new Error();
    password = decodeURIComponent(url.password);
    username = decodeURIComponent(url.username);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch { throw new Error("DATABASE_URL must be a valid PostgreSQL connection URI."); }
  if (!username || !database || placeholder(password)) {
    throw new Error("DATABASE_URL must contain a database, user and non-placeholder password.");
  }
  // Compose's migration service also receives the initial database settings.
  // Detect mismatches before trying to authenticate; a pre-existing volume
  // may still require its original password.
  if (config.POSTGRES_PASSWORD !== undefined && (placeholder(config.POSTGRES_PASSWORD) || config.POSTGRES_PASSWORD !== password)) {
    throw new Error("POSTGRES_PASSWORD and DATABASE_URL must contain the same non-placeholder password.");
  }
  if (config.POSTGRES_USER !== undefined && config.POSTGRES_USER !== username) throw new Error("POSTGRES_USER must match DATABASE_URL.");
  if (config.POSTGRES_DB !== undefined && config.POSTGRES_DB !== database) throw new Error("POSTGRES_DB must match DATABASE_URL.");
}
module.exports = { validateProductionConfig };
