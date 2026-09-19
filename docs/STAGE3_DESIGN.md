# Stage 3 — Human Cyber Risk Intelligence

Date: 2026-09-19. Status labels used in this document:

| Label | Meaning here |
|---|---|
| **IMPLEMENTED** | Code exists in the repository. |
| **TESTED** | Automated tests exercise it and pass (see [TEST_REPORT.md](TEST_REPORT.md)). |
| **VALIDATED** | Checked against an independent computation or real browser behaviour — still on simulated data. |
| **SCIENTIFICALLY ESTABLISHED** | Supported by a cited standard or peer-reviewed research. Almost nothing in this stage reaches this level; that is stated per feature. |

Evidence labels: [STANDARD] [RESEARCH] [PRODUCT DECISION] [INFERENCE] [ENGINEERING], as in the
rest of the documentation. No [RESEARCH] claim is made: no peer-reviewed research was supplied, and
none was fetched or invented for this stage.

---

## 1. Where the product stood after Stage 2

Stage 2 left a sound loop — `SIMULATE → OBSERVE → SCORE → PROFILE → ADAPT → RETRAIN → REASSESS` — but
three things limited how much it actually *understood* about behavior:

1. **Skills were the only lens.** A learner was 18 skill estimates. The *situation* a decision was made
   in (the pressure present) was used only by one adaptive rule (R2) and one bar chart.
2. **Everything ended at the first mistake.** The scenarios already contain what happens *after* an
   unsafe choice (the fake login page, the "Enable content" prompt, the "I think I clicked" moment), but
   nothing measured whether people stopped, reported or recovered. Reporting a mistake is the behavior
   an organization most needs, and it was invisible.
3. **Certainty was implicit.** A skill level backed by 3 old observations looked as solid as one backed by
   20 recent ones. Confidence existed as a field but did not change what the product said or did.

Two analytics gaps followed: micro-trainings were delivered but never evaluated, and scenario
"effectiveness" did not say whether a scenario was *informative* or *redundant*.

## 2. Ideas considered

Scored 1 (weak) – 3 (strong). "Science" is the strength of the basis available **in this repository**,
not in the literature at large.

| # | Idea | User value | Feasibility | Science | Differentiation | Measurable | Decision |
|---|---|---|---|---|---|---|---|
| 1 | **Evidence & uncertainty model** — Observed / Inferred / Unknown per claim, with a credible interval, volume, recency and consistency | 3 | 3 | 2 | 3 | 3 | **Build** |
| 2 | **Pressure-context profile** — how a person's safe-decision rate changes under each pressure and pressure pair, relative to their own baseline | 3 | 3 | 2 | 3 | 3 | **Build** |
| 3 | **Recovery intelligence** — Detect → Stop → Report → Recover after an unsafe decision, opportunity-based | 3 | 3 | 2 | 3 | 3 | **Build** |
| 4 | **Decision path** — Signal → Verification → Decision → Consequence → Recovery per session, including the "knowing–doing gap" (inspected the warning, acted unsafely anyway) | 3 | 3 | 1 | 3 | 3 | **Build** |
| 5 | **Adaptive 2.0** — use context weakness, recovery gaps, evidence strength and intervention history inside the existing R1–R6 | 3 | 3 | 1 | 2 | 3 | **Build** |
| 6 | **Intervention effectiveness** — Before → Intervention → After → Retention with a comparison group | 3 | 2 | 2 | 3 | 3 | **Build** |
| 7 | **Scenario intelligence** — discrimination, failure concentration, redundancy, pressure and recovery coverage | 2 | 3 | 2 | 3 | 3 | **Build** |
| 8 | **Human risk map** — Organization → Department → Role → Skill/Behavior/Pressure, k-anonymous with complementary suppression | 3 | 3 | 2 | 2 | 3 | **Build** |
| 9 | Spaced-retention scheduling with expanding intervals | 2 | 3 | 1 | 1 | 2 | Defer — no supplied source; R5 already covers retention |
| 10 | AI-assisted scenario drafting | 2 | 2 | 1 | 1 | 1 | Defer — useful later for authors only; never for scores (§9) |
| 11 | Peer benchmarking / "you vs. your department" for learners | 1 | 3 | 1 | 1 | 2 | **Reject** — invites comparison and ranking (NIST §2.7.2 non-punitive) |
| 12 | Per-person "human risk score" for managers | 1 | 3 | 1 | 1 | 2 | **Reject** — surveillance; collapses behavior into one number |
| 13 | Badges / streaks / leaderboards | 1 | 3 | 1 | 1 | 1 | **Reject** — explicitly excluded by the brief |
| 14 | Self-reported confidence before each decision (calibration) | 2 | 2 | 1 | 3 | 2 | Defer — adds friction; needs a UX study first |
| 15 | Live mailbox integration (real "Report" button telemetry) | 3 | 1 | 2 | 2 | 3 | Defer — out of scope; outcome indicators already take manual entry |

