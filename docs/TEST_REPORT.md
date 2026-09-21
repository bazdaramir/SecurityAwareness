# Test Report — Stage 2

Date: 2026-09-19. All results below were produced by executing the commands shown, on Windows 11,
Node 24, PostgreSQL 16 (Docker, `127.0.0.1:5433`), Chromium via Playwright.
Nothing in this report is estimated.

## Summary

| Suite | Command | Result |
|---|---|---|
| Static types | `npm run typecheck` | **0 errors** (4 projects) |
| Domain + content unit | `npm run test:unit` | **84 passed / 84**, 6 files |
| API integration (real Postgres) | `npm run test:api` | **70 passed / 70**, 7 files |
| Browser (Playwright + axe-core) | `npx playwright test` in `apps/web` | **26 passed / 26**, 46.5 s |
| Production build | `npm run build` | success (`apps/api/dist`, `apps/web/dist`) |
| Dependency audit | `npm audit --omit=dev` / full | **0 vulnerabilities** prod, **1 low** dev-only (esbuild, GHSA-g7r4-m6w7-qqqr) |

Total automated tests: **180**. No test is skipped, quarantined or marked `.todo`.

## Unit tests (`packages/domain`, `packages/content`) — 84

| File | Tests | Covers |
|---|---|---|
| `domain/test/engine.test.ts` | 16 | State machine, command validation, `expectedSeq` conflicts, timing capture, public-view redaction (classifications, skill effects, real link targets, un-inspected reveal text) |
| `domain/test/adaptive-rules.test.ts` | 15 | Rule order R1→R6, step-up after success, remediation after failure, cooldown, reproducibility of the same input, 6-entry rule trace, estimator bounds/bands/minimum evidence, null when no scenario is eligible (**new in Stage 2**) |
| `domain/test/behavioral-chain.test.ts` | 12 | The two required end-to-end behavioral chains (repeated urgency failure → *emerging* + urgency reassessment; sustained success → higher challenge, not repeated beginner content) |
| `domain/test/validate.test.ts` | 10 | Scenario schema validation and rejection cases |
| `domain/test/estimator.test.ts` | 8 | Recency-weighted Beta-Bernoulli estimator, half-life decay, staleness, trend |
| `content/test/content.test.ts` | 8 | All 15 scenarios valid, taxonomy referential integrity, domain/skill coverage, fictional brands only |

## API tests (`apps/api`) — 70

Run against a real `awareness_test` database with migrations applied per run; a controllable clock
allows idle/absolute-timeout and longitudinal tests without waiting.

| File | Tests | Covers |
|---|---|---|
| `security-boundaries.test.ts` | 17 | IDOR on sessions/debriefs/recommendations, audience enforcement, malformed vs unknown ids, path traversal, mass assignment, role escalation, self-disable, idle + absolute session expiry, disable-revocation, command concurrency, replay, append-only triggers, audit coverage, API headers, oversized payload, single-origin SPA serving (**new in Stage 2**) |
| `auth-security.test.ts` | 14 | Argon2id, no user enumeration, CSRF token + Origin check, login rate limit and lockout, RBAC per route |
| `analytics-validation.test.ts` | 10 | API metrics cross-checked against independent SQL: rates, opportunity denominators, one fact per event, monthly-trend bounds, filters actually narrowing, timing-outlier exclusion, suppression, skill-state freshness, deterministic as-of recompute, effectiveness rates in range (**new in Stage 2**) |
| `learning-loop.e2e.test.ts` | 10 | Full loop over HTTP: start → decisions → debrief → evidence → skill state → recommendation; immutability |
| `authoring.test.ts` | 7 | draft → review → approved → published → retired, separation of duties, version immutability |
| `reporting-privacy.test.ts` | 6 | Aggregate suppression below `min_aggregate_group_size`, manager scoping, audited individual drill-down |
| `dashboards-smoke.test.ts` | 6 | Every dashboard endpoint over simulated history |

