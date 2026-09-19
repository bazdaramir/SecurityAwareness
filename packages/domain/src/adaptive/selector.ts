import type { ContextPolicy } from "../behavior/context.js";
import type { RecoveryAnalysis } from "../behavior/path.js";
import type { AdaptiveConfig, SkillLevel } from "../config/config.js";
import type { EvidenceAssessment } from "../evidence/uncertainty.js";
import type { ScenarioMetadata } from "../scenario/difficulty.js";
import type { Classification, SkillEffect } from "../scenario/schema.js";
import { joinNatural, type SkillState } from "../skills/estimator.js";
import type { TaxonomyIndex } from "../taxonomy/taxonomy.js";

/**
 * Adaptive Selector — transparent, ordered, rule-based (docs/ARCHITECTURE.md §H).
 * PRODUCT DECISION: rules R1–R6 and all weights are product design. No AI, no randomness.
 * Every recommendation carries a human-readable explanation and a full rule trace.
 */

export type RuleId =
  | "R1_REMEDIATION_REASSESSMENT"
  | "R2_CUE_COMBINATION_PATTERN"
  | "R3_WEAK_SKILL"
  | "R4_BASELINE_COVERAGE"
  | "R5_RETENTION_CHECK"
  | "R6_STRETCH";

export interface HistoryDecision {
  classification: Classification;
  cues: string[];
  skillEffects: SkillEffect[];
  occurredAt: string;
}

export interface CompletedSessionSummary {
  sessionId: string;
  scenarioKey: string;
  scenarioTitle: string;
  completedAt: string;
  decisions: HistoryDecision[];
  remediationTrainingModuleIds: string[];
  recovery?: RecoveryAnalysis;
}

export interface CandidateScenario {
  scenarioVersionId: string;
  metadata: ScenarioMetadata;
  /** Share of unsafe choices followed by a chance to report (see recoveryCoverage). */
  recoveryCoverage?: number | null;
}

export interface CompletedIntervention {
  moduleId: string;
  completedAt: string;
}

export interface TrainingModuleSummary {
  id: string;
  title: string;
  skills: string[];
  cues: string[];
}

export interface AdaptiveInput {
  asOf: Date;
  config: AdaptiveConfig;
  taxonomy: TaxonomyIndex;
  audienceSegments: readonly string[];
  skillStates: readonly SkillState[];
  history: readonly CompletedSessionSummary[];
  candidates: readonly CandidateScenario[];
  trainingModules: readonly TrainingModuleSummary[];
  interventions?: readonly CompletedIntervention[];
  skillEvidence?: ReadonlyMap<string, EvidenceAssessment>;
  /** When present, R2 only fires for pressure pairs that are harder than the learner's own baseline. */
  contextPolicy?: ContextPolicy;
  reportingSkillId?: string;
}

export interface RuleTraceEntry {
  rule: RuleId;
  matched: boolean;
  detail: string;
}

export interface CandidateScore {
  scenarioKey: string;
  scenarioVersionId: string;
  score: number;
  excluded: string | null;
  factors: Array<{ factor: string; points: number }>;
}

export interface Recommendation {
  scenarioVersionId: string;
  scenarioKey: string;
  scenarioTitle: string;
  primaryRule: RuleId;
  reasonCodes: string[];
  focusSkills: string[];
  focusCues: string[];
  targetChallenge: number;
  trainingModuleId: string | null;
  /** Plain-language answer to "Why did I receive this scenario?" */
  explanation: string;
  reasons: string[];
  ruleTrace: RuleTraceEntry[];
  candidateScores: CandidateScore[];
}

interface Focus {
  rule: RuleId;
  skills: string[];
  cues: string[];
  reason: string;
  triggerScenarioKey: string | null;
  preferredTrainingModuleIds: string[];
  challengeAdjustment: number;
  reasonCodes: string[];
  recoveryGap?: boolean;
}

const DAY_MS = 86_400_000;