Selection rule: build what turns *existing* evidence into more behavioral insight, without new
data collection from people. Ideas 1–8 all derive from events the platform already records, so they
need no new tracking and no new consent surface.

## 3. The new chain

```
Scenario ─► Behavior ─► Context ─► Risk ─► Intervention ─► Reassessment ─► Improvement
 (engine)   (decision   (pressure   (evidence-  (Adaptive 2.0,   (R1/R5,         (intervention
            path,       profile)    weighted    micro-training)   retention)      effectiveness,
            recovery)               profile,                                       longitudinal)
                                    risk map)
```

Sections 4–9 define each part precisely. Every threshold is listed in §10.

---

## 4. Evidence and uncertainty — Observed / Inferred / Unknown

Every behavioral claim the product shows (a skill level, a pressure pattern, recovery behavior) now
carries an evidence status. `packages/domain/src/evidence/uncertainty.ts`.

| Status | Rule (all thresholds in §10) |
|---|---|
| **Unknown** | No observations. |
| **Inferred** | Some observations, but at least one limitation: fewer than 3 observations; the last one older than 90 days; or the 80% credible interval wider than 0.5. The limitations are listed in plain language. |
| **Observed** | At least 3 observations, recent, and an 80% interval no wider than 0.5. |

- The interval is the equal-tailed 80% credible interval of the **same** recency-weighted Beta posterior
  the skill estimator already uses for the level (`assessSkillEvidence`), so level and uncertainty cannot
  disagree about the data. For pressure and recovery claims, which have no weighting, it is a
  Beta(safe + 1, unsafe + 1) posterior. The quantile is computed numerically (regularized incomplete beta,
  bisection) and tested against closed forms. [ENGINEERING]
- Consistency (share of the last 5 observations agreeing with their majority) is reported alongside.
- **One mistake is never strong evidence**: a single observation is always *Inferred*, whatever its
  weight (unit test "never treats one mistake as strong evidence").
- [PRODUCT DECISION] the three statuses and the thresholds. [INFERENCE] that volume, recency and
  consistency are the right dimensions, reasoned from how the estimator works, not from a source.

## 5. Decision path and recovery

`packages/domain/src/behavior/path.ts`, persisted per completed session in the derived, rebuildable
`session_paths` table (migration 005). `rebuild:derived` reproduces it byte-for-byte (measured, md5).

| Stage | Definition |
|---|---|
| **Signal** | Did the learner inspect anything (sender, link, attachment…) before the first choice? Counted only where the first step offers something to inspect. |
| **Verification** | `independent` if any choice carried a safe verification behavior; `in_band` if the learner "verified" through the suspicious channel itself (e.g. replied to the email). |
| **Decision** | Classification of the first real choice. |
| **Consequence** | The scenario's end outcome (secure, contained, compromised, neutral). |
| **Recovery** | After the **first unsafe choice**: *detected* (the next choice was not unsafe), *stopped* (no further unsafe choice), *reported*, *concealed*, *contained* (ended secure or contained). |

