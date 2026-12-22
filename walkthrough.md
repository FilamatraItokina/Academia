# Security Summary

- **Severity Overview**: Multiple high- and medium-severity vulnerabilities were identified and remediated across authentication/session revocation, authorization checks, rate limiting, Electron desktop isolation, offline cache hygiene, and mono-school refactoring leftovers.
- **Validation Status**: TypeScript (`tsc --noEmit`), production Vite build, and the automated Vitest test suite pass after remediation.

## Remediated Findings

| Area | Issue | Fix Applied |
| :--- | :--- | :--- |
| Sessions & Passwords | 7-day non-revocable tokens; no server logout or password-change endpoint | Added `users.token_version` (migration `0008_add_user_token_version.sql`), `jti` revocation set, 12-hour TTL, 32-char minimum signing secret, `POST /api/v1/auth/logout`, and `POST /api/v1/auth/change-password` with password strength enforcement and session rotation. |
| Authentication & Brute Force | Loose rate limits and spoofable `trust proxy = 1`; uniform error gaps | Gated `trust proxy` behind `TRUST_PROXY` (default `false`), added strict `authLimiter` (10 / 15 min), in-memory per-account/IP lockout (5 failures -> 15 min `429`), uniform login errors, and `exportLimiter` (20 / min) on heavy exports and database backups. |
| Access Control & Privilege Escalation | `PATCH /report-cards/:id` checked `report_cards:read`; `GET /settings/database-backup` allowed non-ADMIN; `user.service.ts` still gated password updates behind `LOCAL_SINGLE_PC_MODE` and lacked ADMIN-only checks | Restricted `PATCH /report-cards/:id` to `report_cards:manage`; restricted `GET /settings/database-backup` to `ADMIN` role (`requireRole('ADMIN')`); removed `LOCAL_SINGLE_PC_MODE` bypasses; required `ADMIN` to create/edit/delete/reset `ADMIN` users or grant `roles:manage`/`users:write`; bumped `token_version` on role change, password reset, or deactivation. |
| Electron Desktop Hardening | Plaintext token fallback when OS encryption unavailable; unverified IPC senders; metadata IPs allowed in remote server test; unrestricted cache/outbox writes | Removed plaintext token fallback; added `assertTrustedIpcSender` on all `startup:*` and `desktop:*` IPC handlers; blocked metadata/link-local hosts (`169.254.*`, `fe80::`, `metadata.google.internal`); enforced `0o600` permissions, 5 MB cap, and path confinement on cache/outbox; denied runtime permission requests and `will-attach-webview`; disabled DevTools in packaged builds. |
| Browser & API Hardening | Arbitrary localhost CORS origins in production; missing HTML CSP/frame headers; weak idempotency checks; sensitive keys unredacted in audit logs | Restricted arbitrary localhost CORS to non-production; added HTML CSP and `X-Frame-Options: DENY` in production; added SHA-256 request body binding, in-flight lock, and 24h TTL cleanup in idempotency middleware; added recursive secret/password/token redaction in `audit.service.ts`. |
| Integrity & Business Rules | 48-bit report card HMAC seal; CSV import bypassed class capacity mid-loop; broken `events:read` archive permission; plaintext PII cached client-side | Upgraded verification seal to 128 bits (8×4 hex groups); enforced per-row class capacity in `importStudentsFromCsv`; fixed events archive permission to `announcements:read`; removed `localStorage` bearer token writes; excluded sensitive PII roots (`students`, `guardians`, `attendance`, `grades`, `report-cards`, `teachers`) from offline cache. |
| Mono-School Cleanup | Dead `Changer d’école` button, broken `/schools/password` call, stale `req.currentSchool` TS errors, obsolete `.env.example` cloud vars | Removed dead UI button, wired password form to `/api/v1/auth/change-password`, resolved all 13 `tsc` errors from partial refactoring, deleted empty `src/server/modules/sync` folder, cleaned `.env.example` and `scripts/dev-electron.mjs`, and strengthened `scripts/preflight-prod.mjs`. |

## Needs Follow-Up

- **Build-time transitive dependency advisories (`bun audit`)**: `bun audit` reported 31 advisories in dev/build-time tooling (`drizzle-kit`'s bundled `esbuild <= 0.24.2`, `cross-spawn`, `glob`, `minimatch`, `plist`, `semver`, `tar` via `electron-builder` / `vite-plugin-pwa`). None are in Express runtime server code; upgrade those build tools in a controlled maintenance window without running blind `npm audit fix`.
- **In-memory rate-limit/lockout/revocation state**: Because Academia runs as a single local SQLite server process per school, in-memory `jti` revocation and brute-force lockout maps are appropriate; if a future deployment ever ran multiple server replicas, those maps should move into SQLite.

## PoC Verification

- **Single registration & password strength**: `tests/sqlite_local_auth.test.ts` proves weak registration password returns `400`, initial setup succeeds (`201`), and a second registration attempt returns `409`.
- **Session revocation on password change & logout**: `tests/sqlite_local_auth.test.ts` proves rotating a password invalidates the previous token (`401`) while the new token works (`200`), and `POST /api/v1/auth/logout` immediately invalidates the active token (`401`).
- **Role-based route enforcement**: `tests/sqlite_local_auth.test.ts` proves `PRINCIPAL` receives `403` on `GET /api/v1/settings/database-backup`, `ADMIN` receives `200` with a valid SQLite file header, and `SECRETARY` receives `403` on `PATCH /api/v1/report-cards/1`.
- **Brute-force lockout**: `tests/sqlite_local_auth.test.ts` proves 5 failed login attempts trigger `429` even with the correct password afterward.
- **Audit redaction, password rules, `jti` revocation & preflight**: `tests/security.test.ts` proves recursive redaction of sensitive keys, password complexity rejection, 12h max TTL and instant `jti` revocation, mono-school `/auth/mode` flags, and strict production env checks.
- **Report card cryptographic seal**: `tests/report_cards.test.ts` proves 128-bit seal generation, constant-time verification, tamper detection, and revocation lifecycle.
