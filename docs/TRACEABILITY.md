# Research-to-Code Traceability

Format per reference §39: SOURCE · CONCEPT · PRODUCT REQUIREMENT · FEATURE · METRIC · IMPLEMENTATION.

**Stage 2 re-verification (2026-09-19).** All 12 NIST SP 800-50r1 citations in T1–T14 were re-checked
against the text extracted from the retrieved PDF; every quoted phrase and section number was found as
cited, and none were changed. The SANS Security Awareness Maturity Model PDF was searched for again and
is **still unavailable**, so SANS entries remain *unverified against the original*. No new sources were
added in Stage 2, and no citation was invented.

**Stage 3 (2026-09-19).** New NIST passages cited in T15–T18 were each located in the extracted text of
NIST SP 800-50r1 before being cited; quoted phrases are verbatim. Stage 3 also corrected seven
IMPLEMENTATION paths in T5–T14 that named files which never existed under those names (for example
`adaptive/rules.ts`); the cited *sources* were not changed. No [RESEARCH] claim is made.

## Citation conventions

- **NIST** = NIST SP 800-50 Rev. 1, *Building a Cybersecurity and Privacy Learning Program*, September 2024. Citations give the **section number**, then the printed page number where helpful. The text was checked against the PDF retrieved from `nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-50r1.pdf`.
- **SANS** = SANS Security Awareness Maturity Model. **The original PDF was not available.** Every SANS entry is cited *via Project Reference §4* and is **unverified against the original**.
- **REF** = `MASTER_SECURITY_AWARENESS_RESEARCH_REFERENCE.txt` (project owner's reference). It is a secondary source. It is also where the product's own requirements come from.
- Labels: [STANDARD] [RESEARCH] [PRODUCT DECISION] [INFERENCE] [ENGINEERING]. No [RESEARCH] claims are made, because no peer-reviewed research has been supplied.

---

## T1. Continuous, iterative program lifecycle

| | |
|---|---|
| SOURCE | NIST §1.3 (CPLP Life Cycle, Fig. 1); NIST §5.3 (CPLP Improvement Efforts) |
| CONCEPT | Four phases: Plan and Strategy, Analysis and Design, Development and Implementation, Assessment and Improvement. §1.3 says the phases can occur in sequence or simultaneously, and that CPLPs should be adaptive, continuous and evolving. §5.3 says improvement can happen during any phase. [STANDARD] |
| PRODUCT REQUIREMENT | Training is a recurring loop, not a one-time event. Content and program settings can change at any time. [INFERENCE] |
| FEATURE | Adaptive recurring recommendations; versioned scenario lifecycle (draft → review → approved → published → retired); scenario effectiveness review. |
| METRIC | Sessions per learner over time; skill trend; scenario calibration flags. |
| IMPLEMENTATION | `packages/domain/src/adaptive/*`, `scenario_versions` + status triggers, `/program/scenarios`. |

## T2. Behavior change must be measured, not just completion

| | |
|---|---|
| SOURCE | NIST §2.4.1 ("measurements must go beyond simply achieving compliance"; the impact on capabilities, attitude and behavioral change must be measured); NIST §2.4.2 example metric "Behavior Change per Participant"; SANS Stage 3 (via REF §4.3) |
| CONCEPT | Effectiveness and behavior outcomes, beyond compliance completion. [STANDARD] |
| PRODUCT REQUIREMENT | Record decisions as events; derive behavior metrics; never present completion as effectiveness. [INFERENCE] |
| FEATURE | Event log; decision facts; behavioral metrics dashboard with separated metric layers (process / engagement / behavior / skill / outcome). |
| METRIC | Safe/unsafe decision rate, click rate, report rate, verification rate, inspected-before-deciding rate. |
| IMPLEMENTATION | `session_events`, `decision_facts`, `apps/api/src/reporting/*`, `/program` metric layers. |

## T3. Goal / objective / outcome distinction

| | |
|---|---|
| SOURCE | NIST §2.4.1 (definitions of Goal, Objective, Outcome); NIST §3.2.1.3 (identifying learning objectives) |
| CONCEPT | Measurements tie to explicit goals, objectives and learner-centered outcomes. [STANDARD] |
| PRODUCT REQUIREMENT | Each scenario declares learning objectives with goal, objective and expected outcome. Observed behavior is recorded separately. [INFERENCE] |
| FEATURE | `learningObjectives[]` required by the scenario validator; debrief compares expected outcome with the decisions made. |
| METRIC | Proportion of sessions reaching the expected safe outcome. |
| IMPLEMENTATION | `ScenarioDefinition.learningObjectives`, `validateScenario`, debrief endpoint. |

## T4. Phishing / social-engineering experiential learning with click and report measurements

| | |
|---|---|
| SOURCE | NIST §2.7.2 (Experiential Learning): simulations of phishing, smishing and vishing; "click-through" or reported measurements; "report phishing" capability. NIST §2.4.2 example measurement: participants who received a phishing test email and reported it appropriately. |
| CONCEPT | Simulated social engineering yields behavior measurements. [STANDARD] |
| PRODUCT REQUIREMENT | Scenarios model email, SMS, call and chat, with explicit reporting and link/attachment decisions. [INFERENCE] |
| FEATURE | Scenario engine artifacts (`email`, `sms`, `call`, `chat`, `mfa_prompt`, …); behavior tags `link_clicked`, `attachment_opened`, `reported`. |
| METRIC | Click rate and report rate, each with an opportunity-based denominator (only scenarios where the behavior was possible). |
| IMPLEMENTATION | `packages/domain/src/scenario/schema.ts`, `measurable_behaviors` column, reporting SQL. |

## T5. Non-punitive, positive culture

| | |
|---|---|
| SOURCE | NIST §2.7.2 (phishing exercises "should not be punitive", no employee "called out"; tell employees results guide future learning); NIST §6 (avoid penalizing those who adapt more slowly; highlight improvement); NIST §1.4 (culture); REF §3.9 |
| CONCEPT | Improvement-oriented culture. [STANDARD] |
| PRODUCT REQUIREMENT | No leaderboards or individual shaming. Aggregate-only views for managers and leaders. Improvement is recognized. Learners are told how data is used. [INFERENCE] |
| FEATURE | Improvement-oriented copy; "Improving" trend highlighted; "How this works" transparency panel; min-group-size suppression; individual drill-down only for program admins and always audited. |
| METRIC | Weakness reduction; count of learners with improving trends (aggregate). |
| IMPLEMENTATION | `apps/web/src/features/learner/*`, `apps/api/src/reporting/privacy.ts` (`suppress`), audit on `/admin/users/:id/skills`. |

## T6. Use fictional brands in simulations

| | |
|---|---|
| SOURCE | NIST §2.7.2 (involve legal; avoid legitimate brands or naming federal organizations in phishing bait) |
| CONCEPT | Simulation design must avoid harm to third parties. [STANDARD] |
| PRODUCT REQUIREMENT | Shipped content uses fictional organizations only; review checklist. [INFERENCE] |
| FEATURE | Content authored with the fictional company "Halvorsen Freight" and fictional vendors; the review step in the authoring lifecycle includes a checklist. |
| METRIC | — |
| IMPLEMENTATION | `packages/content/scenarios/*.json`, Studio review checklist. |

## T7. Audience segmentation and role-based training

| | |
|---|---|
| SOURCE | NIST §2.5 (audience segments), §2.5.1 All Users, §2.5.2 Privileged Access Account Holders, §2.5.3 Significant Cybersecurity/Privacy Responsibilities; NIST §2.7.2 (phishing exercises can target leadership or administrators) |
| CONCEPT | Different audiences need different learning. [STANDARD] |
| PRODUCT REQUIREMENT | Scenario eligibility by audience segment; users carry segments. [INFERENCE] |
| FEATURE | `audience` on scenario; `audience_segments` on user; the selector filters by audience; reports filter by role. |
| METRIC | Behavior metrics by role/segment (privacy-suppressed). |
| IMPLEMENTATION | `users.audience_segments`, audience filter in `packages/domain/src/adaptive/selector.ts` and `SessionService.start`. |

## T8. Content updates for attack schemes, incidents, audit findings, law changes → versioning

| | |
|---|---|
| SOURCE | NIST §2.5.1 (citing SP 800-53r5 AT-2: literacy training updated with recent attack schemes and after events such as assessment or audit findings, incidents or breaches, and changes in laws); NIST §5.3 (improvement based on new requirements) |
| CONCEPT | Content must evolve. [STANDARD] |
| PRODUCT REQUIREMENT | Scenario content is versioned. Historical sessions reference exact versions. [INFERENCE] + [ENGINEERING] |
| FEATURE | `scenario_versions` immutability trigger; new draft from published; `scenario_status_log`. |
| METRIC | Per-version effectiveness comparison. |
| IMPLEMENTATION | Migration `002_scenarios.sql`, `apps/api/src/authoring/routes.ts`, `apps/api/src/content-sync.ts`. |

## T9. Baseline and retention measurement over time

| | |
|---|---|
| SOURCE | NIST §2.4.1.1 (longitudinal data showing behavior change over time; testing before, immediately after, and three months after to assess retention); NIST §3.1.2.4 (baseline metrics, performance-based assessments); SANS Stages 4–5 trend analysis (via REF §4.4–4.5) |
| CONCEPT | Longitudinal measurement and retention. [STANDARD] |
| PRODUCT REQUIREMENT | Preserve history. Detect staleness. Schedule retention checks. [INFERENCE] |
| FEATURE | `skill_state_snapshots`; baseline rule R4; retention rule R5 with `staleAfterDays = 90` (the 90-day value is a [PRODUCT DECISION] informed by the NIST three-month example); trend views. |
| METRIC | First-vs-latest level transitions; retention (proficient+ learners who remain proficient+ after reassessment). |
| IMPLEMENTATION | `packages/domain/src/skills/estimator.ts`, `packages/domain/src/adaptive/selector.ts` (R5), `longitudinalChange` in `apps/api/src/reporting/metrics.ts`. |

## T10. Targeted training where measurements show a need

| | |
|---|---|
| SOURCE | NIST §2.7.2 (determine current click rates to understand whether more targeted training is needed); NIST §3.1.2.5 (determine learning gaps); NIST §4.1.2 (reinforce with refresher messages when phishing results show higher click-through) |
| CONCEPT | Targeted reinforcement based on measured gaps. [STANDARD] |
| PRODUCT REQUIREMENT | Adaptive selection plus micro-training after unsafe decisions. The exact rules are a [PRODUCT DECISION]. |
| FEATURE | Rules R1–R6; micro-training modules; "Why this scenario?" explanation. |
| METRIC | Weakness reduction after remediation; post-remediation reassessment outcome. |
| IMPLEMENTATION | `domain/src/adaptive/*`, `packages/content/training/*`. |

## T11. Kirkpatrick-style evaluation levels

| | |
|---|---|
| SOURCE | NIST §5.2.3.3 (Kirkpatrick Model: Reaction, Learning, Behavior, Results) |
| CONCEPT | Evaluate at several levels. [STANDARD] |
| PRODUCT REQUIREMENT | Metric layers map approximately: Engagement ≈ Reaction; Skill ≈ Learning; Behavior ≈ Behavior; Outcome indicators ≈ Results. The mapping is an [INFERENCE]; simulated behavior is *not* equivalent to on-the-job behavior (Level 3) and is labelled "simulated". |
| FEATURE | Separated metric layers on the program dashboard, with explicit "simulated" labels. |
| METRIC | All layers. |
| IMPLEMENTATION | `apps/api/src/reporting/routes.ts` (`/api/reports/program`), `/program`. |

## T12. Leadership reporting

| | |
|---|---|
| SOURCE | NIST §1.6.2 (regular reports to senior leadership); NIST §2.11 (communicating program performance); NIST §5.2.4 (reviewing the assessment report with senior leadership); SANS Stage 5 leadership and audience-specific reporting (via REF §4.5) |
| CONCEPT | Audience-appropriate performance reporting. [STANDARD] |
| PRODUCT REQUIREMENT | Separate leadership and executive views, aggregate-only. [INFERENCE] |
| FEATURE | `/leadership`, `/executive`. |
| METRIC | Trends, themes, program impact indicators. |
| IMPLEMENTATION | `apps/api/src/reporting/routes.ts` (`/api/reports/leadership`, `/api/reports/executive`). |

## T13. Program maturity (not an individual score)

| | |
|---|---|
| SOURCE | SANS maturity model, five stages (via REF §4 — **unverified against original**); NIST Appendix A (example maturity levels adapted from FY21 IG FISMA metrics: Ad Hoc, Defined, Consistently Implemented, Managed and Measurable, Optimized) |
| CONCEPT | Maturity describes the *program*. [STANDARD] (NIST App. A) / [via REF] (SANS) |
| PRODUCT REQUIREMENT | Maturity is a dated, notes-backed self-assessment by program owners. It is never auto-computed and never applied to individuals (REF §4 "not a mandatory score for each individual learner"). [PRODUCT DECISION] |
| FEATURE | Maturity self-assessment log with automatically gathered *evidence facts* (e.g., whether behavior metrics are being collected), shown as context, not as a score. |
| METRIC | — |
| IMPLEMENTATION | `maturity_assessments`, `/leadership` maturity panel. |

## T14. Outcome / technical indicators alignment

| | |
|---|---|
| SOURCE | NIST §2.4.1.1 (incident data limited to employee-generated incidents; incident reporting metrics); SANS Stage 5 alignment with technical security metrics (via REF §4.5) |
| CONCEPT | Relate awareness metrics to operational indicators. [STANDARD] |
| PRODUCT REQUIREMENT | V1 supports manual entry of program-level indicators. No causal claims: UI copy says indicators are *context*, not proof. [PRODUCT DECISION] (REF §42) |
| FEATURE | `outcome_indicators` entry and display. |
| METRIC | e.g., monthly suspicious-email reports to the SOC. |
| IMPLEMENTATION | `/api/program/indicators`, leadership view. |

---

## T15. Reporting after one's own mistake (recovery)

| | |
|---|---|
| SOURCE | NIST §2.4.1.1 (quantitative data includes "metrics on incident reporting" that show employees can recognize and report potential events); NIST §3.1.2.1 (after an incident, "an important opportunity to learn from mistakes", including reporting); NIST §2.7.2 (non-punitive exercises) |
| CONCEPT | Reporting is a measured behavior, and mistakes are learning opportunities. [STANDARD] |
| PRODUCT REQUIREMENT | Measure what people do *after* a risky choice, only where they had a chance to act, without punishing the mistake. [INFERENCE] |
| FEATURE | Decision path and recovery chain (Detect → Stop → Report → Recover); recovery-aware R1. [PRODUCT DECISION] |
| METRIC | Reported-after-mistake rate over recovery opportunities; concealment rate; mistakes without a next step excluded. |
| IMPLEMENTATION | `packages/domain/src/behavior/path.ts`, `session_paths` (migration 005), `apps/api/src/reporting/behavior.ts`, `/program/behavior`, learner profile "After a mistake". |

## T16. Before → after → three-month retention of interventions

| | |
|---|---|
| SOURCE | NIST §2.4.1.1 (employee testing data before the program, immediately after, and three months after); NIST §5.2.3.3 (establish baseline metrics; measure how to attribute change; other organizational changes also contribute; it takes time to see impact) |
| CONCEPT | Evaluate learning against a baseline and over time; be careful with attribution. [STANDARD] |
| PRODUCT REQUIREMENT | Evaluate each micro-training on behavior before and after it, with retention, and compare with people who were offered it but did not take it. [INFERENCE] |
| FEATURE | Refresher effectiveness table with caveats; intervention history in R1. [PRODUCT DECISION] |
| METRIC | Change in safe share on the module's skills (completers vs comparison), retention 60–180 days. Never labelled causal. |
| IMPLEMENTATION | `interventionEffectiveness` in `apps/api/src/reporting/behavior.ts`; `packages/domain/src/adaptive/selector.ts` (intervention history). |

## T17. Group-level human-risk view without calling people out

| | |
|---|---|
| SOURCE | NIST §2.4.1.1 ("performance data by department"); NIST §2.7.2 (no employee should be called out); SANS Stage 5 audience-specific reporting (via REF §4.5, unverified against original) |
| CONCEPT | Departmental reporting is legitimate; individual exposure is not. [STANDARD] |
| PRODUCT REQUIREMENT | Organization → Department → Role map with minimum group sizes and protection against subtraction. [INFERENCE] |
| FEATURE | Human risk map with k-suppression and complementary suppression; alphabetical, never ranked. [PRODUCT DECISION] / [ENGINEERING] |
| METRIC | Safe-decision, report and report-after-mistake rates; skill gaps; pressure hotspots (all per group). |
| IMPLEMENTATION | `humanRiskMap` in `apps/api/src/reporting/behavior.ts`, `/leadership/risk-map`. |

## T18. Evidence status, pressure context and scenario intelligence

| | |
|---|---|
| SOURCE | None specific. NIST §3.1.2.5 (determine learning gaps) and §2.7.2 (targeted training where measurement shows a need) motivate measuring gaps carefully, but no supplied source defines evidence statuses, pressure comparisons or item discrimination. |
| CONCEPT | — |
| PRODUCT REQUIREMENT | Do not overstate thin evidence; separate pressure-specific from general difficulty; check scenarios are informative. [INFERENCE] |
| FEATURE | Observed / Inferred / Unknown with credible intervals; pressure-context profile; scenario intelligence flags. [PRODUCT DECISION] |
| METRIC | Interval width, evidence count, recency; unsafe-rate gap with vs without a pressure; point-biserial discrimination, failure concentration, redundancy, recovery coverage. |
| IMPLEMENTATION | `packages/domain/src/evidence/uncertainty.ts`, `packages/domain/src/behavior/context.ts`, `packages/domain/src/scenario/intelligence.ts`. |

---

## Product decisions with no source support (explicitly *not* from NIST/SANS)

Per REF §40 these are product or engineering designs:

- The 18 skill dimension names; merging `attachment_safety` into `attachment_awareness`.
- The cue taxonomy and behavior taxonomy.
- The Beta-Bernoulli skill estimator, all thresholds and band names.
- Rules R1–R6, candidate scoring weights, challenge mapping.
- The difficulty profile dimensions and `challengeLevel` formula.
- JSON scenario schema, event schema, database schema.
- Minimum aggregate group size = 5.
- Stage 2 thresholds: the 15-minute cap applied to the median time-to-report metric only; the 90-day
  staleness window surfaced as skill-state freshness; default rate limits (300/min global, 10/min login);
  the 12-character minimum password length.
- Stage 3: the evidence statuses and their thresholds; the recovery chain and its outcome categories; the
  knowing–doing gap; pressure-context thresholds and the "high ambiguity" context; the `financial_pressure`
  cue; Adaptive 2.0 changes (recovery bonus, 30-day intervention window, pressure-specific R2, interval
  ranking in R3); scenario-intelligence thresholds; intervention windows and reading thresholds; hotspot
  and skill-gap minimums; complementary suppression. All listed in docs/STAGE3_DESIGN.md §10.
- UI design.

## Research gaps (to be filled by future sources, REF §41)

- Empirical support for specific difficulty dimensions (candidate: NIST Phish Scale, TN 2276, referenced by NIST §2.7.2 fn. 11 but not supplied).
- Evidence on the optimal spacing and frequency of reassessment.
- Evidence on how well simulated in-platform decisions predict real workplace behavior.
- Evidence on the effectiveness of micro-training length and format.
- Whether recovery behavior in simulations (reporting after a mistake) predicts reporting after real mistakes.
- Whether pressure-context patterns in simulations correspond to real susceptibility; no psychometric validation exists.
- Validated psychometric methods for scenario (item) quality in security-awareness simulations.
- Controlled (ideally randomized) evaluation of micro-training effects, which the observational comparison cannot replace.
