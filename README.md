# Security Awareness Platform

A behavior-oriented, scenario-driven **cybersecurity Security Awareness Training** platform. It is built around one loop:

```
SIMULATE → OBSERVE → SCORE → PROFILE → ADAPT → RETRAIN → REASSESS
```

A learner works through a realistic situation (a phishing email, a vishing call, an MFA prompt flood, a vendor bank-detail change, …). Every choice becomes an **append-only event**. Events are scored into **skill evidence**, which updates a **multidimensional skill profile** (no single score). A **transparent rule-based selector** then picks the next scenario and explains why. Program owners, managers and leaders see **privacy-protected aggregate** behavior, skill and trend metrics, and scenario effectiveness.

| Document | What it contains |
|---|---|
| [docs/STAGE3_DESIGN.md](docs/STAGE3_DESIGN.md) | Stage 3: ideas considered, definitions, thresholds and the honest status of each innovation |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Design and decisions (A–N), known gaps, Stage 2 change log (§O) and Stage 3 architecture (§P) |
| [docs/TRACEABILITY.md](docs/TRACEABILITY.md) | Research-to-code mapping: NIST SP 800-50r1 section citations, SANS via the project reference |
| [docs/SCENARIO_COVERAGE.md](docs/SCENARIO_COVERAGE.md) | What the 15 scenarios actually cover, and where coverage is thin |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | Executed test results, and what was **not** tested |
| [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) | Findings S-01…S-16 with status and residual risk |

## Behavior intelligence (Stage 3)

The platform looks at the whole path of a decision, not only whether it was safe:
`Scenario → Behavior → Context → Risk → Intervention → Reassessment → Improvement`.

- **Evidence status.** Every skill and pattern is *Observed*, *Inferred* or *Unknown*, with a likely range.
  One mistake is never treated as strong evidence.
- **Pressure context.** How a person's decisions change under urgency, authority, financial pressure,
  high ambiguity and other pressures, compared with their own other decisions.
- **Recovery.** What happens after a risky choice: noticed, stopped, reported, or kept quiet. Mistakes that
  end a scenario are excluded, not counted as failures.
- **Adaptive 2.0.** The same explainable rules R1–R6, now aware of recovery gaps, refreshers that did not
  help yet, pressure-specific patterns and evidence strength.
- **Intervention effectiveness.** Before → refresher → after → retention, against a comparison group.
  Observational, never presented as cause and effect.
- **Scenario intelligence.** Whether each scenario separates safer from less safe decision-making, where
  failures concentrate, redundancy, and whether it can observe recovery.
- **Human risk map.** Organization → department → role, with minimum group sizes and complementary
  suppression. It never shows, scores or ranks an individual.

All of it is deterministic and computed from events already recorded; no AI is involved. Everything was
tested on **simulated** data only. See [docs/STAGE3_DESIGN.md](docs/STAGE3_DESIGN.md).

## Repository layout

| Path | What it is |
|---|---|
| `packages/domain` | Pure TypeScript, no I/O: scenario schema and validator, **Scenario Engine**, scoring, skill estimator, **Adaptive Selector**. Shared by API and web (Studio preview). |
| `packages/content` | Data: taxonomy (domains, 18 skills, cues, behaviors, audiences), 15 scenarios across all 10 domains, 9 micro-trainings, scoring config v1. |
| `apps/api` | Fastify + PostgreSQL: auth/RBAC, session commands → events, projections, recommendations, reporting, authoring lifecycle, admin. SQL migrations in `apps/api/migrations`. |
| `apps/web` | React + Vite: learner experience, scenario player, skill profile, dashboards (program, team, leadership, executive), Scenario Studio, audit log. |

## Prerequisites

- Node.js 22+ (developed on Node 24)
- Docker (for PostgreSQL 16)

## Getting started

```bash
cp .env.example .env
```

```bash
npm install
```

```bash
docker compose up -d db
```

Apply migrations and import the content library:

```bash
npm run db:seed
```

Optional: create the fictional **Halvorsen Freight** demo organization, with about 60 people and several months of simulated history. The history is generated through the real services and takes about 1–2 minutes. This is refused when `NODE_ENV=production`.

```bash
npm run db:seed:demo
```

Run the API (port 4000) and the web app (port 5173, which proxies `/api`) in two terminals:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open http://localhost:5173. All demo accounts use `DEMO_PASSWORD` from `.env`:

| Account | Role |
|---|---|
| `learner@demo.local` | New learner, no history (baseline recommendations) |
| `alex@demo.local` | Learner with history: authority and urgency difficulty, then improvement |
| `manager@demo.local` | Manager of Finance and Operations (aggregates only) + learner |
| `admin@demo.local` | Program administrator |
| `ciso@demo.local` | Security leadership |
| `exec@demo.local` | Executive summary |
| `author@demo.local` / `reviewer@demo.local` | Scenario Studio authoring / review |
| `auditor@demo.local` | Audit log |

To reset everything: `docker compose down -v`, then repeat from `docker compose up -d db`.

