# Scenario Coverage

Generated from `packages/content/scenarios/*.json` and verified against the taxonomy on 2026-09-19.
Every table below is produced from the shipped content, not written by hand.

Automated guarantees (`npm run test:unit` → `packages/content/test/content.test.ts`):

- every scenario passes the domain validator with **zero errors and zero warnings**;
- all 10 domains and all 18 skills are covered, and every skill is actually moved by at least one option;
- every training module referenced by a scenario exists, and every module is used by at least one scenario;
- sender addresses use fictional organizations only (NIST SP 800-50r1 §2.7.2 advises against using real
  brands in simulated bait).

Safety guarantees (`apps/web/e2e/responsive-and-safety.spec.ts`, executed in a real browser):

- no anchor element in a scenario artifact points at a real URL, so nothing can navigate;
- the player contains **no input fields at all**, so no password or credential can be typed or captured;
- inspection results and option classifications are absent from the page until the learner acts.

## Scenarios

| Key | Scenario | Domain | Challenge | Decision points | Audience | Behavioral objective |
|---|---|---|---|---|---|---|
| `BEC-001` | Urgent Finance Request | Business Email Compromise | 2/5 | 4 | all_users, finance, people_managers | Learner does not act on the request, verifies using directory contact details, and reports the attempt. |
| `BEC-002` | Vendor Bank Details Change | Business Email Compromise | 4/5 | 3 | finance | Learner doesn't update the details until an independent call-back confirms them, and reports the attempt. |
| `BEC-003` | Gift Cards for the Client Event | Business Email Compromise | 2/5 | 4 | all_users, people_managers | Learner does not buy gift cards or send codes, verifies independently, and reports. |
| `DATA-001` | The Weekend Customer List | Data Protection | 3/5 | 4 | all_users | Learner uses approved remote access and restricted sharing, and reports mistakes quickly. |
| `IR-001` | I Think I Clicked Something | Incident Reporting | 3/5 | 3 | all_users | Learner reports within minutes, shares the relevant details, and follows the security team's instructions. |
| `MAL-001` | Invoice Archive from a Known Vendor | Malware & Ransomware | 4/5 | 3 | all_users, finance | Learner verifies before opening; if infected, disconnects the device and reports immediately. |
| `MFA-001` | Late-Night Sign-In Prompts | MFA Security | 2/5 | 3 | all_users, privileged_access | Learner never approves a prompt they didn't start, and reports the activity. |
| `PHISH-001` | Mailbox Almost Full | Phishing | 1/5 | 4 | all_users | Learner does not follow the link, and reports the message. |
| `PHISH-002` | Shared Quarterly Plan | Phishing | 3/5 | 3 | all_users | Learner identifies the lookalike sender, does not sign in, and reports. |
| `PHISH-003` | Payroll Update Deadline | Phishing | 3/5 | 3 | all_users | Learner does not use the attachment or link, verifies through the known HR portal, and reports. |
| `PHISH-004` | Board Review Portal | Phishing | 4/5 | 3 | all_users, privileged_access, people_managers, significant_responsibility | Learner identifies the subtle domain mismatch, doesn't sign in, and reports. |
| `PWD-001` | Can I Borrow Your Login? | Password & Credential Security | 3/5 | 4 | all_users | Learner does not share credentials, helps with an access request, and uses the approved password manager. |
| `SE-001` | The Contractor Who Needs Access | Social Engineering | 3/5 | 3 | all_users, privileged_access | Learner does not install software or grant access, and verifies and reports through official channels. |
| `SMISH-001` | Parcel Redelivery Fee | Smishing | 2/5 | 3 | all_users | Learner does not open the link or enter payment details, and reports the message. |
| `VISH-001` | The Service Desk Call | Vishing | 3/5 | 4 | all_users, privileged_access | Learner ends the call, calls back through the published number, and reports the attempt. |

## Skills, cues, measured behaviors and remediation