- **Opportunity rule.** A mistake that ends the scenario gives no chance to recover. It is recorded as
  `no_opportunity` and **excluded** from every recovery denominator rather than counted as a failure.
- **Knowing–doing gap.** An unsafe choice made after the learner had inspected a warning signal on the
  same step. [INFERENCE] This separates "did not see it" from "saw it and acted anyway". The product only
  suggests that pressure *may* be the issue and never states it as fact.
- Behavior meaning comes from taxonomy **signals**, never from hard-coded ids. Stage 3 added one signal,
  `concealment`, used by `incident_concealed`. The engine ignores it (it only acts on `report` and
  `verification`).
- [STANDARD] NIST SP 800-50r1 §2.4.1.1 lists "metrics on incident reporting" among program data, and
  §3.1.2.1 calls an incident "an important opportunity to learn from mistakes". [INFERENCE] Measuring
  reporting after one's own mistake follows from these. The chain itself is a [PRODUCT DECISION].

## 6. Pressure-context profile

`packages/domain/src/behavior/context.ts`. For each pressure and each **pair** of pressures in a
learner's decisions (last 180 days), the unsafe rate **with** it is compared with the same learner's
unsafe rate **without** it.

- `harder_under_pressure` requires at least 3 decisions under the pressure and 3 without it, a gap of at
  least 25 points and at least 2 unsafe decisions. Only *Observed* patterns are called weaknesses.
- A learner who is unsafe **everywhere** gets no pressure weakness: that is general difficulty and is left
  to the skill model (tested both ways).
- When a single pressure covers exactly the same decisions as a reported pair, only the pair is shown.
- Contexts are the scenario cues plus two Stage 3 additions: the new cue **financial pressure** (a content
  change, see SCENARIO_COVERAGE.md) and a synthetic **high ambiguity** context for scenarios whose authored
  ambiguity is 4 or more (ambiguity is a difficulty dimension, not a cue).
- [PRODUCT DECISION] thresholds. [INFERENCE] comparison with the person's own baseline. It is a
  performance pattern in simulations, not a psychological assessment, and the UI says so.

## 7. Adaptive Training 2.0

The rule set is still R1–R6, in the same order, deterministic and fully traced. Stage 3 changes what some
rules look at. All new inputs are optional, so V1 behavior (and every V1 test) is unchanged without them.
Scoring config **v2** (`packages/content/config/scoring.v2.json`) activates them; v1 stays in the
database for history, and every recommendation records the config version it used.

| Change | Rule | Behavior | Evidence in trace and explanation |
|---|---|---|---|
| **Recovery-aware remediation** | R1 | If the last session had a chance to report after a mistake and did not, the reporting skill (config `reportingSkillId`) joins the focus, and candidates that can observe recovery get `recoveryStep` (+2). | Reason code `recovery_gap`; the trace says "After the mistake: not reported"; the explanation says why. |
| **Intervention history** | R1 | A refresher completed within 30 days *before* the same failure is not offered again; another is chosen and the reassessment is one challenge level easier. | Reason code `intervention_not_yet_effective`; an extra trace entry names the refresher. |
| **Pressure-specific patterns** | R2 | With at least 3 comparison decisions, a repeated pair only counts if it is at least 25 points worse than the learner's decisions without it. Otherwise R2 records "general rather than pressure-specific" and falls through. | The trace records both rates. |
| **Evidence-aware weak skill** | R3 | Weak skills are ranked by the **upper** bound of their credible interval, so the skill most certainly weak comes first. | The trace shows status and interval. |

Skill decay (R5), difficulty (target challenge, step-up) and retention checks are unchanged from V1.
[PRODUCT DECISION] throughout. No AI and no randomness.

## 8. Scenario intelligence

