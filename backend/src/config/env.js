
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

function positiveInteger(value, name, fallback, minimum = 1, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  return parsed;
}

const env = {
  nodeEnv: validateNodeEnv(required("NODE_ENV")),
  port: parsePort(required("PORT")),
  corsOrigin: validateCorsOrigin(required("CORS_ORIGIN")),
  bodyLimit: validateBodyLimit(required("BODY_LIMIT")),

  // Database and judge integration settings
  databaseUrl: process.env.DATABASE_URL || null,
  judgeSocketPath: process.env.JUDGE_SOCKET_PATH || null,
  judgeTimeoutMs: positiveInteger(process.env.JUDGE_TIMEOUT_MS, "JUDGE_TIMEOUT_MS", 5000),
  judgeConnectTimeoutMs: positiveInteger(process.env.JUDGE_CONNECT_TIMEOUT_MS, "JUDGE_CONNECT_TIMEOUT_MS", 1000),
  resultCollectorIntervalMs: positiveInteger(process.env.RESULT_COLLECTOR_INTERVAL_MS, "RESULT_COLLECTOR_INTERVAL_MS", 2000, 100, 60000),
  resultCollectorBatchSize: positiveInteger(process.env.RESULT_COLLECTOR_BATCH_SIZE, "RESULT_COLLECTOR_BATCH_SIZE", 10, 1, 100),
  resultCollectorConcurrency: positiveInteger(process.env.RESULT_COLLECTOR_CONCURRENCY, "RESULT_COLLECTOR_CONCURRENCY", 2, 1, 10),
  judgeConnectRetries: positiveInteger(process.env.JUDGE_CONNECT_RETRIES, "JUDGE_CONNECT_RETRIES", 2, 0),
};

module.exports = Object.freeze(env);