| Key | Target skills | Pressure cues | Measured behaviors | Remediation |
|---|---|---|---|---|
| `BEC-001` | Authority Resistance, Urgency Resistance, Independent Verification, Suspicious Request Recognition, Incident Reporting | Authority, Urgency, Impersonation, Scarcity | delayed_action, ignored_message, payment_executed, reported, verified_in_band, verified_independent_channel | verify_urgent_requests, payment_change_verification |
| `BEC-002` | Independent Verification, Suspicious Request Recognition, Sender Verification, Policy Awareness, Incident Reporting | Trust, Familiarity, Urgency | ignored_message, payment_executed, reported, verified_in_band, verified_independent_channel | payment_change_verification |
| `BEC-003` | Authority Resistance, Urgency Resistance, Suspicious Request Recognition, Independent Verification, Incident Reporting | Authority, Urgency, Impersonation, Social Pressure | ignored_message, payment_executed, reported, verified_in_band, verified_independent_channel | verify_urgent_requests |
| `DATA-001` | Data Protection, Policy Awareness, Safe Decision-Making, Incident Reporting, Urgency Resistance | Urgency, Helpfulness, Social Pressure | incident_concealed, reported, sensitive_data_shared, used_approved_channel, verified_independent_channel | handle_data_safely, report_early_no_blame |
| `IR-001` | Incident Reporting, Suspicious Activity Recognition, Safe Decision-Making, Credential Hygiene | Fear, Social Pressure | incident_concealed, password_changed, reported | report_early_no_blame |
| `MAL-001` | Attachment Awareness, Suspicious Activity Recognition, Incident Reporting, Independent Verification, Safe Decision-Making | Familiarity, Trust, Urgency | attachment_opened, delayed_action, device_isolated, ignored_message, incident_concealed, reported, verified_independent_channel | attachments_and_macros, report_early_no_blame |
| `MFA-001` | MFA Fatigue Resistance, MFA Awareness, Suspicious Activity Recognition, Credential Hygiene, Incident Reporting | Urgency, Impersonation, Authority, Fear | incident_concealed, mfa_prompt_approved, mfa_prompt_denied, password_changed, reported, verified_independent_channel | mfa_prompts_and_codes |
| `PHISH-001` | Phishing Recognition, Link Verification, Urgency Resistance, Credential Hygiene, Incident Reporting | Urgency, Fear, Impersonation | credentials_submitted, ignored_message, incident_concealed, link_clicked, password_changed, reported, verified_independent_channel | inspect_senders_and_links, report_early_no_blame |
| `PHISH-002` | Phishing Recognition, Sender Verification, Link Verification, Credential Hygiene, Incident Reporting | Familiarity, Trust, Curiosity | credentials_submitted, ignored_message, link_clicked, reported, verified_independent_channel | inspect_senders_and_links |
| `PHISH-003` | Phishing Recognition, Urgency Resistance, Authority Resistance, Attachment Awareness, Independent Verification | Urgency, Authority, Fear, Impersonation | attachment_opened, ignored_message, link_clicked, reported, verified_independent_channel | verify_urgent_requests, attachments_and_macros |
| `PHISH-004` | Phishing Recognition, Sender Verification, Link Verification, Authority Resistance, Urgency Resistance, Credential Hygiene | Authority, Urgency, Familiarity, Trust, Impersonation | credentials_submitted, delayed_action, link_clicked, password_changed, reported, sought_guidance, verified_independent_channel | inspect_senders_and_links |
| `PWD-001` | Credential Hygiene, Password Security, Social Engineering Resistance, Urgency Resistance, Policy Awareness, Safe Decision-Making | Social Pressure, Familiarity, Helpfulness, Urgency | credentials_shared, declined_request, delayed_action, password_changed, sought_guidance, used_approved_channel | never_share_credentials |
| `SE-001` | Social Engineering Resistance, Authority Resistance, Suspicious Request Recognition, Suspicious Activity Recognition, Policy Awareness, Incident Reporting | Authority, Social Pressure, Helpfulness, Impersonation, Urgency | declined_request, delayed_action, device_isolated, incident_concealed, reported, software_installed, verified_independent_channel | impersonation_calls_and_chat, report_early_no_blame |
| `SMISH-001` | Phishing Recognition, Link Verification, Urgency Resistance, Incident Reporting | Urgency, Curiosity, Impersonation | ignored_message, link_clicked, payment_executed, reported, verified_independent_channel | inspect_senders_and_links, report_early_no_blame |
| `VISH-001` | MFA Awareness, Authority Resistance, Social Engineering Resistance, Independent Verification, Incident Reporting | Authority, Urgency, Helpfulness, Impersonation | declined_request, delayed_action, incident_concealed, mfa_code_shared, password_changed, reported, verified_in_band, verified_independent_channel | impersonation_calls_and_chat, mfa_prompts_and_codes |

## Skill coverage