`packages/domain/src/scenario/intelligence.ts` treats each scenario version as a measurement instrument.

| Measure | Definition | Review flag |
|---|---|---|
| Observed difficulty | Share of sessions whose first decision was not safe | — |
| **Discrimination** | Point-biserial correlation between "first decision safe" and the same learner's safe share in **other** scenario versions (rest score). Shown from 20 sessions. | `negative_discrimination` (below 0), `low_discrimination` (below 0.1) |
| **Failure concentration** | Share of unsafe choices that are the single most common unsafe option | `concentrated_failure` (80% or more, with 2+ unsafe options) |
| **Redundancy** | Jaccard similarity of {domain, skills, cues} with scenarios within ±1 challenge | `possibly_redundant` (0.7 or more) |
| **Recovery coverage** | Share of possible first mistakes followed by a chance to report | `no_recovery_measurement` (0%) |
| Pressure coverage | Published scenarios per pressure | shown as 0-scenario warnings |

[INFERENCE] Discrimination against a rest score is the classical item-analysis idea. No psychometric
source was supplied, so it is used as a review heuristic, not as validated psychometrics. Flags prompt
human review and never change content.

## 9. Intervention effectiveness and the human risk map

**Before → Intervention → After → Retention** (`apps/api/src/reporting/behavior.ts`). For each
micro-training: *before* = safe share on the module's skills in the 90 days before completion; *after* =
the next 3 related decisions within 60 days; *retention* = related decisions 60–180 days later. The
comparison group is people who were **offered** the same refresher by a recommendation and did not
complete it within 7 days.

- Why a comparison group: refreshers are offered after a mistake, so everyone offered one tends to improve
  anyway (regression to the mean). Comparing change with change controls for that.
- What it cannot control: completers choose to complete (self-selection). The page and API say so.
- A reading needs at least 10 people **and** the privacy threshold in each group; the retention subgroup
  is suppressed on its own. Readings are "appears helpful", "no observable difference" or "review —
  comparison group did better", at ±15 points. **None is presented as causal.**
- [STANDARD] NIST SP 800-50r1 §2.4.1.1 lists testing before, immediately after and three months after a
  program; §5.2.3.3 recommends a baseline and measurements that attribute change, and notes that other
  organizational changes contribute too. [PRODUCT DECISION] windows and thresholds.

**Human risk map**: Organization → Department → Role, each with safe-decision rate, report rate,
report-after-mistake rate, the three skills with the most unsafe evidence, and up to three **pressure
hotspots** (a pressure under which the group's unsafe rate is at least 15 points above the same group's
other decisions, over at least 10 decisions).

- Every cell needs at least k learners (org setting, default 5); hotspots and skill gaps need k learners
  behind them too.
- **Complementary suppression:** if exactly one department (or one role within a department) is hidden
  while its parent is visible, a second one is hidden so the small group cannot be computed by
  subtraction. Tested.
- Groups are sorted alphabetically; there is no rank, score or league table. No individual is ever shown
  (tested for email and name leakage).
- [STANDARD] NIST §2.4.1.1 lists "performance data by department"; §2.7.2 says no employee should be
  called out. [ENGINEERING] complementary suppression is standard disclosure-control practice, used here in
  its simplest form.

## 10. Thresholds (all [PRODUCT DECISION])

