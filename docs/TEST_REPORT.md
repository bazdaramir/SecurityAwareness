# Test Report

Date: 2026-09-19. All results below were produced by executing the commands shown, on Windows 11,
Node 24, PostgreSQL 16 (Docker, `127.0.0.1:5433`), Chromium via Playwright.
Nothing in this report is estimated. The first part records Stage 2; [Stage 3 results](#stage-3-results-2026-09-19)
follow at the end.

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

---

# Stage 3 results (2026-09-19)

Same environment. All results below were produced by executing the commands shown; nothing is estimated.
Stage 2 results above are kept unchanged as a historical record.

## Summary

| Suite | Command | Stage 2 | Stage 3 |
|---|---|---|---|
| Static types | `npm run typecheck` | 0 errors | **0 errors** (exit code 0) |
| Domain + content unit | `npm run test:unit` | 84 / 6 files | **114 passed / 114**, 8 files |
| API integration (real Postgres) | `npm run test:api` | 70 / 7 files | **84 passed / 84**, 8 files |
| Browser (Playwright + axe-core) | `npm run test:e2e` | 26 | **34 passed / 34** |
| Production build | `npm run build` | success | **success** |
| Dependency audit | `npm audit --omit=dev` / full | 0 / 1 low | **0 vulnerabilities** prod / **1 low** dev-only (unchanged esbuild advisory) |

Total automated tests: **232** (Stage 2: 180). No existing test was deleted, skipped or weakened. Two
existing test helpers changed, both documented: the browser `navigateTo` helper now matches link names
exactly (the new "Human risk map" link would otherwise make "Human risk" ambiguous), and the API harness
raises the global per-IP rate limit for tests, as it already did for login.

## New tests

| File | Tests | Covers |
|---|---|---|
| `packages/domain/test/behavior-intelligence.test.ts` | 21 | Beta quantiles vs closed forms; interval narrowing; Observed/Inferred/Unknown incl. "one mistake is never strong evidence" and staleness; pressure profile (specific vs general weakness, thin evidence, lookback, high ambiguity); decision path and recovery (recovered, concealed, no-opportunity exclusion, knowing–doing gap, incomplete sessions); recovery coverage; point-biserial; discrimination, concentration, redundancy and recovery flags |
| `packages/domain/test/adaptive-v2.test.ts` | 9 | Recovery-aware R1 (and its absence when reported); intervention history (not repeated, scaffolded down; ignored when too old or after the failure); pressure-specific R2 vs general difficulty and the V1 fallback; interval-ranked R3; determinism with every Stage 3 input |
| `apps/api/test/behavior-intelligence.test.ts` | 13 | Session paths from real sessions; recovery-gap recommendation stored with config v2; opportunity exclusion; learner behavior profile (own data only; unknowns for a newcomer; 403 for other roles); permissions on all new reports; suppression and no identities; recovery rates vs independent SQL; intervention effectiveness on a constructed population with a known effect (+100 pts vs 0 → "appears helpful", every visible group ≥ k); risk map with complementary suppression at department and role level; hotspot/skill-gap minimums; scenario intelligence incl. financial-pressure coverage; byte-identical rebuild of `session_paths` |
| `apps/api/test/security-boundaries.test.ts` | +1 | Command rate limit is per session: one learner exhausting 120/min does not throttle a colleague on the same IP |
| `apps/web/e2e/behavior-intelligence.spec.ts` | 8 | Learner behavior profile with evidence badges and likely range (axe); new learner sees Unknown; Behavior intelligence with caveats (axe); Scenario intelligence (axe); Human risk map with no identities in markup (axe); managers cannot reach org intelligence; mobile and tablet overflow on the three new pages |

## Data-pipeline verification (executed)

| Step | Result |
|---|---|
| **Upgrade path** on the existing Stage 2 database: `npm run db:seed` | Applied `005_behavior_paths.sql`; activated scoring config v2; published v2 of exactly the five re-tagged scenarios (BEC-001/002/003, PHISH-003, SMISH-001) and retired their v1 |
| `npm run rebuild:derived` on the upgraded database | 631 finished sessions reprojected; 601 session paths created for historical sessions |
| **Clean install**: `docker compose down -v`, `up -d db`, `npm run db:seed` | Migrations 001–005 applied; config v2 active; 15 scenarios published |
| `npm run db:seed:demo` | 61 users, 616 simulated sessions, 600 session paths; Adaptive 2.0 fired through the real services: 11 recommendations with `recovery_gap`, 1 with `intervention_not_yet_effective` |
| Determinism | md5 of `session_paths` and of `decision_facts` identical before and after `rebuild:derived` |
| `npm run skills:refresh` | 58 learners |

## Defects found by testing in Stage 3 (all fixed)

| # | Found by | Defect |
|---|---|---|
| 1 | API test (many learners, one IP) | Session commands rate-limited per IP: behind a NAT one office shares 120/min (S-13) |
| 2 | Self-review of a screenshot | Retention subgroup shown below the privacy threshold (S-14) |
| 3 | axe-core | New scrollable tables were not keyboard-focusable (`scrollable-region-focusable`, serious) |
| 4 | Responsive browser test | Mobile profile overflowed by 95 px: visually hidden table captions (`position: absolute`) escaped the scroll container; `.table-wrap` now contains them |
| 5 | API test | Recovery coverage counted the failed-recovery option itself as a new mistake, under-reporting every scenario; now only possible first mistakes count |
| 6 | Screenshot review | The same weakness was shown twice ("authority" and "authority + urgency" over identical decisions); subsumed singles are dropped |

## Still not tested

Everything listed under "What was not tested" above still applies. In addition: the Stage 3 measures
have only been exercised on **simulated** learners whose simulation has no training effect; nothing shows
they predict real behavior. Keyboard focus on the new pages was checked by axe only, not by a manual
keyboard or screen-reader pass.