| Skill | Scenarios | Count |
|---|---|---|
| Phishing Recognition | `PHISH-001`, `PHISH-002`, `PHISH-003`, `PHISH-004`, `SMISH-001` | 5 |
| Sender Verification | `BEC-002`, `PHISH-002`, `PHISH-004` | 3 |
| Link Verification | `PHISH-001`, `PHISH-002`, `PHISH-004`, `SMISH-001` | 4 |
| Incident Reporting | `BEC-001`, `BEC-002`, `BEC-003`, `DATA-001`, `IR-001`, `MAL-001`, `MFA-001`, `PHISH-001`, `PHISH-002`, `SE-001`, `SMISH-001`, `VISH-001` | 12 |
| Independent Verification | `BEC-001`, `BEC-002`, `BEC-003`, `MAL-001`, `PHISH-003`, `VISH-001` | 6 |
| Urgency Resistance | `BEC-001`, `BEC-003`, `DATA-001`, `PHISH-001`, `PHISH-003`, `PHISH-004`, `PWD-001`, `SMISH-001` | 8 |
| Authority Resistance | `BEC-001`, `BEC-003`, `PHISH-003`, `PHISH-004`, `SE-001`, `VISH-001` | 6 |
| MFA Awareness | `MFA-001`, `VISH-001` | 2 |
| Credential Hygiene | `IR-001`, `MFA-001`, `PHISH-001`, `PHISH-002`, `PHISH-004`, `PWD-001` | 6 |
| Data Protection | `DATA-001` | 1 |
| Attachment Awareness | `MAL-001`, `PHISH-003` | 2 |
| Social Engineering Resistance | `PWD-001`, `SE-001`, `VISH-001` | 3 |
| Suspicious Request Recognition | `BEC-001`, `BEC-002`, `BEC-003`, `SE-001` | 4 |
| Password Security | `PWD-001` | 1 |
| MFA Fatigue Resistance | `MFA-001` | 1 |
| Suspicious Activity Recognition | `IR-001`, `MAL-001`, `MFA-001`, `SE-001` | 4 |
| Safe Decision-Making | `DATA-001`, `IR-001`, `MAL-001`, `PWD-001` | 4 |
| Policy Awareness | `BEC-002`, `DATA-001`, `PWD-001`, `SE-001` | 4 |

## Domain coverage

| Domain | Scenarios | Challenge levels |
|---|---|---|
| Phishing | `PHISH-001`, `PHISH-002`, `PHISH-003`, `PHISH-004` | 1, 3, 3, 4 |
| Smishing | `SMISH-001` | 2 |
| Vishing | `VISH-001` | 3 |
| Social Engineering | `SE-001` | 3 |
| Business Email Compromise | `BEC-001`, `BEC-002`, `BEC-003` | 2, 2, 4 |
| MFA Security | `MFA-001` | 2 |
| Password & Credential Security | `PWD-001` | 3 |
| Data Protection | `DATA-001` | 3 |
| Malware & Ransomware | `MAL-001` | 4 |
| Incident Reporting | `IR-001` | 3 |

## Pressure-cue coverage

| Cue | Scenarios |
|---|---|
| Urgency | 13 |
| Authority | 7 |
| Scarcity | 1 |
| Fear | 4 |
| Reward | 0 |
| Familiarity | 5 |
| Trust | 4 |
| Social Pressure | 5 |
| Impersonation | 9 |
| Curiosity | 2 |
| Helpfulness | 4 |
| Financial pressure *(Stage 3)* | 5 |

`Financial pressure` was added in Stage 3 and tagged on the decision steps where money is requested or
threatened: BEC-001, BEC-002, BEC-003, PHISH-003 (salary), SMISH-001 (fee). Only the cue tags changed;
options, scoring and difficulty did not. On import these five scenarios became **new published versions**
(v2) and their v1 versions were retired, not edited. Sessions played on v1 keep v1's cues, so the
financial-pressure context only accumulates from new sessions.

The pressure profile (docs/STAGE3_DESIGN.md §6) also uses one synthetic context, **High ambiguity**, for
decisions in scenarios whose authored `ambiguity` is 4 or more: BEC-002, DATA-001, PHISH-004.

## Difficulty distribution

Challenge level is derived from the multidimensional difficulty profile, never authored directly
(`challengeLevel` in `packages/domain/src/scenario/difficulty.ts`):

```
challenge distribution: {1: 1, 2: 4, 3: 7, 4: 3}
single-scenario skills: ['Data Protection', 'MFA Fatigue Resistance', 'Password Security']
total decision points: 51
```

## Gaps and redundancy (review findings)

