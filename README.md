# BizPilot API

Small Express 5 API using MongoDB/Mongoose. The API stores only real records. It does not create dashboard samples.

## Local setup

1. Install Node.js 20.19+ (or a newer supported LTS release).
2. Copy `.env.example` to `.env`.
3. Set `MONGODB_URI` to a local MongoDB URL or a MongoDB Atlas connection string.
4. Set a unique random `JWT_SECRET` with at least 32 characters. For example, generate one with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
5. Run `npm ci`, then `npm run dev`.
6. Check `http://localhost:4000/health`. It reports ready only after MongoDB connects.
7. Start the frontend from `bizpilot-saas-fs`; its `.env` should contain `BACKEND_URL=http://localhost:4000/api/v1`.

## Routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/health` | Readiness; no database details are returned |
| POST | `/api/v1/auth/signup` | Create account and private workspace |
| POST | `/api/v1/auth/login` | Start session |
| POST | `/api/v1/auth/logout` | Revoke all sessions for the account |
| GET | `/api/v1/auth/session` | Current user and workspace |
| PATCH | `/api/v1/auth/profile` | Update display name |
| GET | `/api/v1/workspaces/:workspaceId/dashboard?period=week` | Workspace summary, activity, empty real-data collections |
| POST | `/api/v1/workspaces/:workspaceId/tasks` | Store a task request as activity (it does not execute a task) |

Sessions use an eight-hour JWT in an HttpOnly, SameSite=Strict cookie. Production cookies are Secure. Passwords use Node's scrypt with unique salts. Changes require an exact configured Origin and the session CSRF token. Signup/login have stricter IP rate limits; all endpoints also have a global limit. API responses are bounded and validation errors are sanitized.

Every authenticated request reloads the user and workspace from the database. Workspace URLs must match the workspace on that session, and activity queries and writes include the authenticated `workspaceId`. User emails are globally unique; client business records are separated by workspace ID. Do not accept workspace ownership or permission flags from the browser.

## MongoDB Atlas setup (recommended)

Supabase is a PostgreSQL service and does not host MongoDB. Use MongoDB Atlas for this Mongoose backend. If you want Supabase instead, this backend needs a separate PostgreSQL rewrite.

1. Create a MongoDB Atlas account and a project for BizPilot.
2. Create a small cluster in the same region as the app/API.
3. In **Database Access**, create a database user with a generated password and only `readWrite` on the BizPilot database. This is separate from your Atlas website login.
4. In **Network Access**, allow only the API host's fixed outbound IP or your cloud provider's private network. Do not leave `0.0.0.0/0` enabled for a live database.
5. Choose **Connect → Drivers → Node.js**, copy the `mongodb+srv://` URI, replace the password placeholder, and use database name `bizpilot`.
6. Put that URI in the API host's secret environment as `MONGODB_URI`. Do not commit `.env` or put the URI in frontend variables.
7. Keep Atlas backups enabled, use TLS (Atlas URI enables it), and verify restore access.

## Deploying the first instance

- Set `NODE_ENV=production`, `PORT`, `FRONTEND_ORIGIN` (exact public frontend origin), `MONGODB_URI`, and `JWT_SECRET` in the host's secret configuration.
- Set `TRUST_PROXY=1` only when exactly one trusted reverse proxy/load balancer sits in front of Express and the origin cannot be reached directly. Otherwise keep it `0`. Restrict direct access to the API origin when using Cloudflare or a load balancer.
- Point the frontend's server-side `BACKEND_URL` to the API origin plus `/api/v1`, for example `https://api.example.com/api/v1`. The browser uses the frontend's same-origin `/backend` rewrite so the session cookie stays on the frontend host.
- Use HTTPS for frontend and API. Check health after deploy, then create a real account and verify login, task request, profile edit and logout.
- Keep this first deployment to one API instance while using the built-in in-memory rate limiter. Multiple instances need a shared rate-limit store before scaling.

## Current scope and production work still needed

This first working slice includes signup/login/logout, profile, isolated workspace storage, dashboard summary, task request persistence, CSRF checks, security headers, validation, rate limiting, and structured logs. It does not yet include email verification/reset, organization invitations/team roles, approval/workflow persistence, external integrations, or a task execution worker. New public signups are therefore not verified by email; add a mail provider and verification flow before treating signup as a fully managed commercial identity system. Keep the account owner as the only user until membership/role APIs are implemented.

## Verify

```bash
npm test
```

Tests cover API validation, malformed JSON, unauthenticated access, tenant mismatch, CORS allowlisting and readiness behavior without needing Atlas credentials. Run a real Atlas smoke test before deployment.