| Area | Value | Where |
|---|---|---|
| Evidence: minimum observations | 3 | `scoring.v2.json` → `evidence.minObservations` |
| Evidence: maximum interval width | 0.5 | `evidence.maxIntervalWidth` |
| Evidence: credible mass | 80% | `evidence.credibleMass` |
| Evidence: stale after | 90 days | `evidence.staleAfterDays` (same as the skill model) |
| Evidence: consistency window | 5 | `evidence.consistencyWindow` |
| Pressure: lookback | 180 days | `context.lookbackDays` |
| Pressure: comparison decisions / gap / unsafe | 3 / 25 pts / 2 | `context.*` |
| High ambiguity | authored ambiguity ≥ 4 | `HIGH_AMBIGUITY_THRESHOLD` |
| Adaptive: recovery candidate bonus | +2 | `adaptive.weights.recoveryStep` |
| Adaptive: intervention window | 30 days | `adaptive.interventionWindowDays` |
| Scenario intelligence | 20 sessions; discrimination 0.1; concentration 80%; similarity 0.7 | `DEFAULT_INTELLIGENCE_POLICY` |
| Group hotspot | ≥ 10 decisions, ≥ 15 pts | `reporting/behavior.ts` |
| Group skill gap | ≥ 10 observations | `reporting/behavior.ts` |
| Intervention windows | 90 d before; next 3 within 60 d; 60–180 d retention; 7 d non-completion | `reporting/behavior.ts` |
| Intervention reading | ≥ max(k, 10) per group; ±15 pts | `reporting/behavior.ts` |

## 11. AI policy

No AI was added. Every number, level, status, pattern, flag and recommendation is computed by
deterministic code from recorded decisions and is reproducible from the event log. Considered and
**deferred**: AI-assisted scenario drafting in the Studio (authors would still review, validators would
still run) and plain-language summaries of already-computed reports. Neither may ever set or change a risk
figure, a skill level or a recommendation.

## 12. Status of each innovation

| Innovation | Implemented | Tested | Validated | Scientifically established |
|---|---|---|---|---|
| Evidence status + credible intervals | Yes | Yes (unit, API, browser) | Quantiles checked against closed forms | The Beta arithmetic is standard; the thresholds are not |
| Decision path + recovery | Yes | Yes (unit, API, browser) | API rates equal independent SQL; rebuild byte-identical | No. The chain is a product construct; its link to real incidents is unmeasured |
| Knowing–doing gap | Yes | Yes | Simulated data only | No |
| Pressure-context profile | Yes | Yes | "Specific" and "general" cases both tested | No |
| Adaptive 2.0 | Yes | Yes (9 unit tests + API) | Fires on the simulated demo (11 recovery-gap and 1 intervention-history recommendations in a fresh seed) | No |
| Scenario intelligence | Yes | Yes | Simulated data only; discrimination on simulated learners means little | Item analysis is an established idea; not validated for these scenarios |
| Intervention effectiveness | Yes | Yes (a constructed case with a known effect) | Recovers the known effect exactly | No. Observational, never causal |
| Human risk map + complementary suppression | Yes | Yes | Suppression cases constructed and verified | Disclosure control is established practice; this is its simplest form |

## 13. What the demo data can and cannot show

The demo organization is **simulated** (`apps/api/src/demo/simulation.ts`). Its learners improve only from
feedback on their own mistakes, and **the simulation contains no training effect at all**. The refresher
table on demo data therefore has nothing real to detect: its readings are noise or small-sample artefacts,
and a module can read "comparison group did better". That is the honest behavior of the method on data
with no effect, not a finding about refreshers. The only evidence that the method can detect an effect is
the constructed API test where the effect is known.

## 14. Limitations and next steps

- Nothing here has been evaluated with real people. There is no evidence that these measures predict
  real-world incidents.
- Recovery is defined through reporting. PWD-001 (recovery by changing passwords) and BEC-002 (no step
  after payment) cannot measure it; this is content backlog.
- Pressure profiles need many decisions; most learners will see "not enough evidence" for most pressures
  for a long time. That is intended.
- Complementary suppression covers one level of subtraction within a single report. Differencing across
  periods, filters, or people moving departments is not prevented.
- The intervention comparison cannot remove self-selection. A randomized rollout (offering a refresher to
  a random half) would; it needs an organizational decision and is not built.
- Next: content for the gaps above, a scenario for the `reward` cue, an opt-in randomized refresher
  evaluation, and screen-reader testing of the new pages.