## Tests

```bash
npm run test:unit
```

Domain and content tests (no database). These include the behavioral-chain tests:

- **User A** fails urgency scenarios three times. `urgency_resistance` becomes *emerging*, and the selector picks an urgency-focused reassessment with an explanation.
- **User B** keeps succeeding. Skills reach proficient/strong, and the selector raises difficulty instead of repeating beginner content.

```bash
npm run test:api
```

API integration and end-to-end tests against the real PostgreSQL test database (`awareness_test`, created automatically by the Docker init script). They cover:

- auth, CSRF, rate limiting and RBAC
- the full learning loop over HTTP
- append-only and immutability triggers
- the authoring lifecycle and separation of duties
- privacy suppression and audited individual access
- deterministic rebuild of derived data
- every dashboard endpoint on simulated history

```bash
npm run typecheck
```

Browser tests (real Chromium, plus axe-core accessibility scans). They need Chromium once
(`npx playwright install chromium`) and start the API and web server themselves:

```bash
npm run test:e2e
```

Exact, executed results for every suite are in [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Operations

| Command | Purpose |
|---|---|
| `npm run db:migrate` | Apply pending SQL migrations |
| `npm run skills:refresh` | Recompute every learner's cached skill state as of now (recency weighting decays over time). Audited. |
| `npm run rebuild:derived` | Recompute all derived tables (decision facts, evidence, skill state, snapshots) from raw events. Run after changing the scoring configuration. Deterministic. |
| `npm run retention:apply -- --confirm` | Delete events older than the configured retention period (dry run without `--confirm`). No legal retention period is assumed. |
| `npm run build` | Production builds (`apps/api/dist`, `apps/web/dist`) |

### Production requirements

1. **HTTPS**, and `COOKIE_SECURE=true` — the API refuses to start in production without it.
2. **Serving.** Either set `SERVE_WEB=true` so the API serves the built SPA from the same origin with
   its own CSP, or make the static host send equivalent headers (`Content-Security-Policy` with
   `default-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
   `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`).
3. **Proxies.** Set `TRUST_PROXY=true` *only* behind a reverse proxy you control that sets
   `X-Forwarded-For`. Otherwise clients can spoof their IP and evade per-IP rate limits.
4. **Rate limits.** Keep `RATE_LIMIT_PER_MINUTE=300` and `LOGIN_RATE_LIMIT_PER_MINUTE=10`. The local
   `.env` raises them so the browser suite is not throttled; production must not. Both are **per IP**:
   if many users reach the API from one address (a corporate NAT without `TRUST_PROXY`), raise the global
   limit to fit. Scenario commands are limited per signed-in session, so they are not affected.
5. **Database.** Use a least-privilege role: DML on application tables, DDL only during migrations.
6. **Retention.** Choose and configure `event_retention_days`. The platform assumes no legal period.
7. **Secrets** live in the environment. `.env` is git-ignored; only `.env.example` is committed.

There is no SSO and no MFA for platform accounts (S-11); a compromised administrator password grants
access to audited individual data. See [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).

## Adding a scenario

- **Through the Studio:** create → edit (structured editor or JSON, with live validation and a preview on the real engine) → submit → review (not by the author) → publish.
- **As shipped content:** add a JSON file under `packages/content/scenarios/`, register it in `packages/content/src/index.ts`, and run `npm run test:unit`. Content tests enforce validity, coverage and fictional brands. `npm run db:seed` imports changes as a **new published version**; old versions are retired, never mutated.

## Safety boundaries

Scenarios are in-platform simulations:

- links never navigate
- no input fields exist, so credentials cannot be captured
- nothing is emailed or texted
- all organizations and brands are fictional (NIST SP 800-50r1 §2.7.2)

## Known gaps

See [docs/ARCHITECTURE.md §N](docs/ARCHITECTURE.md#n-known-gaps-and-deferred-items-honest-scope). In short:

- The SANS PDF was not available; SANS claims rely on the project reference and are unverified.
- No peer-reviewed research has been supplied, so no **[RESEARCH]** claim is made anywhere.
- All longitudinal data in the demo and the tests is **simulated**. It validates the pipeline, not human
  behavior: nothing here is evidence that the training reduces real risk. The demo simulation has no
  training effect, so refresher-effectiveness readings on demo data are noise by construction.
- Stage 3 measures (recovery, pressure context, scenario discrimination) are product constructs with no
  validation against real behavior.
- Browser testing covers Chromium only. Firefox, WebKit, real mobile devices and screen readers were not
  tested, and automated axe-core scans do not certify accessibility.
- No load, performance or independent penetration testing was performed.
- SSO/MFA, real email or SMS delivery, automated technical-indicator integrations and multi-tenancy are
  not implemented.
- `npm audit` reports 0 vulnerabilities in the production tree and one low-severity advisory in `esbuild`
  (a transitive **dev-only** dependency of `tsup`/`tsx`, affecting esbuild's dev server, which this
  project does not use).
