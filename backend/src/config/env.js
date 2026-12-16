
const path = require("node:path");
const dotenv = require("dotenv");

// Always load the backend's own .env file
dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

function required(name) {
  const value = process.env[name];

  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value.trim();
}

function parsePort(value) {
  const port = Number(value);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

function validateNodeEnv(value) {
  const allowed = ["development", "test", "production"];

  if (!allowed.includes(value)) {
    throw new Error(
      "NODE_ENV must be development, test, or production."
    );
  }

  return value;
}

function validateCorsOrigin(value) {
  try {
    const url = new URL(value);

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.origin !== value
    ) {
      throw new Error();
    }

    return value;
  } catch {
    throw new Error(
      "CORS_ORIGIN must be a valid HTTP or HTTPS origin without a path."
    );
  }
}

function validateBodyLimit(value) {
  if (!/^\d+\s*(b|kb|mb|gb)$/i.test(value)) {
    throw new Error(
      "BODY_LIMIT must use a valid size such as 100kb, 1mb, or 5mb."
    );
  }

  return value;
}

const env = {
  nodeEnv: validateNodeEnv(required("NODE_ENV")),
  port: parsePort(required("PORT")),
  corsOrigin: validateCorsOrigin(required("CORS_ORIGIN")),
  bodyLimit: validateBodyLimit(required("BODY_LIMIT")),

  // Optional future integration settings
  databaseUrl: process.env.DATABASE_URL || null,
  judgeSocketPath: process.env.JUDGE_SOCKET_PATH || null,
};

module.exports = Object.freeze(env);
