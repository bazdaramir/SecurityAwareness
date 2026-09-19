# Security Awareness Platform — Architecture (V1)

Status: V1 implemented and hardened. Baseline written 2026-09-16; Stage 2 (production hardening and
validation) and Stage 3 (human cyber-risk intelligence) applied 2026-09-19. Stage 2 changes are
summarised in [§O](#o-stage-2-changes), Stage 3 in [§P](#p-stage-3-human-cyber-risk-intelligence) and in
full in [STAGE3_DESIGN.md](STAGE3_DESIGN.md).

Evidence labels used throughout (from the project reference, §0):

| Label | Meaning |
|---|---|
| **[STANDARD]** | Directly supported by a cited standard. Citations give section numbers in NIST SP 800-50r1 (Sept 2024). |
| **[RESEARCH]** | Supported by empirical research. *No peer-reviewed research has been supplied yet, so this label is not used in V1.* |
| **[PRODUCT DECISION]** | A deliberate choice for this product. Not required by any source. |
| **[INFERENCE]** | A design conclusion reasoned from the sources. |
| **[ENGINEERING]** | Technical implementation detail. |

Source note: the project reference names two primary PDFs. **NIST SP 800-50 Rev. 1** was retrieved from nvlpubs.nist.gov and its text was checked for the citations below. **The SANS Security Awareness Maturity Model PDF was not available in the workspace**, so SANS claims are cited *via the project reference (§4)* and are marked "unverified against original". Full mapping: [TRACEABILITY.md](TRACEABILITY.md).

---

## 0. Repository inspection (pre-implementation)

| Item | Finding |
|---|---|
| Existing code | None. The workspace contained only `MASTER_SECURITY_AWARENESS_RESEARCH_REFERENCE (1).txt`. |
| Existing architecture / dependencies / UI / schema | None — nothing to reuse or migrate. |
| Toolchain available | Node 24, npm 11, Docker 29 (daemon running), Python 3.14, Git. |
| Constraints | Windows host; PostgreSQL provided through Docker Compose. |

Consequence: a greenfield build following the reference's recommended stack, with the deviations justified in §A.

---

## A. System architecture

### A.1 Stack

| Layer | Choice | Rationale |
|---|---|---|
| Language | TypeScript end-to-end | **[ENGINEERING]** One typed domain package is shared by the API (authoritative execution) and the web app (authoring preview, rendering). This avoids duplicated business logic, which the brief explicitly forbids. |
| Frontend | React 19 + TypeScript + Vite, React Router, TanStack Query | Recommended stack; well-established libraries. |
| Backend | **Fastify** + Zod (TypeScript) | **[ENGINEERING]** The brief recommends FastAPI or NestJS. FastAPI would split the domain logic across two languages. NestJS was the alternative; Fastify was chosen because all business logic lives in a framework-free domain package, so the HTTP layer is deliberately thin, and Fastify keeps a single ESM toolchain and test runner (Vitest) across the monorepo. |
| Database | PostgreSQL 16 | Recommended. JSONB for immutable scenario definitions; relational tables for events and projections. |
| DB access | `pg` with parameterized SQL + plain SQL migrations | **[ENGINEERING]** The schema is itself a deliverable. Hand-written SQL keeps constraints (immutability triggers, append-only triggers) explicit, with no ORM magic. |
| Password hashing | Argon2id (`@node-rs/argon2`) | **[ENGINEERING]** Established library, current OWASP-recommended algorithm family. |
| Infra | Docker Compose (postgres; api & web optional) | Recommended. |
| Tests | Vitest (unit, behavioral-chain, API integration against real Postgres) | See §K. |

### A.2 Component view

```
                           ┌──────────────────────────── apps/web (React) ────────────────────────────┐
                           │ Learner: Home · Scenario Player · Debrief · Skill Profile · History     │
                           │ Manager: Team (aggregate)  Admin: Program · Scenarios · Campaigns · Users│
                           │ Leadership · Executive · Studio (authoring + live preview) · Audit       │
                           └───────────────┬─────────────────────────────────────┬────────────────────┘
                                           │ JSON over HTTPS, cookie session + CSRF header
┌──────────────────────────────── apps/api (Fastify) ───────────────────────────────────────────────┐
│ Auth/RBAC plugin · Rate limit · Security headers · Zod validation · Audit logger · Error mapper    │
│ Routes → Services:                                                                                 │
│   SessionService ─── uses ──► Scenario Engine (domain)  ─► appends SessionEvents                  │
│   ProjectionService ─ uses ─► Scoring Engine + Skill Model (domain) ─► derived tables             │
│   RecommendationService ─ uses ─► Adaptive Selector (domain)                                      │
│   AuthoringService ─ uses ─► Scenario Validator (domain)                                          │
│   ReportingService (SQL aggregates, privacy thresholds)                                           │
│ Repositories (parameterized SQL)                                                                   │
└───────────────────────────────────────────────┬───────────────────────────────────────────────────┘
                                                │
┌───────────────────────────── PostgreSQL ──────┴───────────────────────────────────────────────────┐
│ SOURCE OF TRUTH: users/roles · scenario_versions (immutable once submitted) · session_events      │
│                  (append-only) · learner_activity_events · audit_log (append-only)                │
│ DERIVED (rebuildable): scenario_sessions status · decision_facts · skill_evidence ·               │
│                  user_skill_states · skill_state_snapshots · session_results                      │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘

packages/domain   — pure TS, no I/O: types, Zod schemas, engine, scoring, skill model,
                    adaptive selector, validator, explanation builders. 100% unit-testable.
packages/content  — taxonomy (skills, cues, behaviors, domains), scenario JSON, micro-trainings,
                    default scoring/adaptive configuration.
```

### A.3 The loop, mapped to components

| Loop step | Component | Stored as |
|---|---|---|
| SIMULATE | Scenario Engine executes a published `ScenarioVersion` | `scenario_sessions` |
| OBSERVE | Every command becomes events | `session_events` (append-only) |
| SCORE | Scoring Engine classifies decisions → skill evidence | `decision_facts`, `skill_evidence`, `session_results` |
| PROFILE | Skill Model folds evidence → per-skill state | `user_skill_states`, `skill_state_snapshots` |
| ADAPT | Adaptive Selector (rule-based) → recommendation + explanation | `recommendations` |
| RETRAIN | Targeted micro-training after unsafe decisions | `training_modules`, `learner_activity_events` |
| REASSESS | Selector rule R1 schedules related reassessment; R5 retention checks | `recommendations` |
| TREND | Reporting over snapshots/facts | SQL views / endpoints |

### A.4 Key architectural rules

1. **Server-authoritative execution.** The client sends *commands* (`inspect`, `select_option`, `continue`, `abandon`). The API replays the session from its events, validates the command in the domain engine, and appends new events. **[ENGINEERING]**
2. **No answer leakage.** Option classifications, skill effects and feedback never reach the browser before the learner selects. The engine produces a *public view* stripped of scoring data. **[ENGINEERING]**
3. **Events are evidence; state is interpretation.** Derived tables can be dropped and rebuilt (`npm run rebuild:derived`) from `session_events` + immutable scenario versions + the active scoring config. **[STANDARD-aligned INFERENCE]** — supports longitudinal measurement (NIST §2.4.1.1) and the reference's §26.
4. **Determinism.** Given the same events, scenario version and config, projections are byte-identical. There is no randomness and no LLM in the loop. **[PRODUCT DECISION]** (reference §30)
5. **Single-tenant V1.** One organization per deployment; `org_settings` is a singleton. **[PRODUCT DECISION]** — multi-tenancy is deferred to avoid half-enforced tenant isolation.

---

## B. Domain model

```
Department 1─* User *─* Role
User 1─* ScenarioSession *─1 ScenarioVersion *─1 Scenario *─1 Domain
ScenarioVersion ── definition: Nodes ─* Options ─* SkillEffects / Behaviors / Feedback
ScenarioSession 1─* SessionEvent            (source of truth)
SessionEvent(option_selected) ─► DecisionFact ─* SkillEvidence   (derived)
SkillEvidence * ─► UserSkillState (per user × skill)              (derived)
UserSkillState ─► SkillStateSnapshot (after each completed session) (derived)
UserSkillState + DecisionFacts ─► AdaptiveSelector ─► Recommendation ─► ScenarioSession
Recommendation ─0..1 TrainingModule (micro-training)
Campaign *─* Scenario ; Campaign 1─* CampaignParticipant ─► ScenarioSession
ScoringConfig (versioned) — referenced by derived rows
MaturityAssessment (program-level self-assessment; SANS stages)
OutcomeIndicator (manually entered program-level indicators, e.g. monthly reported incidents)
AuditLogEntry
```

Taxonomy entities (seeded from `packages/content`, all **[PRODUCT DECISION]** unless noted):

| Entity | Purpose |
|---|---|
| `Domain` | The 10 awareness domains from the reference §6. |
| `SkillDimension` | 18 skills (§F). |
| `Cue` | Persuasion / manipulation cues (urgency, authority, …). Used as *analytical metadata, not diagnosis* (reference §15). |
| `Behavior` | Observable action tags on options (`link_clicked`, `reported`, `verified_independent_channel`, …). Behavioral metrics are computed from these, with denominators taken from scenarios where the behavior was possible. |
| `AudienceSegment` | `all_users`, `privileged_access`, `significant_responsibility` **[STANDARD]** NIST §2.5.1–2.5.3, plus functional tags such as `finance`. |

---

## C. Database schema

Full DDL: `apps/api/migrations/*.sql`. Summary:

### C.1 Source-of-truth tables

```sql
org_settings        (id=1, org_name, min_aggregate_group_size int default 5,
                     abandon_after_hours int default 24, event_retention_days int null)
departments         (id uuid pk, name text unique)
users               (id uuid pk, email text unique (lower), display_name, password_hash,
                     department_id fk, job_role text, audience_segments text[],
                     status 'active'|'disabled', failed_login_count, locked_until,
                     created_at, updated_at, last_login_at)
user_roles          (user_id fk, role text check in (learner, manager, author, reviewer,
                     program_admin, security_leader, executive, auditor), pk(user_id, role))
manager_departments (user_id fk, department_id fk, pk)       -- which teams a manager may view
auth_sessions       (id uuid, token_hash bytea unique, user_id, csrf_token, created_at,
                     last_seen_at, expires_at, revoked_at, ip, user_agent)

scenarios           (id uuid pk, key text unique, domain_id text, created_by, created_at)
scenario_versions   (id uuid pk, scenario_id fk, version int, status
                     'draft'|'in_review'|'approved'|'published'|'retired',
                     definition jsonb, definition_hash text, title, domain_id,
                     target_skills text[], cues text[], audience text[],
                     measurable_behaviors text[], difficulty jsonb, challenge_level smallint,
                     created_by, created_at, submitted_at, reviewed_by, reviewed_at,
                     review_notes, published_at, published_by, retired_at,
                     unique(scenario_id, version))
  -- partial unique index: one 'published' version per scenario
  -- trigger: definition is immutable unless status = 'draft'
  -- trigger: allowed status transitions only (draft→in_review→approved→published→retired,
  --          in_review→draft on rejection)
scenario_status_log (id, scenario_version_id, from_status, to_status, actor_id, note, at)

training_modules    (id text pk, title, skills text[], cues text[], definition jsonb)
scoring_configs     (version int pk, config jsonb, active bool, created_at)  -- one active

campaigns           (id uuid, name, description, status 'draft'|'active'|'closed',
                     starts_at, ends_at, created_by, created_at)
campaign_scenarios  (campaign_id, scenario_id, pk)
campaign_participants (campaign_id, user_id, assigned_at, pk)

scenario_sessions   (id uuid pk, user_id, scenario_version_id, origin
                     'recommended'|'campaign'|'library'|'preview', recommendation_id null,
                     campaign_id null, department_id (snapshot), job_role (snapshot),
                     started_at, -- projection columns below are rebuildable:
                     status, current_node_id, last_seq, completed_at)
session_events      (id bigserial pk, session_id fk, seq int, user_id, scenario_version_id,
                     node_id, option_id, target_id, event_type, occurred_at timestamptz,
                     metadata jsonb, unique(session_id, seq))
  -- trigger: UPDATE/DELETE rejected (append-only) unless retention purge flag set
learner_activity_events (id bigserial, user_id, event_type, ref_type, ref_id, occurred_at,
                     metadata)                               -- append-only (training, recommendation views)
recommendations     (id uuid, user_id, scenario_version_id, training_module_id null,
                     primary_rule text, reason_codes text[], explanation text,
                     rule_trace jsonb, focus_skills text[], focus_cues text[],
                     target_challenge smallint, scoring_config_version int,
                     status 'offered'|'started'|'superseded', created_at)
maturity_assessments (id uuid, assessed_by, assessed_at, sans_stage smallint 1..5, notes, evidence jsonb)
outcome_indicators  (id uuid, period_month date, indicator text, value numeric, source text,
                     notes, entered_by, entered_at)
audit_log           (id bigserial, actor_user_id, action, target_type, target_id, ip,
                     occurred_at, details jsonb)             -- append-only trigger
```

### C.2 Derived (rebuildable) tables

```sql
decision_facts       (session_event_id pk, session_id, user_id, scenario_id, scenario_version_id,
                      domain_id, node_id, option_id, classification, behaviors text[],
                      cues text[], score_delta, decision_ms, inspected_before bool,
                      department_id, job_role, occurred_at)
skill_evidence       (id bigserial, user_id, skill_id, session_id, session_event_id, delta,
                      cues text[], scenario_version_id, occurred_at)
session_results      (session_id pk, safe_count, partially_safe_count, unsafe_count,
                      neutral_count, score_total, outcome, completed_at)
user_skill_states    (user_id, skill_id, level, estimate numeric, confidence, evidence_count,
                      weighted_evidence, recent_success_rate, recent_failure_rate,
                      last_assessed_at, trend, stale bool, scoring_config_version,
                      computed_at, pk(user_id, skill_id))
skill_state_snapshots (id bigserial, user_id, skill_id, session_id, level, estimate,
                      evidence_count, captured_at)
```

**[ENGINEERING]** Derived rows record `scoring_config_version`. A rebuild truncates derived tables and replays all sessions in `occurred_at` order.

---

## D. Scenario schema

A scenario version's `definition` is a JSON document validated by Zod (`packages/domain/src/scenario/schema.ts`). **[PRODUCT DECISION / ENGINEERING]** — reference §40 notes that neither NIST nor SANS defines a scenario schema.

```ts
ScenarioDefinition {
  schemaVersion: 1
  key: "BEC-001"                        // stable across versions
  title, summary
  domain: DomainId
  audience: AudienceSegment[]           // eligibility for selection
  estimatedMinutes: number
  learningObjectives: [{ id, goal, objective, expectedOutcome }]   // NIST §2.4.1 goal/objective/outcome
  targetSkills: SkillId[]
  cues: CueId[]
  riskTags: string[]
  difficulty: DifficultyProfile          // §H.3
  context: { role?: string, setting: string }   // "You are an accounts-payable specialist…"
  entryNodeId: string
  nodes: Node[]
  remediation: { trainingModuleIds: string[] }
}

Node = DecisionNode | EndNode

DecisionNode {
  id, kind: "decision"
  artifact: Artifact                     // what the learner sees
  prompt: string                         // "What do you do?"
  cues: CueId[]                          // cues present at this node
  inspectables: Inspectable[]
  options: Option[]                      // ≥1; ≥2 unless single neutral "Continue"
}

Artifact =
  | { type: "email",  from:{name,address}, replyTo?, to, cc?, subject, receivedAt,
      body: Paragraph[], links: Link[], attachments: Attachment[], banner? }
  | { type: "sms",    sender, messages: [{ text, at }], links: Link[] }
  | { type: "call",   caller: {name, number, claimedRole}, transcript: [{speaker, text}] }
  | { type: "chat",   platform, channel?, messages: [{author, text, at}] }
  | { type: "mfa_prompt", app, requestCount, location, device, at }
  | { type: "web_page", url, title, description, fields?: string[] }  // visual only — never accepts input
  | { type: "narrative", title, text: Paragraph[] }
  | { type: "file_share", resource, owner, sharedWith, sensitivity }

Link       { id, text, displayedUrl, actualUrl }     // rendered inert; never navigates
Attachment { id, filename, sizeKb, fileType }
Inspectable{ id, kind: "sender"|"link"|"attachment"|"header"|"caller"|"url"|"request",
             targetRef?: string, label, reveals: string, cues: CueId[] }

Option {
  id, label
  availableWhen?: Condition
  classification: "safe" | "partially_safe" | "unsafe" | "neutral"
  behaviors: BehaviorId[]                // e.g. ["link_clicked"], ["reported"]
  scoreDelta: number                     // integer, clamped to config
  skillEffects: [{ skill: SkillId, delta: -3..+3 }]
  setFlags?: string[]
  next: NodeRef | { branches: [{ when: Condition, goto: NodeRef }], otherwise: NodeRef }
  feedback?: { whatHappened, why, signals: string[], nextTime, reinforcedSkills: SkillId[] }
}

Condition = { inspected: id } | { flag: name } | { selected: optionId }
          | { all: Condition[] } | { any: Condition[] } | { not: Condition }

EndNode { id, kind: "end", outcome: "secure"|"contained"|"compromised"|"neutral", title, summary }
```

**Safety constraints enforced by schema and UI** **[PRODUCT DECISION]** (reference §29, NIST §2.7.2):
- No artifact type accepts free-text input. "Enter your password" is a *choice*, never a field.
- Links are inert text. `actualUrl` is shown only through an inspect action.
- Content must use fictional organizations and brands. NIST §2.7.2 advises against using legitimate brands in phishing bait; this is checked by review, not code.

**Semantic validation** (`validateScenario`) — errors block submission for review:
entry exists · unique node/option/inspectable ids · all refs resolve · all nodes reachable · graph acyclic (V1) · every path ends at an `end` node · non-neutral options have feedback · skills/cues/behaviors exist in taxonomy · every `skillEffects.skill` ∈ `targetSkills` · deltas within ±`maxAbsDelta` · conditions reference existing ids · ≥1 learning objective.
Warnings (don't block): a decision node with no safe option · a target skill never affected · a cue declared but never present on a node · a very long body.

**Versioning** **[STANDARD-aligned INFERENCE]** (NIST §5.3 ongoing updates; reference §23): editing a published scenario creates `version = max+1` as a draft. Old versions remain immutable (DB trigger), and sessions reference `scenario_version_id`.

---

## E. Event schema

```ts
SessionEvent {
  sessionId, seq,                        // seq strictly increasing per session (optimistic concurrency)
  userId, scenarioVersionId,
  type: EventType,
  nodeId?: string, optionId?: string, targetId?: string,
  occurredAt: ISO-8601 (server clock),
  metadata: object                       // type-specific, schema-validated
}
```

| Event type | Emitted when | Metadata |
|---|---|---|
| `scenario_started` | session created | `{ origin, recommendationId?, campaignId? }` |
| `node_viewed` | a node becomes current | `{}` |
| `sender_inspected` / `link_inspected` / `attachment_inspected` / `header_inspected` / `caller_inspected` / `request_inspected` | inspect command | `{ inspectableId }` |
| `option_selected` | decision made | `{ decisionMs }` (server-measured since `node_viewed`) |
| `verification_attempted` | the selected option has a `verified_*` behavior | `{ behavior }` |
| `report_attempted` | the selected option has the `reported` behavior | `{}` |
| `feedback_viewed` | learner continues past feedback | `{ optionId }` |
| `scenario_completed` | an end node is reached | `{ endNodeId, outcome }` |
| `scenario_abandoned` | explicit abandon, or inactivity > `abandon_after_hours` detected lazily | `{ reason }` |

Non-session learner activity (`learner_activity_events`): `recommendation_viewed`, `recommendation_explanation_viewed`, `training_viewed`, `training_completed`.

**[ENGINEERING]** Commands carry `expectedSeq`. A mismatch returns `409`, which prevents double submissions and replay races.

---

## F. Skill model

**[PRODUCT DECISION / INFERENCE]** The dimensions operationalize the behaviors that NIST and SANS discuss (recognize, report, verify). Neither source defines these fields (reference §7, §40).

| Category | Skills |
|---|---|
| Recognition | `phishing_recognition`, `suspicious_request_recognition`, `suspicious_activity_recognition` |
| Verification | `sender_verification`, `link_verification`, `attachment_awareness`, `independent_verification` |
| Manipulation resistance | `authority_resistance`, `urgency_resistance`, `social_engineering_resistance` |
| Credentials & access | `credential_hygiene`, `password_security`, `mfa_awareness`, `mfa_fatigue_resistance` |
| Data & response | `data_protection`, `incident_reporting`, `safe_decision_making`, `policy_awareness` |

The reference lists both `attachment_awareness` and `attachment_safety`. They are **merged into `attachment_awareness`**, because no scenario could produce evidence that separates them. **[PRODUCT DECISION]**

### F.1 Skill state

```ts
UserSkillState {
  skillId
  level: "insufficient_evidence" | "emerging" | "developing" | "proficient" | "strong"
  estimate: number | null        // posterior mean safe-decision propensity, 0..1 (displayed as band, not number)
  confidence: "low" | "medium" | "high"
  evidenceCount: number          // observations
  recentSuccessRate, recentFailureRate   // last N observations
  lastAssessedAt
  trend: "improving" | "stable" | "declining" | "insufficient_evidence"
  stale: boolean                 // no evidence for staleAfterDays
  explanation: SkillExplanation  // counts, date span, cues most associated with unsafe decisions
}
```

UX rule **[PRODUCT DECISION]**: the learner sees bands, trend, last assessed, and a plain-language explanation. The numeric estimate stays internal; it is shown only to program admins as a diagnostic. This avoids false precision (reference §11).

---

## G. Scoring model

### G.1 Decision scoring

Each `option_selected` yields a `DecisionFact`:
- `classification` (authored) → counts for safe / unsafe decision rates.
- `behaviors` (authored) → click, report and verification metrics.
- `scoreDelta` (authored) → session score total. **This is informational only; it is never shown as a percentage grade.**
- `skillEffects` (authored) → one `SkillEvidence` row per affected skill.

Inspections are recorded as behavioral evidence (the "inspected before deciding" metric) but **do not change skill state**. **[PRODUCT DECISION]** Rewarding inspection itself would reward clicking everything.

Session outcome: `secure_handling` (no unsafe and ≥1 safe), `unsafe_action` (≥1 unsafe), `partially_safe` (otherwise).

### G.2 Skill estimation (deterministic, configurable)

Beta-Bernoulli with recency weighting. **[PRODUCT DECISION]** It was chosen because it is transparent ("mostly safe decisions recently, with more weight on recent ones"), handles small samples without overconfidence, and needs no training data.

```
for each evidence e of skill s (as of time T):
    w_time   = 0.5 ^ (ageDays(e, T) / recencyHalfLifeDays)
    strength = |e.delta|                      // 1..3
    if e.delta > 0: α += w_time * strength
    else:           β += w_time * strength
α += priorSuccess ; β += priorFailure
estimate   = α / (α + β)
level      = evidenceCount < minEvidenceForLevel ? insufficient_evidence : band(estimate)
confidence = weighted evidence (α+β-priors) ≥ high → high, ≥ medium → medium, else low
trend      = estimate(all) − estimate(excluding last trendWindow observations)
             ≥ +threshold → improving, ≤ −threshold → declining, else stable
             (insufficient_evidence if prior subset < minEvidenceForLevel)
stale      = T − lastAssessedAt > staleAfterDays
```

Default config (`packages/content/config/scoring.v1.json`) — every value is a **[PRODUCT DECISION]**:

| Key | Default | Note |
|---|---|---|
| `priorSuccess`, `priorFailure` | 1, 1 | Uniform prior |
| `recencyHalfLifeDays` | 120 | |
| `minEvidenceForLevel` | 3 | |
| bands | emerging < 0.45 ≤ developing < 0.65 ≤ proficient < 0.82 ≤ strong | |
| `confidence` | medium ≥ 4, high ≥ 9 weighted units | |
| `recentWindow` | 5 | |
| `trendWindow`, `trendThreshold` | 3, 0.10 | |
| `staleAfterDays` | 90 | Informed by NIST §2.4.1.1's example of retesting "three months after" to assess retention **[STANDARD-informed]** |
| `maxAbsDelta` | 3 | |

---

## H. Adaptive selection

**[PRODUCT DECISION]** The rules are transparent and ordered, with no AI (reference §13, §30). The exact algorithm is a product design; the underlying intent (targeted learning where gaps are measured) is supported by NIST §2.7.2 ("determining the current click rates … to understand if there is a need for more targeted training") and §3.1.2.5 (learning gaps).

### H.1 Inputs

User skill states · the user's decision facts (last 180 days) · completed-session history · published scenario versions eligible for the user's audience segments · active config.

### H.2 Focus rules (first match defines the focus; all rules are recorded in `ruleTrace`)

| Rule | Condition | Focus | Example explanation |
|---|---|---|---|
| **R1 Remediation reassessment** | Last completed session (≤ 14 d) had an unsafe decision, and no later session exercised those skills | Skills with negative evidence in that session and the cues present at the unsafe decision. Offer a linked micro-training first. Prefer a *different* scenario. | "In *Urgent Finance Request* you acted on a request before verifying it. After a 2-minute refresher, this scenario checks the same skills in a new situation." |
| **R2 Cue-combination pattern** | A cue pair appears in ≥ 2 unsafe decisions and the unsafe rate among decisions with that pair is ≥ 50% | That cue pair | "Your recent unsafe decisions happened mostly when a request combined authority and urgency." |
| **R3 Weak skill** | Lowest-estimate skill in `emerging`/`developing` with sufficient evidence | That skill | "Your recent scenarios indicate difficulty with urgency resistance." |
| **R4 Baseline coverage** | A core skill still has `insufficient_evidence` | That skill (core order) | "We don't have enough evidence about incident reporting yet." |
| **R5 Retention check** | A `proficient`/`strong` skill is stale | That skill | "It's been over 90 days since you last practiced MFA prompts." |
| **R6 Stretch** | None of the above | Least-strong skill at +1 challenge | "You've handled recent scenarios safely, so this one has subtler warning signs." |

### H.2a Rule semantics

Every recommendation answers the same five questions from persisted data, not from a model.

| Rule | Why it is selected | Evidence used | Priority | After a success | After a failure | Reassessment timing |
|---|---|---|---|---|---|---|
| **R1 Remediation** | A specific unsafe decision is unresolved | The last completed session ≤ 14 d with an unsafe decision, and whether any later session exercised those skills | 1 (highest) | R1 stops firing for that session; the next request falls through to R2–R6 | R1 fires again for the newer session, with a different scenario preferred | Immediately on the next request; micro-training is offered first |
| **R2 Cue combination** | The same pair of manipulation cues repeatedly defeats the learner | Decision facts, last 180 d: a cue pair in ≥ 2 unsafe decisions with ≥ 50% unsafe rate | 2 | Rate falls below 50% → rule stops firing | Pair stays above threshold → focus is kept, challenge is not raised | Next request |
| **R3 Weak skill** | A skill is measurably below target with enough evidence | `user_skill_states`: lowest estimate in `emerging`/`developing`, ≥ 3 observations | 3 | Estimate rises; at `proficient` the skill leaves R3 | Estimate falls; focus is kept and target challenge stays at the band value | Next request |
| **R4 Baseline coverage** | No measurement exists yet, so nothing can be adapted | Core skills with `insufficient_evidence` | 4 | Skill gains evidence and leaves R4 | Skill now has evidence and typically moves to R3 | Next request |
| **R5 Retention** | A demonstrated skill may have decayed | `lastEvidenceAt` older than `stalenessDays` (90) | 5 | Freshness resets for `stalenessDays` | Skill drops a band and moves to R3 | After 90 days without evidence |
| **R6 Stretch** | Nothing is weak, so difficulty should rise | Skill estimates and the last 3 sessions touching the focus | 6 (fallback) | Target challenge +1 (max 5) | Unsafe decision moves the learner to R1 on the next request | Next request |

`targetChallenge` is raised by +1 only when the last 3 completed sessions touching the focus contained
no unsafe decision, and is never raised by R1 or R2. The full evaluation — including rules that did
*not* match and each pool relaxation — is stored in `ruleTrace`, so a recommendation can be replayed
and explained months later. **[PRODUCT DECISION]** The thresholds (14 d, 180 d, 2 occurrences, 50%,
3 observations, 90 d, 21 d cooldown) are product choices, not standard requirements.

**Stage 3.** The rule order and ids are unchanged. R1 additionally reacts to a recovery gap (no report
after a mistake) and to intervention history; R2 requires a pair to be harder than the learner's own
baseline; R3 ranks weak skills by the upper bound of their credible interval. See
[STAGE3_DESIGN.md §7](STAGE3_DESIGN.md#7-adaptive-training-20).

### H.3 Difficulty profile (multidimensional)

Authored per scenario, each dimension 1–5:
`cueSubtlety` (how hidden the warning signs are) · `contextRealism` (similarity to normal workplace communication) · `ambiguity` (competing legitimate signals) · `urgencyPressure` · `authorityPressure` · `socialPressure` · `technicalComplexity`.
Derived: `decisionPoints` (longest path) and `challengeLevel`:

```
psychologicalPressure = max(urgency, authority, social)
challengeLevel = clamp(round(mean(cueSubtlety, contextRealism, ambiguity,
                                  psychologicalPressure, technicalComplexity)), 1, 5)
```

**[PRODUCT DECISION]** The NIST Phish Scale (NIST TN 2276, cited in NIST SP 800-50r1 §2.7.2 footnote 11) is a standards-body method for rating phishing difficulty. It was *not supplied* and is not implemented. Aligning `cueSubtlety`/`contextRealism` with it is a documented research follow-up.

### H.4 Target challenge

`emerging → 1`, `developing → 2`, `insufficient_evidence → 2`, `proficient → 3`, `strong → 4`. It is raised by +1 (max 5) when the user's last 3 completed sessions touching the focus contained no unsafe decisions. This satisfies the "consistent success increases difficulty" requirement.

### H.5 Candidate scoring (deterministic)

```
+3  per focus skill in scenario.targetSkills
+2  per focus cue in scenario.cues   (+2 bonus if all focus cues present)
−2  × |scenario.challengeLevel − targetChallenge|
+1  never completed by this user
−3  same scenario key as the R1 trigger session
exclude: completed within repeatCooldownDays (21) — unless no other candidate remains
exclude: audience mismatch
prefer: |challengeLevel − targetChallenge| ≤ maxChallengeDistance (2) — relaxed only if nothing fits
tie-break: fewer completions → lower challenge distance → key ascending
```

The candidate pool is relaxed in fixed tiers, and each relaxation is recorded in `ruleTrace`: (1) focused, not recently completed, within the challenge band → (2) focused, not recently completed → (3) not recently completed → (4) any eligible. There is therefore always a deterministic answer. **[PRODUCT DECISION]** The band stops an *emerging* learner from being sent a level-5 scenario just because it matches many focus cues.

Output: `Recommendation { scenarioVersionId, primaryRule, reasonCodes, explanation, ruleTrace, focusSkills, focusCues, targetChallenge, trainingModuleId? }`. It is persisted, so "Why did I receive this scenario?" is always answerable after the fact.

---

## I. API structure

All routes are under `/api`. JSON only. Zod-validated. Cookie session + `X-CSRF-Token` on mutating requests.

| Area | Routes | Roles |
|---|---|---|
| Auth | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | public / any |
| Taxonomy | `GET /meta/taxonomy` | any authenticated role with a product permission |
| Learner | `GET /learner/home` · `POST /learner/recommendations/next` · `GET /learner/recommendations/:id` (with rule trace) · `GET /learner/profile` · `GET /learner/history` · `GET /learner/library` | learner |
| Sessions | `POST /sessions` · `GET /sessions/:id` · `POST /sessions/:id/commands` · `GET /sessions/:id/debrief` | owner |
| Training | `GET /training/:moduleId` · `POST /training/:moduleId/complete` | learner |
| Manager | `GET /reports/team` | manager (own departments, aggregate only) |
| Program | `GET /reports/program` (filters: from, to, departmentId, jobRole, domain, scenarioKey, campaignId) · `GET /reports/scenarios` · `GET /reports/scenarios/:versionId` | program_admin |
| Leadership | `GET /reports/leadership` · `GET/POST /program/maturity` · `GET/POST /program/indicators` | security_leader, program_admin (read); program:manage (write) |
| Executive | `GET /reports/executive` | executive, security_leader |
| Settings | `GET/PATCH /program/settings` | program:manage |
| Authoring | `GET/POST /authoring/scenarios` · `GET /authoring/scenarios/:id` · `POST /authoring/scenarios/:id/drafts` · `PUT /authoring/versions/:id` · `POST /authoring/validate` · `POST /authoring/versions/:id/transition` | author (edit, submit), reviewer (approve/return; not own versions), program_admin (publish/retire) |
| Campaigns | `GET/POST /campaigns` · `POST /campaigns/:id/status` | program_admin |
| Users | `GET/POST /admin/users` · `PATCH /admin/users/:id` · `GET /admin/meta` · `POST /admin/departments` · `GET /admin/users/:id/skills?purpose=…` (purpose required, audited) | program_admin |
| Audit | `GET /audit` | auditor, program_admin |

Errors: `{ error: { code, message, details? } }`, with no stack traces outside development.

---

## J. Frontend information architecture

```
/login
/                         Learner home: "Your next practice" card + Why? · assigned campaigns ·
                          skill snapshot (bands, not a global score) · recent activity
/practice/:sessionId      Scenario player: realistic artifact (inbox/SMS/call/MFA/chat/page) ·
                          inspect affordances · decision options · immediate feedback panel
/practice/:sessionId/debrief  Decisions made · signals present · skills reinforced · micro-training · next step
/training/:moduleId       Micro-training (≤ 3 min)
/profile                  Skill profile: per-skill band, trend, last assessed, evidence explanation;
                          strengths & development areas; history of level changes
/history                  Past sessions
/team                     Manager: aggregate team patterns (suppressed below min group size)
/program                  Admin: program overview + filters (department, role, period, domain, scenario, campaign)
/program/scenarios        Scenario effectiveness + calibration flags; /program/scenarios/:id details
/program/campaigns        Campaigns
/program/users            Users & roles
/leadership               Human-risk themes, behavior trends, skill gaps, outcome indicators, maturity
/executive                Concise trend, themes, impact, actions
/studio                   Authoring list · /studio/:scenarioId editor (metadata form, node/option editor,
                          JSON view, validation panel, live preview via the same domain engine, lifecycle)
/audit                    Audit log
```

Navigation is role-aware. A user with several roles sees several sections.

UX principles **[PRODUCT DECISION]**, following NIST §2.7.2 ("should not be punitive") and §6:
- No leaderboards and no public individual ranking.
- Feedback language is improvement-oriented.
- Learners are told what data is collected and why (a "How this works" panel).
- No badges. Progress is shown as skill development.

---

## K. Testing strategy

| Level | Scope | Location |
|---|---|---|
| Unit | Engine transitions, conditions, public-view stripping; scenario validator; skill estimator (bands, trend, staleness, recency); adaptive rules R1–R6 and candidate scoring; explanation text | `packages/domain/test` |
| Content | Every shipped scenario passes the validator; every training module referenced exists; taxonomy integrity | `packages/content/test` |
| **Behavioral chain** | Scenario → decision → event → evidence → skill state → recommendation, fully in-memory. Includes the required cases: **User A** fails urgency scenarios 3× → `urgency_resistance` weak → urgency-focused recommendation; **User B** succeeds repeatedly → skills rise → higher challenge and no beginner scenarios | `packages/domain/test/behavioral-chain.test.ts` |
| API integration | Real Postgres: login/CSRF/RBAC denials, session command flow, append-only trigger, version immutability trigger, lifecycle transitions, privacy threshold suppression, rebuild-derived determinism | `apps/api/test` |
| End-to-end (API level) | Login → recommended session → decisions → debrief → profile updated → next recommendation explains itself | `apps/api/test/e2e-loop.test.ts` |
| Dashboard smoke | Every endpoint the web app consumes, per role, on a small organization simulated through the real services | `apps/api/test/dashboards-smoke.test.ts` |
| Browser E2E | Deferred (see §N) | — |

---

## L. Security model

| Concern | Control |
|---|---|
| Authentication | Email + password. Argon2id hashing. Uniform error message. Per-account lockout (5 failures → 15 min) plus IP rate limit on login. No self-registration (admin-provisioned). |
| Sessions | 256-bit random token in `HttpOnly`, `SameSite=Strict`, `Secure` (prod) cookie. Only the SHA-256 hash is stored. Idle timeout 30 min, absolute 12 h. Rotated on login. Revoked on logout. |
| CSRF | SameSite=Strict **and** a per-session CSRF token required in the `X-CSRF-Token` header on all non-GET requests. |
| Authorization | Permission map per role. A route-level `requirePermission`. Row-level ownership checks (sessions belong to caller; managers limited to `manager_departments`). |
| Least privilege / privacy | Managers, leaders and executives receive aggregates only. Groups smaller than `min_aggregate_group_size` (5) are suppressed. Individual drill-down is limited to `program_admin` and always audited. |
| Input validation | Zod on every body/query/param. The scenario definition is validated structurally and semantically. |
| Output encoding | React escaping. Scenario content is structured text — `dangerouslySetInnerHTML` is never used. Links in simulations are inert. |
| Headers | `@fastify/helmet` plus an explicit per-scope CSP (Stage 2): API responses get `default-src 'none'`; SPA responses get `default-src 'self'; script-src 'self'` (`style-src` needs `'unsafe-inline'` for React inline styles). Both set `frame-ancestors 'none'`, `base-uri 'none'`, `Referrer-Policy: no-referrer`; API responses are `Cache-Control: no-store`. |
| Rate limiting | `@fastify/rate-limit`: global (`RATE_LIMIT_PER_MINUTE`, default 300) and a stricter login bucket (`LOGIN_RATE_LIMIT_PER_MINUTE`, default 10). Per-IP attribution only trusts `X-Forwarded-For` when `TRUST_PROXY=true` (Stage 2). |
| Database | Parameterized queries only. Append-only and immutability triggers. Least-privilege DB role is recommended in deployment docs. |
| Secrets | Env vars (`DATABASE_URL`, `SESSION_SECRET`). `.env` is git-ignored. Demo seed is refused when `NODE_ENV=production`. |
| Serving (Stage 2) | `SERVE_WEB=true` optionally serves the built SPA from the API so the HTML gets the same security headers. Requested paths are normalized and confined under `dist`; anything else falls back to `index.html`, so no file outside the build can be read. |
| Errors | Central handler that maps to codes and logs internally, with no stack traces to clients. |
| Audit | Logins (success/failure), role changes, user creation/disable, scenario transitions, campaign changes, individual-data access, maturity/indicator entries, config changes. |
| Retention | `event_retention_days` + `npm run retention:apply` (explicit, audited). No legal retention period is assumed — the organization must set it (reference §27). |
| Dependencies | Lockfile committed. `npm audit` in CI recommendation. Minimal dependency set. |
| Simulation safety | No credential capture, no outbound mail, no external links, fictional brands only (reference §29; NIST §2.7.2). |

---

## M. Research traceability

See [TRACEABILITY.md](TRACEABILITY.md).

---

## N. Known gaps and deferred items (honest scope)

| Item | Status |
|---|---|
| SANS maturity model original PDF | Not available. SANS citations rely on the project reference. **Verify before external use.** |
| Peer-reviewed research | None supplied. No **[RESEARCH]** claims are made. |
| NIST Phish Scale alignment | Deferred research task (§H.3). |
| Browser automation E2E tests | **Closed in Stage 2.** 26 Playwright tests run against real Chromium with axe-core scans of 12 authenticated pages. Firefox/WebKit, real devices and screen-reader testing remain untested. See [TEST_REPORT.md](TEST_REPORT.md). |
| SSO / SAML / OIDC | Deferred. Local auth only in V1. |
| Real email/SMS delivery of simulations | Out of scope for V1 (in-platform simulation only). |
| Technical security indicator integration | V1 supports manual program-level indicator entry. There are no automated integrations. |
| Jurisdiction-specific privacy/legal requirements | Not assessed. The organization must determine them (reference §27). |
| AI-assisted authoring | Deferred (reference §30). |
| Multi-tenancy | Deferred (§A.4.5). |
| Validity of Stage 3 measures | Recovery, pressure-context and scenario-intelligence measures are product constructs evaluated only on simulated data. See [STAGE3_DESIGN.md §12–§14](STAGE3_DESIGN.md#12-status-of-each-innovation). |

---

## O. Stage 2 changes

Stage 2 hardened and validated the existing V1; it did not restructure it. No architectural decision
from §A–N was reversed.

| Area | Change | Reason |
|---|---|---|
| Authorization | Audience eligibility enforced in `SessionService.start` | S-01: the API accepted any published scenario |
| Web session | Sign-out resets the session query instead of clearing the cache | S-02: the previous user's dashboard stayed on screen |
| Network trust | `TRUST_PROXY` (default false) replaces trusting proxies whenever `NODE_ENV=production` | S-03: spoofable `X-Forwarded-For` |
| Headers / serving | Explicit per-scope CSP; optional `SERVE_WEB` single-origin SPA serving with path confinement | S-04 |
| Accessibility | `--ink-muted` recomputed to `#67655e`; closed mobile drawer is `visibility: hidden`; no opacity-dimmed text | S-05, S-06 (WCAG AA) |
| Analytics honesty | 15-minute cap on decision time for the median-report-time metric only; `skills.freshness` returned by the reporting API and shown in dashboards | Idle tabs distorted timing; cached skill state could be silently stale |
| Operations | `npm run skills:refresh` recomputes and audits cached skill state | Makes the as-of-now projection explicit and repeatable |
| Configuration | `RATE_LIMIT_PER_MINUTE`, `LOGIN_RATE_LIMIT_PER_MINUTE` configurable | Production limits stay strict while local test suites are not throttled |
| Tests | +42 API/unit tests (`security-boundaries`, `analytics-validation`, `adaptive-rules`) plus a new 26-test browser suite | Stage 2 verification requirements |
| Documentation | [SECURITY_REVIEW.md](SECURITY_REVIEW.md), [SCENARIO_COVERAGE.md](SCENARIO_COVERAGE.md), [TEST_REPORT.md](TEST_REPORT.md) added | Stage 2 deliverables |

**[PRODUCT DECISION]** The 15-minute decision-time cap is a reporting choice: the raw `decision_ms`
value is never altered, and outlier decisions still count fully in every rate metric. Only the median
time-to-report excludes them, because a learner who left a tab open is not evidence of slow reporting.

---

## P. Stage 3: human cyber-risk intelligence

The loop was extended from *Training → Completion → Score* thinking to
`Scenario → Behavior → Context → Risk → Intervention → Reassessment → Improvement`, **without** changing
the architecture: new logic is pure domain code, new data is derived and rebuildable, and every new
report reuses the existing scope, privacy and permission machinery.

### P.1 New domain modules (`packages/domain/src`)

| Module | Purpose |
|---|---|
| `evidence/uncertainty.ts` | Observed / Inferred / Unknown status, 80% credible intervals (numeric Beta quantile), consistency |
| `behavior/path.ts` | Decision path (signal, verification, decision, consequence) and recovery analysis per session; recovery coverage per scenario; behavior roles from taxonomy signals |
| `behavior/context.ts` | Pressure-context profile against the learner's own baseline; `high_ambiguity` context |
| `scenario/intelligence.ts` | Discrimination (point-biserial vs rest score), failure concentration, redundancy, pressure coverage |
| `adaptive/selector.ts` | Adaptive 2.0 extensions (optional inputs: recovery, interventions, evidence, context policy) |
| `skills/estimator.ts` | `assessSkillEvidence` exposes the existing posterior for intervals |

### P.2 Data

| Change | Type |
|---|---|
| `session_paths` (migration `005_behavior_paths.sql`) | DERIVED, rebuildable. Written by the projector for completed sessions; truncated and rebuilt by `rebuild:derived`; deleted by `retention:apply`. |
| Index `learner_activity_type_ref_idx` | Supports intervention queries. |
| Behavior signal `concealment` (taxonomy) | Data. The engine ignores it. |
| Cue `financial_pressure` (taxonomy + 5 scenarios) | Content. Imported as new scenario **versions**; old versions retired, never edited. |
| Scoring config **v2** | Adds `evidence`, `context`, `adaptive.weights.recoveryStep`, `adaptive.interventionWindowDays`, `adaptive.reportingSkillId`. Schema defaults keep v1 parseable. |

### P.3 API

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /api/learner/behavior` | `practice:self` | The caller's own evidence statuses, pressure profile, recovery history and decision habits |
| `GET /api/reports/behavior` | `reports:program` or `reports:leadership` | Decision path, recovery, pressure contexts, intervention effectiveness. Suppressed below k. Leadership gets period filters only. |
| `GET /api/reports/scenario-intelligence` | `reports:program` | Measures scenarios, not people |
| `GET /api/reports/risk-map` | `reports:program` or `reports:leadership` | Org → Department → Role with k-suppression and complementary suppression |
| `GET /api/reports/leadership` | unchanged permission | Adds a suppressed `recovery` block |

The session-command rate limit (120/min) is now keyed **per signed-in session** instead of per IP, so
learners behind one corporate NAT do not throttle each other (SECURITY_REVIEW S-13).

### P.4 Web

New pages `/program/behavior` (Behavior intelligence), `/program/scenario-intelligence`,
`/leadership/risk-map` (Human risk map); the learner profile gains "Under pressure", "After a mistake",
"How you decide", and an evidence badge plus likely range on every skill.

### P.5 What did not change

No AI; deterministic scoring and rules remain authoritative. No new personal data is collected: every
Stage 3 figure is derived from events already recorded. Append-only events, immutable versions, RBAC,
audit and privacy thresholds are unchanged.

