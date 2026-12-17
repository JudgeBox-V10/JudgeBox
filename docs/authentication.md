# Authentication and role access (TECH-32 / TECH-33)

Merge TECH-31 first. Follow [database setup](database-setup.md) and run the migrations before enabling auth.

In backend/.env set DATABASE_URL, NODE_ENV=development, PORT=3000 and CORS_ORIGIN=http://localhost:5173. Generate a fresh JWT_SECRET with `openssl rand -hex 32` and put it only in the local .env file. Never use the example secret from an earlier branch. Authentication is unavailable without a sufficiently long secret; the independent health endpoint remains available.

Run `npm ci` and `npm start` in backend. In frontend run `npm ci` and `npm run dev`. Vite proxies /api to localhost:3000 by default. For deployment use a same-site HTTPS reverse proxy or configure VITE_API_URL and the allowed browser origin consistently. Do not disable secure cookies for production.

| Method | Path | Purpose |
|---|---|---|
| POST | /api/auth/register | Create a student account with name, email and password |
| POST | /api/auth/login | Authenticate with email and password |
| GET | /api/auth/me | Return the authenticated user |
| POST | /api/auth/logout | Revoke the current session and clear its cookie |
| GET | /api/instructor/dashboard | Demonstrate instructor-only access |

Public registration always creates a student. The development seed creates instructor and student examples; privileged accounts must be provisioned by trusted administration. Protect future API routes with requireAuth and requireRole; never trust a client-supplied role. Session cookies are HttpOnly, SameSite=Strict, secure in production and expire after 15 minutes; each protected request checks the database session and current role. Authentication endpoints return controlled failures when storage is unavailable.

Run `npm test` for local backend tests. Set TEST_DATABASE_URL to a dedicated test database and run `npm run test:db` for isolated real PostgreSQL tests of migrations, authentication and role enforcement. The frontend build can be verified with `npm run build` in frontend.
