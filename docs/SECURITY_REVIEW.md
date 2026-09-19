# Security Review — V1 (Stage 2)

Date: 2026-09-19. Reviewer: implementation agent, by code review plus executed tests.
Scope: `apps/api`, `apps/web`, `packages/domain`, `packages/content`, database schema and migrations,
dependency tree, and the local deployment configuration.

Method:

- line-level review of authentication, authorization, session handling, input validation, SQL construction,
  rendering and audit paths;
- executed tests: `apps/api/test/auth-security.test.ts`, `security-boundaries.test.ts`,
  `reporting-privacy.test.ts`, `analytics-validation.test.ts`, and browser tests in `apps/web/e2e`;
- pattern scans for injection sinks and secrets;
- `npm audit` for production and development dependency trees.

Severity uses: **High** (exploitable, real impact), **Medium** (limited impact or needs preconditions),
**Low** (hardening), **Informational** (no finding; recorded because it was checked).

## Findings

| ID | Severity | Area | Evidence | Fix | Status | Residual risk |
|---|---|---|---|---|---|---|
| **S-01** | Medium | Authorization (BOLA) | `POST /api/sessions` with `scenarioKey` started **any** published scenario, ignoring the learner's audience segments. The library UI filtered by audience, but the API did not. | Audience eligibility is now enforced server-side in `SessionService.start`; mismatches return 403. | **Fixed** (`apps/api/src/sessions/service.ts`); regression test "refuses scenarios outside the learner's audience segments". | None known. Recommendation and campaign paths were already scoped. |
| **S-02** | Medium | Session handling (client) | Signing out revoked the server session, but the SPA kept rendering the previous user's dashboard until a manual reload: `queryClient.clear()` detached the mounted session query, so the app never re-rendered. On a shared device the previous learner's data stayed on screen. | Session query is reset (`setQueryData(["me"], null)`) and only other caches are removed. | **Fixed** (`apps/web/src/api/auth.tsx`); browser regression test "sign out ends the session" (also checks that a protected route renders the login screen). | None known. Server-side revocation always worked (verified in `auth-security.test.ts`). |
| **S-03** | Low | Network trust | `trustProxy` was enabled whenever `NODE_ENV=production`. Without a real proxy in front, a client could spoof `X-Forwarded-For` to evade per-IP rate limits and poison audit-log IPs. | Proxy trust is now opt-in via `TRUST_PROXY`, defaulting to false. | **Fixed** (`apps/api/src/config.ts`, `app.ts`). | Deployments behind a proxy must set `TRUST_PROXY=true`; documented in README. |
| **S-04** | Low | Web security headers | The API sent a strict CSP, but the SPA was assumed to be served by an unspecified static host, so in production the HTML could ship with no CSP, no `frame-ancestors`, no `X-Content-Type-Options`. | Optional single-origin serving (`SERVE_WEB=true`) delivers the built SPA from the API with its own CSP (`default-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'`), plus the existing helmet headers. | **Fixed** (`apps/api/src/app.ts`). | If the SPA is served by a different host instead, that host must set equivalent headers — stated in README. `style-src` needs `'unsafe-inline'` because the UI uses React inline style attributes (S-09). |
| **S-05** | Low | Accessibility / focus containment | On viewports below 860px the closed navigation drawer was only translated off-screen: it stayed in the accessibility tree and in the keyboard tab order. | Closed drawer is `visibility: hidden` and becomes visible only when opened. | **Fixed** (`apps/web/src/styles/app.css`); covered by the mobile browser tests. | None known. |
| **S-06** | Low | Accessibility (contrast) | Muted text (`--ink-muted: #75736d`) measured 4.37:1 on the page background and 3.94:1 on sunken surfaces — below WCAG AA 4.5:1 (axe-core, serious). Affected timestamps, hints and metric denominators. | Recomputed to `#67655e`: ≥4.84:1 on every light surface used. The leadership maturity list also dropped opacity-dimmed text. | **Fixed**; axe-core scans of 12 authenticated pages now report zero serious/critical violations. | Dark-mode muted text was already ≥5.4:1. |
| **S-07** | Low | Input validation | `POST /api/authoring/validate` accepted arbitrary JSON up to the 512 KB body limit from any `authoring:view` holder. | Confirmed bounded: Fastify `bodyLimit` (512 KB) rejects larger payloads, the Zod schema rejects unknown shapes, and validation is pure CPU work with no I/O. | **Accepted, verified** (`security-boundaries.test.ts` "rejects oversized payloads"). | A malicious author could still submit many mid-size documents; mitigated by the global rate limit (300 req/min per IP by default). |
| **S-08** | Low | Authentication | After a lockout expires, `failed_login_count` restarts at 0, so an attacker gets another 5 attempts per 15-minute window per account (~480 guesses/day/account). | Accepted: combined with the login rate limit (10/min per IP by default) and a 12-character minimum password. | **Accepted** | Password spraying across many accounts remains possible from many IPs. Mitigation if needed: exponential lockout or breach-password checks (not implemented). |
| **S-09** | Informational | CSP | The web CSP requires `style-src 'unsafe-inline'` because the UI uses React inline style attributes. | Recorded. Scripts are restricted to same-origin bundles; no `unsafe-inline`/`unsafe-eval` for scripts. | **Accepted** | CSS injection would require an existing HTML-injection flaw; none found (S-13). |
| **S-10** | Informational | Dependencies | `npm audit` (production tree): **0 vulnerabilities**. Development tree: one **low** advisory, GHSA-g7r4-m6w7-qqqr in `esbuild` (via `tsup`/`tsx`), affecting esbuild's dev server on Windows. | Not used: the project never runs esbuild's dev server. Unused dependency `fastify-plugin` removed. | **Accepted** | Applies only to developer machines running the build tooling. |
| **S-11** | Informational | Account security | No SSO, no MFA and no forced password rotation for platform accounts, including `program_admin`. | Recorded as a product limitation. | **Open (documented)** | A compromised administrator password grants access to individual learner data (which is audited but not prevented). SSO/MFA is the recommended next step. |
| **S-12** | Informational | Privacy | Individual learner drill-down (`/api/admin/users/:id/skills`) is restricted to `program_admin`, requires a free-text purpose of ≥10 characters, and writes an audit entry with that purpose. | Verified by test; aggregate views suppress groups below `min_aggregate_group_size` (default 5). | **Accepted** | A program administrator can still view individual data for a fabricated purpose. Detection (audit log) rather than prevention, which matches the product's non-punitive intent. |