## Browser tests (`apps/web/e2e`) — 26

Real Chromium against the built SPA and a live API. **These were executed, not asserted.**
Every authenticated page is scanned with axe-core (WCAG 2 A/AA rules).

| File | Tests | Covers |
|---|---|---|
| `learner.spec.ts` | 7 | Sign in, home, play a scenario end to end, debrief content, skill profile, micro-training, sign out |
| `dashboards.spec.ts` | 7 | Program, team, leadership, executive, audit log, suppression notices, skill-freshness label |
| `studio.spec.ts` | 5 | Author → submit → review by a different account → publish → playable → retire |
| `responsive-and-safety.spec.ts` | 5 | 1440×900 / 768×1024 / 375×812 layouts, no horizontal overflow, mobile drawer focus containment, keyboard focus order, and the safety assertions below |

Safety assertions executed in the browser (fresh user, fresh session):

- scenario artifacts contain **0** real anchors (`a[href^=http]`) — simulated links cannot navigate;
- the scenario player contains **0** `input`/`textarea` elements — credentials cannot be captured;
- page markup contains no option classification, no skill effect and no un-inspected reveal text.

Accessibility result: **0 serious/critical axe violations** across 12 authenticated pages, after the
Stage 2 contrast and focus-containment fixes (S-05, S-06 in [SECURITY_REVIEW.md](SECURITY_REVIEW.md)).

## Data-pipeline verification (executed)

| Step | Command | Result |
|---|---|---|
| Clean migrate + seed | `docker compose down -v && docker compose up -d db && npm run db:seed` | 15 scenarios published, 18 skills, 9 micro-trainings |
| Demo history | `npm run db:seed:demo` | 58 users, 627 sessions |
| Derived rebuild | `npm run rebuild:derived` | 627 sessions / 58 users reprocessed |
| Skill refresh | `npm run skills:refresh` | 58 learners recomputed, audited as `skills.refreshed` |

**Rebuild determinism (measured, with a caveat).** After `rebuild:derived`, `decision_facts` and
`skill_state_snapshots` are byte-identical to the pre-rebuild state (verified by md5 over an ordered
dump). `user_skill_states` is **not** byte-identical, because it is an *as-of-now* projection: recency
weighting decays between the original computation and the rebuild. This is correct behaviour, not
drift — recomputation at a fixed `asOf` is exactly reproducible, which
`analytics-validation.test.ts` asserts. Stage 2 therefore added `npm run skills:refresh` and exposed
`skills.freshness` in the reporting API and dashboards so a stale cache is visible rather than silent.

## Defects found by testing in Stage 2 (all fixed)

| # | Found by | Defect |
|---|---|---|
| 1 | Browser test | Sign-out revoked the server session but the SPA kept rendering the previous user's dashboard (S-02) |
| 2 | axe-core | `--ink-muted` at 4.37:1 and opacity-dimmed maturity text failed WCAG AA (S-06) |
| 3 | Browser test (mobile) | Closed navigation drawer stayed in the tab order and accessibility tree (S-05) |
| 4 | API test | `POST /api/sessions` accepted any published scenario regardless of audience (S-01) |
| 5 | Browser test | Long inspect-action labels were clipped in the player |

## What was **not** tested

- No load, stress, soak or performance testing was run; no latency or throughput figures exist.
- Browser coverage is Chromium only. Firefox, WebKit, Safari, real mobile devices and screen readers
  (NVDA/JAWS/VoiceOver) were **not** tested; axe-core is automated checking, which does not certify
  accessibility.
- No penetration test by an independent party; the security review is code review plus the tests above.
- No deployment to a production-like environment, no TLS termination, no backup/restore rehearsal.
- No usability testing with real learners, and therefore no evidence about learning effectiveness
  (see [ARCHITECTURE.md §N](ARCHITECTURE.md#n-known-gaps-and-deferred-items-honest-scope)).
- All longitudinal data used in tests and dashboards is **simulated**; it validates the pipeline, not
  human behaviour.