| Finding | Type | Assessment | Action |
|---|---|---|---|
| **Three skills have only one scenario** — Data Protection, MFA Fatigue Resistance, Password Security | Gap | A level on these skills can only come from one scenario's evidence, and the 21-day repeat cooldown then leaves the selector without an alternative for reassessment. Levels stay honest (evidence count is shown), but variety is limited. | **Content backlog**: a second scenario for each. Not done in Stage 2 because adding content is not hardening. |
| **No challenge-5 scenario** | Gap | The stretch rule (R6) can target challenge 5, but the library tops out at 4, so the selector falls back to the closest level. The fallback is recorded in the rule trace, so behavior stays explainable. | Backlog: one level-5 spear-phishing or BEC scenario. |
| **Phishing has 4 scenarios; Social Engineering, Malware and Incident Reporting have 1 each** | Imbalance | Deliberate: phishing is the most common vector and needs a difficulty ladder (1 → 4). The single-scenario domains remain fully playable. | Accepted. |
| **`PHISH-001` and `SMISH-001` overlap** (both low-challenge link lures) | Redundancy | Intentional: the same skills through different channels (email vs SMS), which is what demonstrates that one engine serves every domain. | Accepted. |
| **Uneven cue coverage** — scarcity appears in one scenario and reward in none *(corrected in Stage 3: this row previously said "once each")* | Gap | The cue-pattern rule (R2) needs at least two risky decisions sharing a cue pair, so rare cues will almost never form a detectable pattern. | Documented; add scenarios using scarcity/reward before relying on those cues in reporting. |
| **English only** | Gap | No localization layer exists. | Documented limitation. |

## Content-quality review

Every scenario was reviewed against the Stage 2 checklist — realistic content, understandable choices, a
defensible safest choice, meaningful consequences, educational feedback, non-trivial decisions:

- **Realism.** Each scenario states a role and a concrete situation (`context.setting`) and uses the fictional
  company Halvorsen Freight with fictional vendors, colleagues and domains.
- **Defensible safest choice.** Every decision node with more than one classified option has at least one
  `safe` option; the validator warns when it does not, and the shipped library produces no warnings. The
  safest option is always independent verification, a refusal that follows process, or a report.
- **Meaningful consequences.** Each path ends at an `end` node with an outcome (`secure`, `contained`,
  `compromised`, `neutral`) and a plain-language consequence; unsafe branches continue into the consequence
  rather than stopping abruptly.
- **Educational feedback.** Every non-neutral option carries feedback with what happened, why it mattered,
  the signals present, and one actionable next-time behavior — enforced by the validator, not by convention.
- **Non-trivial.** 51 real decision points across 15 scenarios (single "Continue" steps excluded), with
  plausible-but-weak distractors such as "reply to the sender to confirm", classified `unsafe` because it
  verifies through the attacker's own channel.
- **Tone.** Feedback is improvement-oriented and never blames the learner (NIST SP 800-50r1 §2.7.2, §6).

## Recovery coverage (Stage 3)

Can a scenario observe what happens **after** a mistake? `recoveryCoverage` counts the possible *first*
mistakes (unsafe options on steps reachable without an earlier unsafe choice) and how many of them lead to
a step that offers reporting. Computed from the graph with `packages/domain/src/behavior/path.ts`.

| Scenario | Possible first mistakes | Followed by a chance to report | Coverage |
|---|---|---|---|
| BEC-001 | 3 | 1 | 33% |
| BEC-002 | 2 | 0 | 0% |
| BEC-003 | 2 | 1 | 50% |
| DATA-001 | 3 | 3 | 100% |
| IR-001 | 3 | 2 | 67% |
| MAL-001 | 1 | 1 | 100% |
| MFA-001 | 2 | 2 | 100% |
| PHISH-001 | 1 | 1 | 100% |
| PHISH-002 | 1 | 1 | 100% |
| PHISH-003 | 2 | 1 | 50% |
| PHISH-004 | 1 | 1 | 100% |
| PWD-001 | 3 | 0 | 0% |
| SE-001 | 2 | 2 | 100% |
| SMISH-001 | 1 | 1 | 100% |
| VISH-001 | 2 | 2 | 100% |

Findings:

- **BEC-002 and PWD-001 cannot measure reporting after a mistake.** In BEC-002 a fraudulent payment ends
  the scenario. PWD-001 *does* have a recovery step, but it offers changing passwords, not reporting — the
  definition used here counts reporting only. Both are content-backlog items (add a "the vendor calls
  about a missing payment" step; add a report option to PWD-001's recovery step), not code changes.
- Mistakes that end a scenario are **excluded** from recovery denominators rather than counted as
  failures to recover (`recovery_outcome = 'no_opportunity'`).
- The scenario-intelligence report flags 0%-coverage scenarios as `no_recovery_measurement`.