## Verified-secure areas (no finding)

| Area | What was checked | Evidence |
|---|---|---|
| SQL injection | Every query uses parameter placeholders. The only template interpolation in SQL is module-level constants (`VERSION_COLUMNS`, `LEVEL_RANK`, `SELECT_RECOMMENDATION`) and generated `$n` indexes; report filters bind user values as parameters. Retention deletes iterate a hardcoded table list. | Source scan of `apps/api/src/**`; `analytics-validation.test.ts` exercises filtered report queries. |
| XSS / HTML injection | No `dangerouslySetInnerHTML`, no `innerHTML`, no `eval`. Scenario content renders as React text nodes; simulated links are `<span>`s that cannot navigate. | Static assertion test ("source contains no raw HTML injection sinks") plus browser test asserting zero `a[href^=http]` in artifacts. |
| Credential capture | The scenario player contains **no input or textarea elements at all**; "entering a password" is a multiple-choice option. | Browser test counts inputs on the player page (must be 0). |
| Answer leakage | Public session view strips option classifications, skill effects, score deltas, real link targets and un-inspected reveal text. | `engine.test.ts` (unit) + browser test asserting the markup contains no classification or un-inspected reveal text. |
| CSRF | `SameSite=Strict` cookie plus a per-session token required on every non-GET request (timing-safe compare), plus an `Origin` allowlist check. | `auth-security.test.ts` (missing token → 403; foreign Origin → 403). |
| Session storage | 256-bit tokens; only the SHA-256 hash is stored; idle timeout 30 min; absolute timeout 12 h; revoked on logout and when an account is disabled. | `auth-security.test.ts`, `security-boundaries.test.ts` (idle, absolute, disable-revocation). |
| Password storage | Argon2id (`@node-rs/argon2`, m=19 MiB, t=2, p=1); uniform error message and a dummy-hash verification path for unknown accounts. | Code review; `auth-security.test.ts` (no enumeration, hash never returned). |
| Object-level access | Sessions, debriefs and recommendations are always scoped by `user_id`; manager reports are scoped to `manager_departments`. | `security-boundaries.test.ts`, `reporting-privacy.test.ts`. |
| Mass assignment | Request bodies are parsed by explicit Zod schemas; `POST /api/sessions` is `.strict()`, so injected `origin`/`userId` are rejected. | `security-boundaries.test.ts`. |
| Evidence integrity | `session_events`, `learner_activity_events` and `audit_log` reject UPDATE/DELETE via triggers (except an explicit, audited retention purge). Scenario versions are immutable once they leave draft, and lifecycle transitions are enforced in the database. | `learning-loop.e2e.test.ts`, `authoring.test.ts`, `security-boundaries.test.ts`. |
| Concurrency | Commands carry `expectedSeq`; concurrent duplicates produce exactly one accepted decision. | `security-boundaries.test.ts`. |
| File uploads / path traversal | No upload endpoints. Static serving (when enabled) normalizes and confines paths under `dist`; the training route's id pattern rejects encoded traversal. | Code review; `security-boundaries.test.ts`. |
| CORS | No CORS plugin: the API is same-origin only, and cross-origin requests with an `Origin` header are rejected. | Code review; `auth-security.test.ts`. |
| Error and secret leakage | Central error handler returns codes and messages only; stack traces only when `NODE_ENV=development`. `.env` is git-ignored and untracked; the only credential-looking literal in the repository is a local test fixture password in `apps/api/test/harness.ts`. | `auth-security.test.ts`; `git grep` scan; `git ls-files` shows only `.env.example`. |
| Audit coverage | Logins (success/failure), logout, user creation/updates, scenario lifecycle transitions, campaign changes, maturity and indicator entries, settings changes, individual data access, derived rebuilds, skill refreshes and retention purges. | `security-boundaries.test.ts`, audit page browser test. |

## Deployment requirements (must be satisfied by the operator)

1. Serve over HTTPS and set `COOKIE_SECURE=true` (the API refuses to start in production without it).
2. Set `TRUST_PROXY=true` **only** when a trusted reverse proxy sets `X-Forwarded-For`.
3. Either serve the SPA from the API (`SERVE_WEB=true`) or ensure the static host sends the same CSP and
   security headers.
4. Use a least-privilege database role for the application (it needs DML on application tables; DDL only
   during migrations).
5. Keep the default rate limits (`LOGIN_RATE_LIMIT_PER_MINUTE=10`, `RATE_LIMIT_PER_MINUTE=300`); the local
   `.env` raises them so browser test suites are not throttled.
6. Decide and configure a retention period (`event_retention_days`); none is assumed by the platform.
