import "dotenv/config";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import { z } from "zod";

const COOKIE_NAME = "judgebox_session";
const SESSION_TTL_SECONDS = 15 * 60;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
  throw new Error("JWT_SECRET must contain at least 32 bytes.");
}

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api",
};

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254),
  password: z.string().min(12),
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1),
}).strict();

function sendValidationError(res, parsed) {
  return res.status(400).json({
    error: {
      code: "INVALID_INPUT",
      message: "Check the submitted fields.",
      fields: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    },
  });
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions,
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

async function createSession(queryable, user) {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await queryable.query(
    `INSERT INTO auth_sessions (jti, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [jti, user.id, expiresAt],
  );

  return jwt.sign(
    { sub: user.id, jti },
    JWT_SECRET,
    {
      algorithm: "HS256",
      issuer: "judgebox",
      expiresIn: SESSION_TTL_SECONDS,
    },
  );
}

export function requireAuth(pool) {
  return async (req, res, next) => {
    const token = req.cookies?.[COOKIE_NAME];

    if (!token) {
      return res.status(401).json({
        error: {
          code: "AUTH_REQUIRED",
          message: "Authentication is required.",
        },
      });
    }

    let claims;
    try {
      claims = jwt.verify(token, JWT_SECRET, {
        algorithms: ["HS256"],
        issuer: "judgebox",
      });
    } catch {
      return res.status(401).json({
        error: {
          code: "INVALID_SESSION",
          message: "The session is invalid or expired.",
        },
      });
    }

    if (typeof claims !== "object" || !claims.sub || !claims.jti) {
      return res.status(401).json({
        error: {
          code: "INVALID_SESSION",
          message: "The session is invalid or expired.",
        },
      });
    }

    try {
      const { rows } = await pool.query(
        `SELECT u.id, u.name, u.email, u.role
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.jti = $1
           AND s.user_id = $2
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()`,
        [claims.jti, claims.sub],
      );

      if (rows.length === 0) {
        return res.status(401).json({
          error: {
            code: "INVALID_SESSION",
            message: "The session is invalid or expired.",
          },
        });
      }

      req.user = rows[0];
      req.sessionId = claims.jti;
      return next();
    } catch {
      return res.status(503).json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Authentication is temporarily unavailable.",
        },
      });
    }
  };
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "You do not have permission for this operation.",
        },
      });
    }

    return next();
  };
}

export function createAuthRouter(pool) {
  const router = Router();
  router.use(cookieParser());

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({
      error: {
        code: "TOO_MANY_ATTEMPTS",
        message: "Try again later.",
      },
    }),
  });

  router.post("/register", loginLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed);

    const { name, password } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    // bcrypt only uses up to 72 bytes of a password.
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        error: {
          code: "INVALID_INPUT",
          message: "Password is too long.",
        },
      });
    }

    let client;

    try {
      client = await pool.connect();
      await client.query("BEGIN");

      const user = {
        id: randomUUID(),
        name,
        email,
        role: "student",
      };
      const passwordHash = await bcrypt.hash(password, 12);

      await client.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'student')`,
        [user.id, user.name, user.email, passwordHash],
      );

      const token = await createSession(client, user);
      await client.query("COMMIT");

      setSessionCookie(res, token);
      return res.status(201).json({ user });
    } catch (error) {
      if (client) await client.query("ROLLBACK").catch(() => {});

      if (error.code === "23505") {
        return res.status(409).json({
          error: {
            code: "EMAIL_EXISTS",
            message: "An account with that email already exists.",
          },
        });
      }

      console.error("Registration failed:", error.code ?? error.name);
      return res.status(503).json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Registration is temporarily unavailable.",
        },
      });
    } finally {
      client?.release();
    }
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed);

    try {
      const email = parsed.data.email.toLowerCase();
      const { rows } = await pool.query(
        `SELECT id, name, email, role, password_hash
         FROM users
         WHERE LOWER(email) = $1`,
        [email],
      );

      const user = rows[0];
      const passwordMatches =
        user && await bcrypt.compare(parsed.data.password, user.password_hash);

      if (!passwordMatches) {
        return res.status(401).json({
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Email or password is incorrect.",
          },
        });
      }

      const publicUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      };

      const token = await createSession(pool, publicUser);
      setSessionCookie(res, token);
      return res.status(200).json({ user: publicUser });
    } catch (error) {
      console.error("Login failed:", error.code ?? error.name);
      return res.status(503).json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Login is temporarily unavailable.",
        },
      });
    }
  });

  router.get("/me", requireAuth(pool), (req, res) => {
    res.json({ user: req.user });
  });

  router.post("/logout", async (req, res) => {
    const token = req.cookies?.[COOKIE_NAME];

    if (token) {
      try {
        const claims = jwt.verify(token, JWT_SECRET, {
          algorithms: ["HS256"],
          issuer: "judgebox",
        });

        if (typeof claims === "object" && claims.jti) {
          await pool.query(
            `UPDATE auth_sessions
             SET revoked_at = NOW()
             WHERE jti = $1 AND revoked_at IS NULL`,
            [claims.jti],
          );
        }
      } catch (error) {
        if (!(error instanceof jwt.JsonWebTokenError)) {
          res.clearCookie(COOKIE_NAME, cookieOptions);
          return res.status(503).json({
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Logout could not be confirmed.",
            },
          });
        }
      }
    }

    res.clearCookie(COOKIE_NAME, cookieOptions);
    return res.status(200).json({ message: "Logged out." });
  });

  return router;
}