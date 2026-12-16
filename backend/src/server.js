import "dotenv/config";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pool } from "./db.js";
import { createAuthRouter, requireAuth, requireRole } from "./auth.js";

const app = express();
const port = Number(process.env.PORT || 3001);
const frontendOrigin =
  process.env.FRONTEND_ORIGIN || "http://localhost:5173";

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: frontendOrigin,
  credentials: true,
}));
app.use(express.json({ limit: "16kb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", createAuthRouter(pool));

app.get(
  "/api/instructor/dashboard",
  requireAuth(pool),
  requireRole("instructor"),
  (_req, res) => res.json({ message: "Instructor access granted." }),
);

app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
      },
    });
  }

  console.error("Request failed:", err.code ?? err.name);
  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An internal error occurred.",
    },
  });
});

try {
  await pool.query("SELECT 1");
  app.listen(port, () => {
    console.log(`JudgeBox auth API listening on port ${port}.`);
  });
} catch {
  console.error("Could not connect to PostgreSQL.");
  process.exit(1);
}