export function selectNextScenario(input: AdaptiveInput): Recommendation | null {
  const { config, taxonomy, asOf } = input;
  const eligible = input.candidates.filter((c) => c.metadata.audience.some((a) => input.audienceSegments.includes(a)));
  if (eligible.length === 0) return null;

  const skillName = (id: string) => taxonomy.skills.get(id)?.name ?? id;
  const cueName = (id: string) => taxonomy.cues.get(id)?.name ?? id;
  const states = new Map(input.skillStates.map((s) => [s.skillId, s]));
  const levelOf = (skillId: string): SkillLevel => states.get(skillId)?.level ?? "insufficient_evidence";
  const history = [...input.history].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  const lookbackStart = asOf.getTime() - config.lookbackDays * DAY_MS;
  const recentDecisions = history.flatMap((s) => s.decisions).filter((d) => Date.parse(d.occurredAt) >= lookbackStart);

  const coversSkill = (skills: string[]) => eligible.some((c) => skills.some((s) => c.metadata.targetSkills.includes(s)));
  const coversCues = (cues: string[]) => eligible.some((c) => cues.every((cue) => c.metadata.cues.includes(cue)));

  const trace: RuleTraceEntry[] = [];
  let focus: Focus | null = null;
  const consider = (rule: RuleId, evaluate: () => { focus: Omit<Focus, "rule"> | null; detail: string }) => {
    if (focus) {
      trace.push({ rule, matched: false, detail: "Not evaluated: a higher-priority rule already matched." });
      return;
    }
    const result = evaluate();
    trace.push({ rule, matched: result.focus !== null, detail: result.detail });
    if (result.focus) focus = { rule, ...result.focus };
  };

  // R1 — remediation reassessment after an unsafe decision in the most recent session.
  consider("R1_REMEDIATION_REASSESSMENT", () => {
    const last = history.at(-1);
    if (!last) return { focus: null, detail: "No completed sessions yet." };
    const ageDays = (asOf.getTime() - Date.parse(last.completedAt)) / DAY_MS;
    if (ageDays > config.remediationWindowDays) {
      return { focus: null, detail: `Most recent session was ${Math.floor(ageDays)} days ago (window: ${config.remediationWindowDays} days).` };
    }
    const unsafe = last.decisions.filter((d) => d.classification === "unsafe" || d.classification === "partially_safe");
    if (unsafe.length === 0) return { focus: null, detail: `Most recent session (${last.scenarioKey}) had no unsafe decisions.` };
    // Ties are broken by current weakness, so the most at-risk skill leads the focus.
    const skills = rankByCount(unsafe.flatMap((d) => d.skillEffects.filter((e) => e.delta < 0).map((e) => e.skill)), (skill) => states.get(skill)?.estimate ?? 0.5).slice(0, 3);
    const cues = rankByCount(unsafe.flatMap((d) => d.cues)).slice(0, 2);
    if (!coversSkill(skills)) return { focus: null, detail: `No eligible scenario reassesses ${skills.join(", ")}.` };
    const hadUnsafe = unsafe.some((d) => d.classification === "unsafe");
    // Not reporting after a mistake is its own gap: it is what turns a click into an incident.
    const recovery = last.recovery;
    const reportingSkill = input.reportingSkillId ?? config.reportingSkillId;
    const recoveryGap = recovery?.opportunity === true && recovery.reported === false && reportingSkill !== undefined && coversSkill([reportingSkill]);
    const focusSkills = recoveryGap && !skills.includes(reportingSkill!) ? [...skills.slice(0, 2), reportingSkill!] : skills;
    const recoveryDetail = recovery?.opportunity ? ` After the mistake: ${recovery.reported ? "reported" : "not reported"}${recovery.concealed ? ", kept to themselves" : ""}.` : "";
    return {
      detail: `${last.scenarioKey} had ${unsafe.length} decision(s) that were not fully safe, affecting ${skills.join(", ")}.${recoveryDetail}`,
      focus: {
        skills: focusSkills,
        cues,
        triggerScenarioKey: last.scenarioKey,
        preferredTrainingModuleIds: last.remediationTrainingModuleIds,
        challengeAdjustment: 0,
        recoveryGap,
        reasonCodes: ["recent_unsafe_decision", ...(recoveryGap ? ["recovery_gap"] : []), ...focusSkills.map((s) => `focus_skill:${s}`)],
        reason: `In "${last.scenarioTitle}" ${hadUnsafe ? "one of your decisions put the organization at risk" : "one of your decisions was only partly safe"}. This scenario reassesses ${joinNatural(skills.map((s) => skillName(s).toLowerCase()))} in a different situation.${
          recoveryGap
            ? " After that step there was a chance to report what happened, and it wasn't taken. Reporting quickly is what limits the damage, so this scenario also practises what to do after a mistake."
            : ""
        }`,
      },
    };
  });

  // R2 — repeated unsafe decisions under the same combination of cues.
  consider("R2_CUE_COMBINATION_PATTERN", () => {
    const pairs = new Map<string, { total: number; unsafe: number; skills: string[] }>();
    for (const decision of recentDecisions) {
      if (decision.classification === "neutral") continue;
      const cues = [...new Set(decision.cues)].sort();
      for (let i = 0; i < cues.length; i++) {
        for (let j = i + 1; j < cues.length; j++) {
          const key = `${cues[i]}+${cues[j]}`;
          const entry = pairs.get(key) ?? { total: 0, unsafe: 0, skills: [] };
          entry.total += 1;
          if (decision.classification === "unsafe") {
            entry.unsafe += 1;
            entry.skills.push(...decision.skillEffects.filter((e) => e.delta < 0).map((e) => e.skill));
          }
          pairs.set(key, entry);
        }
      }
    }
    const patterns = [...pairs.entries()]
      .filter(([, v]) => v.unsafe >= config.cuePattern.minUnsafe && v.unsafe / v.total >= config.cuePattern.minUnsafeRate)
      .sort(([ka, a], [kb, b]) => b.unsafe - a.unsafe || b.unsafe / b.total - a.unsafe / a.total || ka.localeCompare(kb));
    const general: string[] = [];
    const policy = input.contextPolicy;
    for (const [key, value] of patterns) {
      const cues = key.split("+");
      if (!coversCues(cues)) continue;
      const without = recentDecisions.filter((d) => d.classification !== "neutral" && !cues.every((c) => d.cues.includes(c)));
      const withoutRate = without.length > 0 ? without.filter((d) => d.classification === "unsafe").length / without.length : null;
      const pairRate = value.unsafe / value.total;
      const comparable = policy !== undefined && withoutRate !== null && without.length >= policy.minComparison;
      // With enough comparison decisions, a pair only counts if it is harder than the learner's own baseline.
      if (comparable && pairRate - withoutRate! < policy!.minGap) {
        general.push(`${key} (${pct(pairRate)} unsafe vs ${pct(withoutRate!)} without it)`);
        continue;
      }
      const skills = rankByCount(value.skills).slice(0, 2);
      const comparison = comparable
        ? ` Without this pair: ${pct(withoutRate!)} unsafe.`
        : ` No baseline comparison yet (${without.length} decision(s) without this pair).`;
      return {
        detail: `Cue pair ${key}: ${value.unsafe} unsafe of ${value.total} decisions in the last ${config.lookbackDays} days.${comparison}`,
        focus: {
          skills,
          cues,
          triggerScenarioKey: null,
          preferredTrainingModuleIds: [],
          challengeAdjustment: 0,
          reasonCodes: ["cue_combination_pattern", ...cues.map((c) => `focus_cue:${c}`)],
          reason: `Your recent unsafe decisions happened mostly when a situation combined ${joinNatural(cues.map((c) => cueName(c).toLowerCase()))} (${value.unsafe} of ${value.total} such decisions). This scenario practices spotting that combination.`,
        },
      };
    }
    return {
      focus: null,
      detail:
        general.length > 0
          ? `Repeated pairs are no harder than the learner's other decisions, so the difficulty is general rather than pressure-specific: ${general.join("; ")}.`
          : patterns.length > 0
            ? "Patterns found but no eligible scenario contains those cues."
            : "No repeated cue-combination pattern detected.",
    };
  });

  // R3 — weakest evidenced skill.
  consider("R3_WEAK_SKILL", () => {
    // With an evidence assessment, rank by the upper credible bound: the skill most certainly weak comes first.
    const upper = (skillId: string, estimate: number) => input.skillEvidence?.get(skillId)?.interval?.[1] ?? estimate;
    const weak = input.skillStates
      .filter((s) => (s.level === "emerging" || s.level === "developing") && s.estimate !== null && coversSkill([s.skillId]))
      .sort((a, b) => upper(a.skillId, a.estimate!) - upper(b.skillId, b.estimate!) || a.estimate! - b.estimate! || a.skillId.localeCompare(b.skillId));
    const target = weak[0];
    if (!target) return { focus: null, detail: "No skill is currently in the emerging or developing band (with an eligible scenario)." };
    const cues = target.explanation.cuesInUnsafe.slice(0, 2).map((c) => c.cue);
    const assessment = input.skillEvidence?.get(target.skillId);
    const evidenceDetail = assessment?.interval ? `, ${assessment.status}, 80% interval ${assessment.interval[0]}-${assessment.interval[1]}` : "";
    return {
      detail: `${target.skillId} is ${target.level} (estimate ${target.estimate}, ${target.evidenceCount} observations${evidenceDetail}).`,
      focus: {
        skills: [target.skillId],
        cues,
        triggerScenarioKey: null,
        preferredTrainingModuleIds: [],
        challengeAdjustment: 0,
        reasonCodes: ["weak_skill", `focus_skill:${target.skillId}`],
        reason: `Your recent scenarios indicate difficulty with ${skillName(target.skillId).toLowerCase()}${cues.length > 0 ? `, especially when ${joinNatural(cues.map((c) => cueName(c).toLowerCase()))} ${cues.length > 1 ? "were" : "was"} involved` : ""}. This scenario focuses on that skill.`,
      },
    };
  });

  // R4 — build a baseline for core skills without enough evidence.
  consider("R4_BASELINE_COVERAGE", () => {
    const core = input.taxonomy.taxonomy.skills.filter((s) => s.core).map((s) => s.id);
    const target = core.find((skillId) => levelOf(skillId) === "insufficient_evidence" && coversSkill([skillId]));
    if (!target) return { focus: null, detail: "All core skills have enough evidence (or no eligible scenario covers the rest)." };
    return {
      detail: `Core skill ${target} has insufficient evidence (${states.get(target)?.evidenceCount ?? 0} observations).`,
      focus: {
        skills: [target],
        cues: [],
        triggerScenarioKey: null,
        preferredTrainingModuleIds: [],
        challengeAdjustment: 0,
        reasonCodes: ["baseline_coverage", `focus_skill:${target}`],
        reason: `We don't have enough evidence about ${skillName(target).toLowerCase()} yet. This scenario helps establish your starting point.`,
      },
    };
  });

  // R5 — retention check for skills that were good but have not been practiced recently.
  consider("R5_RETENTION_CHECK", () => {
    const stale = input.skillStates
      .filter((s) => s.stale && (s.level === "proficient" || s.level === "strong") && coversSkill([s.skillId]))
      .sort((a, b) => (a.lastAssessedAt ?? "").localeCompare(b.lastAssessedAt ?? "") || a.skillId.localeCompare(b.skillId));
    const target = stale[0];
    if (!target) return { focus: null, detail: "No proficient or strong skill is stale." };
    return {
      detail: `${target.skillId} last assessed ${target.lastAssessedAt}.`,
      focus: {
        skills: [target.skillId],
        cues: [],
        triggerScenarioKey: null,
        preferredTrainingModuleIds: [],
        challengeAdjustment: 0,
        reasonCodes: ["retention_check", `focus_skill:${target.skillId}`],
        reason: `You were doing well at ${skillName(target.skillId).toLowerCase()}, but it hasn't been practiced for a while. This scenario checks that the habit has stuck.`,
      },
    };
  });

  // R6 — stretch: everything looks healthy, so raise the challenge on the least-strong skill.
  consider("R6_STRETCH", () => {
    const evidenced = input.skillStates
      .filter((s) => s.estimate !== null && coversSkill([s.skillId]))
      .sort((a, b) => a.estimate! - b.estimate! || a.skillId.localeCompare(b.skillId));
    const target = evidenced[0]?.skillId ?? eligible[0]!.metadata.targetSkills[0]!;
    return {
      detail: `Least-strong evidenced skill: ${target}.`,
      focus: {
        skills: [target],
        cues: [],
        triggerScenarioKey: null,
        preferredTrainingModuleIds: [],
        challengeAdjustment: 1,
        reasonCodes: ["stretch", `focus_skill:${target}`],
        reason: `You've handled recent scenarios safely, so this one raises the challenge for ${skillName(target).toLowerCase()} with subtler warning signs.`,
      },
    };
  });

  const chosen = focus as Focus | null;
  if (!chosen) return null;

  // --- target challenge -----------------------------------------------------------------------
  const focusLevels = chosen.skills.map(levelOf);
  const baseChallenge = focusLevels.length > 0 ? Math.min(...focusLevels.map((l) => config.challengeByLevel[l])) : config.challengeByLevel.insufficient_evidence;
  const relevantSessions = history.filter((s) =>
    chosen.skills.length === 0 ? true : s.decisions.some((d) => d.skillEffects.some((e) => chosen.skills.includes(e.skill))),
  );
  const streak = relevantSessions.slice(-config.streakForStepUp);
  const onStreak = streak.length === config.streakForStepUp && streak.every((s) => s.decisions.every((d) => d.classification !== "unsafe"));
  const stepUp = Math.max(chosen.challengeAdjustment, onStreak && chosen.rule !== "R1_REMEDIATION_REASSESSMENT" ? 1 : 0);

  // Intervention history: a refresher completed shortly before this failure did not (yet) change the
  // behavior, so it is not offered again and the reassessment is scaffolded one level down.
  const lastSession = history.at(-1);
  const ineffectiveModules = new Set<string>();
  if (chosen.rule === "R1_REMEDIATION_REASSESSMENT" && lastSession && config.interventionWindowDays > 0) {
    const failedAt = Date.parse(lastSession.completedAt);
    for (const done of input.interventions ?? []) {
      const at = Date.parse(done.completedAt);
      if (at <= failedAt && failedAt - at <= config.interventionWindowDays * DAY_MS && chosen.preferredTrainingModuleIds.includes(done.moduleId)) {
        ineffectiveModules.add(done.moduleId);
      }
    }
  }
  const scaffold = ineffectiveModules.size > 0 ? -1 : 0;
  const targetChallenge = clamp(baseChallenge + stepUp + scaffold, 1, 5);

  // --- candidate scoring ----------------------------------------------------------------------
  const w = config.weights;
  const lastCompleted = new Map<string, number>();
  const completions = new Map<string, number>();
  for (const s of history) {
    lastCompleted.set(s.scenarioKey, Math.max(lastCompleted.get(s.scenarioKey) ?? 0, Date.parse(s.completedAt)));
    completions.set(s.scenarioKey, (completions.get(s.scenarioKey) ?? 0) + 1);
  }
  const cooldownStart = asOf.getTime() - config.repeatCooldownDays * DAY_MS;

  const scored: CandidateScore[] = eligible.map((candidate) => {
    const m = candidate.metadata;
    const factors: CandidateScore["factors"] = [];
    const skillHits = chosen.skills.filter((s) => m.targetSkills.includes(s)).length;
    if (skillHits > 0) factors.push({ factor: `targets ${skillHits} focus skill(s)`, points: skillHits * w.focusSkill });
    const cueHits = chosen.cues.filter((c) => m.cues.includes(c)).length;
    if (cueHits > 0) factors.push({ factor: `contains ${cueHits} focus cue(s)`, points: cueHits * w.focusCue });
    if (chosen.cues.length > 0 && cueHits === chosen.cues.length) factors.push({ factor: "contains all focus cues", points: w.allFocusCuesBonus });
    const distance = Math.abs(m.challengeLevel - targetChallenge);
    if (distance > 0) factors.push({ factor: `challenge ${m.challengeLevel} vs target ${targetChallenge}`, points: -distance * w.challengeDistance });
    if (!completions.has(m.key)) factors.push({ factor: "not completed before", points: w.neverCompleted });
    if (chosen.triggerScenarioKey === m.key) factors.push({ factor: "same scenario as the one being remediated", points: -w.sameAsTriggerScenario });
    if (chosen.recoveryGap && (candidate.recoveryCoverage ?? 0) > 0 && w.recoveryStep !== 0) {
      factors.push({ factor: "includes a chance to report after a mistake", points: w.recoveryStep });
    }
    const last = lastCompleted.get(m.key);
    const excluded = last !== undefined && last >= cooldownStart ? `completed within the last ${config.repeatCooldownDays} days` : null;
    return {
      scenarioKey: m.key,
      scenarioVersionId: candidate.scenarioVersionId,
      score: factors.reduce((sum, f) => sum + f.points, 0),
      excluded,
      factors,
    };
  });

  const relevance = (c: CandidateScore) => {
    const m = eligible.find((e) => e.scenarioVersionId === c.scenarioVersionId)!.metadata;
    return chosen.skills.some((s) => m.targetSkills.includes(s)) || chosen.cues.some((cue) => m.cues.includes(cue));
  };
  const compare = (a: CandidateScore, b: CandidateScore) => {
    const ma = eligible.find((e) => e.scenarioVersionId === a.scenarioVersionId)!.metadata;
    const mb = eligible.find((e) => e.scenarioVersionId === b.scenarioVersionId)!.metadata;
    return (
      b.score - a.score ||
      (completions.get(a.scenarioKey) ?? 0) - (completions.get(b.scenarioKey) ?? 0) ||
      Math.abs(ma.challengeLevel - targetChallenge) - Math.abs(mb.challengeLevel - targetChallenge) ||
      a.scenarioKey.localeCompare(b.scenarioKey)
    );
  };
  const withinBand = (c: CandidateScore) =>
    Math.abs(eligible.find((e) => e.scenarioVersionId === c.scenarioVersionId)!.metadata.challengeLevel - targetChallenge) <= config.maxChallengeDistance;
  // Progressively relax constraints so there is always a deterministic answer, and record why.
  const tiers: Array<{ filter: (c: CandidateScore) => boolean; note: string | null }> = [
    { filter: (c) => !c.excluded && relevance(c) && withinBand(c), note: null },
    { filter: (c) => !c.excluded && relevance(c), note: `No focused scenario within ±${config.maxChallengeDistance} of the target challenge; selected the closest focused alternative.` },
    { filter: (c) => !c.excluded, note: "No non-repeated scenario matched the focus; selected the best available alternative." },
    { filter: () => true, note: "All eligible scenarios were completed recently; repetition allowed." },
  ];
  const tier = tiers.find((t) => scored.some(t.filter))!;
  const winner = scored.filter(tier.filter).sort(compare)[0]!;
  const winnerMeta = eligible.find((e) => e.scenarioVersionId === winner.scenarioVersionId)!.metadata;
  if (tier.note) trace.push({ rule: chosen.rule, matched: true, detail: tier.note });

  // --- training module --------------------------------------------------------------------------
  let trainingModuleId: string | null = null;
  if (chosen.rule === "R1_REMEDIATION_REASSESSMENT") {
    const known = new Set(input.trainingModules.filter((t) => !ineffectiveModules.has(t.id)).map((t) => t.id));
    if (ineffectiveModules.size > 0) {
      trace.push({
        rule: chosen.rule,
        matched: true,
        detail: `Intervention history: ${[...ineffectiveModules].sort().join(", ")} completed within ${config.interventionWindowDays} days before this failure; not repeated, challenge lowered by 1.`,
      });
    }
    trainingModuleId =
      chosen.preferredTrainingModuleIds.find((id) => known.has(id)) ??
      [...input.trainingModules]
        .filter((t) => known.has(t.id))
        .map((t) => ({ id: t.id, hits: t.skills.filter((s) => chosen.skills.includes(s)).length + t.cues.filter((c) => chosen.cues.includes(c)).length }))
        .filter((t) => t.hits > 0)
        .sort((a, b) => b.hits - a.hits || a.id.localeCompare(b.id))[0]?.id ??
      null;
  }

  // --- explanation --------------------------------------------------------------------------------
  const reasons: string[] = [];
  const strengths = input.skillStates
    .filter((s) => (s.level === "strong" || s.level === "proficient") && !chosen.skills.includes(s.skillId))
    .sort((a, b) => (b.estimate ?? 0) - (a.estimate ?? 0) || a.skillId.localeCompare(b.skillId));
  const strength = strengths[0];
  const lead = strength && chosen.rule !== "R4_BASELINE_COVERAGE" ? `You've recently performed well at ${skillName(strength.skillId).toLowerCase()}. ` : "";
  reasons.push(chosen.reason);
  const challengeReason =
    scaffold < 0
      ? "one level easier, because the recent refresher hasn't made this kind of situation easier yet"
      : stepUp > 0
        ? "a step up, because your recent related scenarios were handled safely"
        : baseChallenge <= 2
        ? "kept approachable while you build this skill"
        : "matched to your current level";
  reasons.push(`Challenge level ${winnerMeta.challengeLevel} of 5 — ${challengeReason}.`);
  if (trainingModuleId) {
    const module = input.trainingModules.find((t) => t.id === trainingModuleId)!;
    reasons.push(`A short refresher, "${module.title}", is suggested before you start.`);
  }

  return {
    scenarioVersionId: winner.scenarioVersionId,
    scenarioKey: winnerMeta.key,
    scenarioTitle: winnerMeta.title,
    primaryRule: chosen.rule,
    reasonCodes: [...chosen.reasonCodes, ...(stepUp > 0 ? ["difficulty_step_up"] : []), ...(scaffold < 0 ? ["intervention_not_yet_effective"] : [])],
    focusSkills: chosen.skills,
    focusCues: chosen.cues,
    targetChallenge,
    trainingModuleId,
    explanation: `${lead}${reasons.join(" ")}`,
    reasons,
    ruleTrace: trace,
    candidateScores: [...scored].sort(compare),
  };
}

function rankByCount(items: readonly string[], tieBreak: (item: string) => number = () => 0): string[] {
  const counts = new Map<string, number>();
  items.forEach((i) => counts.set(i, (counts.get(i) ?? 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || tieBreak(a[0]) - tieBreak(b[0]) || a[0].localeCompare(b[0]))
    .map(([k]) => k);
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
