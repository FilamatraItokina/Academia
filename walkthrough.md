# Security Summary

**Reviewed Files**: 36
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unverified Email Sign-In | `src/server/middleware/auth.ts` | 42 | Firebase ID tokens were accepted solely on email presence without verifying that the email address was actually confirmed. | High | Fixed | Required `decoded.email_verified === true` before accepting any authenticated request. |
| Account Link Hijacking & First-Run Race | `src/server/modules/users/user.repository.ts` | 148 | User sync matched by email and unconditionally overwrote an existing `uid`, and first-admin bootstrap lacked transaction locking. | High | Fixed | Serialized sync inside a PostgreSQL advisory-locked transaction and rejected login when an existing non-null `uid` differs. |
| Unauthenticated API Spec Exposure | `src/server/modules/docs/openapi.ts` | 228 | `/api/v1/docs/openapi.json` exposed all backend routes and security metadata without authentication. | Medium | Fixed | Added `requireAuth` and `requirePermission('settings:read')`, and switched `SettingsPage.tsx` to an authenticated fetch download. |
| Cross-Class Grade Summary Access | `src/server/modules/grades/grade.service.ts` | 462 | Teachers could query full term averages and student rankings for any class, even classes they do not teach. | High | Fixed | Enforced subject-assignment verification so non-direction teachers only access classes where they are assigned at least one subject. |
| Non-Staff Analytics Access | `src/server/modules/grades/grade.service.ts`, `src/server/modules/attendance/attendance.service.ts` | 863, 70 | Cross-class grade and attendance analytics relied only on generic route permissions rather than verifying school staff role membership. | Medium | Fixed | Restricted both analytics services explicitly to school staff roles (`ADMIN`, `PRINCIPAL`, `SECRETARY`, `TEACHER`, `SUPERVISOR`). |
| Cross-User Offline Cache Leakage | `src/App.tsx`, `src/client/context/AuthContext.tsx`, `vite.config.ts` | 44, 69, 89 | Offline query cache and Workbox API cache were shared across browser sessions and stored user/role/audit responses without clearing on logout or user switch. | High | Fixed | Scoped React Query persistence per user UID, excluded sensitive auth/admin routes from caches, and purged browser/Service Worker caches on logout and UID change. |
| Missing Security & Cache Headers | `src/server/app.ts`, `src/server/modules/report-cards/report-card.routes.ts` | 19, 221 | Express leaked `X-Powered-By`, lacked protective response headers, allowed caching of sensitive responses/PDFs, and applied uniform rate limits everywhere. | Medium | Fixed | Disabled `x-powered-by`, added standard security headers and strict API CSP, enforced `no-store` on sensitive endpoints and PDFs, and tightened rate limits on auth/admin/import routes. |
| Unbounded SSE Connections | `src/server/modules/attendance/attendance.routes.ts` | 16 | `/api/v1/attendance/stream` allowed unlimited concurrent Server-Sent Events connections per user or globally. | Medium | Fixed | Capped active SSE streams to 5 per user and 200 globally, returning HTTP `429` when limits are exceeded. |
| Unsafe Image URLs & Client Rendering | `src/server/modules/students/student.schema.ts`, `src/client/utils/safeUrl.ts` | 7, 7 | Student photos allowed cleartext `http://` and local/private network addresses, and image elements rendered URLs without client scheme checks. | Medium | Fixed | Restricted server URLs to public `https://` hosts or PNG/JPEG/WebP data URIs, and added `sanitizeImageSrc` across avatar and student image tags. |
| Unbounded CSV Import & Validation Bypass | `src/server/modules/students/student.service.ts` | 298 | Bulk CSV import had no row-count limit and bypassed full field validation schemas used by manual student creation. | Medium | Fixed | Added a 500-row per-batch cap (`MAX_CSV_IMPORT_ROWS`) and validated every parsed row through `createStudentSchema`. |
| Search Wildcard & Malformed JSON Handling | `src/server/shared/sanitize.ts`, `src/server/middleware/errorHandler.ts` | 9, 21 | User search strings were interpolated into `ILIKE` filters without escaping `%`/`_`/`\`, and malformed JSON triggered HTTP `500`. | Low | Fixed | Escaped `ILIKE` pattern metacharacters across all search repositories and returned HTTP `400` (`INVALID_JSON`) on parse syntax errors. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Database Queries | `src/server/modules/students/student.repository.ts` | All SQL queries use Drizzle parameterized builders without raw string interpolation. |
| Secrets & Credentials | `.env.example`, `src/lib/firebase-admin.ts` | Private credentials and Firebase Admin configuration stay strictly on the server via `process.env`. |
| Role-Based Access Control | `src/server/middleware/auth.ts` | Every protected route enforces verified Firebase ID tokens and granular RBAC permission checks. |
| Audit Logging | `src/server/modules/audit/audit.service.ts` | Authentication events, role updates, grades, report card validations, and CSV imports are recorded in the audit log. |

---

## PoC Verification

### 1. Unverified Email & Account Link Hijacking

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Email Verification & UID Binding Check |
| Impact | High |
| Affected File | `src/server/middleware/auth.ts:42` & `src/server/modules/users/user.repository.ts:169` |
| Test Scenario | A token with `email_verified: false` or a colliding email carrying a different Firebase `uid` hits `/api/v1/auth/me`. |

#### How It Was Fixed
`requireAuth` now rejects unverified email tokens, and `syncFirebaseUser` executes inside an advisory-locked transaction that forbids overwriting an existing non-null `uid`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Bearer token is verified by `adminAuth.verifyIdToken` in `src/server/middleware/auth.ts:37` | Token claims extracted |
| 2 | Guard at `src/server/middleware/auth.ts:42` checks `!decoded.email || decoded.email_verified !== true` | **Unverified token rejected (401)** |
| 3 | For verified tokens, `syncFirebaseUser` locks and checks `existing.uid !== null && existing.uid !== params.uid` at `src/server/modules/users/user.repository.ts:169` | **UID collision blocked (403 Forbidden)** |

#### Conclusion
**Fix Verified** - Only verified accounts can authenticate, and existing accounts cannot be reassigned to a different external authentication ID.

---

### 2. Unauthenticated API Documentation Endpoint

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Route Authentication & Permission Guard |
| Impact | Medium |
| Affected File | `src/server/modules/docs/openapi.ts:228` |
| Test Scenario | Unauthenticated `GET /api/v1/docs/openapi.json` request. |

#### How It Was Fixed
Protected `/openapi.json` with `requireAuth` and `requirePermission('settings:read')`, and updated the Settings UI to download the spec using an authenticated `Bearer` request.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `GET /api/v1/docs/openapi.json` in `src/server/modules/docs/openapi.ts:228` | Enters router |
| 2 | `requireAuth` middleware checks `Authorization: Bearer` header (`src/server/middleware/auth.ts:25`) | Missing header throws `UnauthorizedError` |
| 3 | Response returns HTTP `401` with `Cache-Control: private, no-store` (`src/server/app.ts:76`) | **Blocked safely** |

#### Conclusion
**Fix Verified** - Unauthenticated callers can no longer enumerate internal API endpoints.

---

### 3. Horizontal Access to Other Classes' Term Summaries

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Class Assignment Authorization Check |
| Impact | High |
| Affected File | `src/server/modules/grades/grade.service.ts:462` |
| Test Scenario | A teacher assigned only to class A requests `GET /api/v1/grades/class-summary?classId=B&termId=1`. |

#### How It Was Fixed
`getClassTermSummary` now loads the class's assigned subjects and runs `assertCanViewClassTermSummary` to verify the teacher is assigned to at least one subject in that class (unless direction/admin).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `getClassTermSummary` resolves `{ isStaffPrivileged, teacherId }` at `src/server/modules/grades/grade.service.ts:450` | Identifies non-privileged teacher |
| 2 | Loads class subjects and calls `assertCanViewClassTermSummary` (`src/server/modules/grades/grade.service.ts:463`) | Checks `teacherId` membership |
| 3 | Teacher ID not found in `classSubjectTeacherIds` (`src/server/modules/grades/grade.service.ts:57`) | **Throws ForbiddenError (403)** |

#### Conclusion
**Fix Verified** - Teachers cannot read student averages or rankings for classes they do not teach.

---

### 4. Cross-User Offline Cache Exposure

#### Summary
| Field | Value |
|---|---|
| Issue Type | Shared Browser Cache Persistence Across Accounts |
| Impact | High |
| Affected File | `src/App.tsx:44`, `src/client/context/AuthContext.tsx:69`, `vite.config.ts:89` |
| Test Scenario | User A views users/roles/audit logs, signs out or switches to User B on the same browser, and inspects `localStorage` or Cache Storage. |

#### How It Was Fixed
Excluded sensitive endpoints (`/auth`, `/users`, `/roles`, `/audit-logs`, `/docs`) from both Workbox runtime caching and persisted React Query entries, scoped query storage keys by `uid`, and purged all caches on sign-out or UID change.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Service worker receives `GET /api/v1/users` (`vite.config.ts:92`) | Excluded by `urlPattern`, bypassed from Cache Storage |
| 2 | React Query attempts persistence (`src/client/services/offlineCache.ts:14`) | `EXCLUDED_QUERY_ROOTS` drops sensitive keys; others stored under `academia-rq-cache-v2:<uid>` |
| 3 | User signs out or switches UID (`src/client/context/AuthContext.tsx:72`, `114`) | `clearUserOfflineCaches` clears `queryClient`, `localStorage`, and `academia-api-cache` |

#### Conclusion
**Fix Verified** - Cached offline academic data is isolated per signed-in user and purged when ending or switching sessions.

---

### 5. Unsafe Image URLs, CSV Batch Abuse, and Search Wildcards

#### Summary
| Field | Value |
|---|---|
| Issue Type | Insufficient Input Validation & Resource Limits |
| Impact | Medium |
| Affected File | `src/server/modules/students/student.schema.ts:7`, `src/server/modules/students/student.service.ts:298`, `src/server/shared/sanitize.ts:9` |
| Test Scenario | Submitting `http://169.254.169.254/latest/meta-data/` or `javascript:alert(1)` as a photo URL, or importing >500 CSV rows. |

#### How It Was Fixed
`isSafeHttpsImageUrl` restricts external image URLs to public `https:` origins without private/loopback IPs or credentials, `sanitizeImageSrc` filters rendered image tags in the browser, and `importStudentsFromCsv` caps batches at 500 rows validated through `createStudentSchema`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `http://169.254.169.254/...` enters `safePhotoUrlSchema` (`src/server/modules/students/student.schema.ts:14`) | `isSafeHttpsImageUrl` returns `false` -> **Rejected (400)** |
| 2 | `javascript:alert(1)` passed to `sanitizeImageSrc` (`src/client/utils/safeUrl.ts:11`) | Fails `https:` and base64 regex -> **Returns `null`** |
| 3 | >500-row CSV hits `importStudentsFromCsv` (`src/server/modules/students/student.service.ts:307`) | **Throws `ValidationError` (400)** before touching the database |

#### Conclusion
**Fix Verified** - Unsafe URLs, oversized CSV imports, and wildcard search patterns are blocked or neutralized before processing.
