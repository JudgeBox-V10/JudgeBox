
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const env = require("./config/env");
require("./config/deployment").validateProductionConfig();
const routes = require("./routes");
const { createAuthRouter, requireAuth, requireRole } = require("./auth");
const { getPool } = require("./config/database");
const authPool = { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
const errorMiddleware = require("./middleware/error.middleware");

const app = express();
app.disable('x-powered-by');
// Compose publishes only Nginx, which overwrites forwarded client IPs.
if (process.env.TRUST_FRONTEND_PROXY === '1') app.set('trust proxy', 1);

// CORS configuration
app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);

// Test-case payloads have their own bounded parser because each case field
// supports up to 1 MiB. Keep the normal API request limit for other routes.
const standardJson = express.json({ limit: env.bodyLimit });
const isTestCaseWrite = (req) => ["POST", "PATCH"].includes(req.method)
  && /^\/api\/(?:problems\/[^/]+\/testcases|testcases\/[^/]+)\/?$/i.test(req.path);
app.use((req, res, next) => isTestCaseWrite(req) ? next() : standardJson(req, res, next));

// Shared cookie parsing for all protected routes.
app.use(cookieParser());
// Reject state-changing cross-origin browser requests from untrusted origins.
app.use("/api", (req, res, next) => {
  const origin = req.get("Origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && origin !== env.corsOrigin) {
    return res.status(403).json({ error: { code: "FORBIDDEN", message: "Untrusted request origin." } });
  }
  next();
});
app.use("/api/auth", createAuthRouter(authPool));
app.get("/api/instructor/dashboard", requireAuth(authPool), requireRole("instructor"),
  (_req, res) => res.json({ message: "Instructor access granted." }));

// Register API routes
app.use("/api", routes);

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    path: req.originalUrl,
  });
});

// Centralized error handling
app.use(errorMiddleware);

module.exports = app;
