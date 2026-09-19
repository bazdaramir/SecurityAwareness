# Security Awareness Platform

A behavior-oriented, scenario-driven **cybersecurity Security Awareness Training** platform. It is built around one loop:

```
SIMULATE → OBSERVE → SCORE → PROFILE → ADAPT → RETRAIN → REASSESS
```

A learner works through a realistic situation (a phishing email, a vishing call, an MFA prompt flood, a vendor bank-detail change, …). Every choice becomes an **append-only event**. Events are scored into **skill evidence**, which updates a **multidimensional skill profile** (no single score). A **transparent rule-based selector** then picks the next scenario and explains why. Program owners, managers and leaders see **privacy-protected aggregate** behavior, skill and trend metrics, and scenario effectiveness.

- Design and decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (deliverables A–L, plus scope gaps)
- Research-to-code mapping: [docs/TRACEABILITY.md](docs/TRACEABILITY.md) (NIST SP 800-50r1 section citations, SANS via reference)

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

## Operations

| Command | Purpose |
|---|---|
| `npm run db:migrate` | Apply pending SQL migrations |
| `npm run rebuild:derived` | Recompute all derived tables (decision facts, evidence, skill state, snapshots) from raw events. Run after changing the scoring configuration. Deterministic. |
| `npm run retention:apply -- --confirm` | Delete events older than the configured retention period (dry run without `--confirm`). No legal retention period is assumed. |
| `npm run build` | Production builds (`apps/api/dist`, `apps/web/dist`) |

Production notes:

- Serve the web build and API behind one HTTPS origin.
- Set `COOKIE_SECURE=true`; the API refuses to start in production without it.
- Use a least-privilege database role.
- Keep secrets in the environment.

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

- The SANS PDF was not available; SANS claims rely on the project reference.
- No peer-reviewed research has been supplied.
- There is no browser-automation E2E suite.
- SSO is not implemented.
- `npm audit` reports one low-severity advisory in `esbuild` (a transitive **dev-only** dependency of `tsup`/`tsx`, affecting esbuild's dev server, which this project does not use).
