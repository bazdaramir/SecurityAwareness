import type { SkillLevel, SkillModelConfig } from "../config/config.js";
import { assessEvidence, type EvidenceAssessment, type EvidencePolicy } from "../evidence/uncertainty.js";

/**
 * Skill model (docs/ARCHITECTURE.md §F, §G.2).
 * Recency-weighted Beta-Bernoulli estimate of the propensity to act safely for one skill.
 * PRODUCT DECISION: chosen for transparency and small-sample robustness, not mandated by any source.
 */

export interface EvidenceItem {
  skillId: string;
  delta: number;
  occurredAt: string;
  cues: string[];
  /** Stable ordering tie-breaker for evidence with identical timestamps. */
  order?: number;
  scenarioKey?: string;
}

export type Confidence = "low" | "medium" | "high";
export type Trend = "improving" | "stable" | "declining" | "insufficient_evidence";

export interface SkillExplanation {
  observations: number;
  safeObservations: number;
  unsafeObservations: number;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  /** Cues most often present when this skill had negative evidence (a performance pattern, not a diagnosis). */
  cuesInUnsafe: Array<{ cue: string; count: number }>;
}

export interface SkillState {
  skillId: string;
  level: SkillLevel;
  estimate: number | null;
  confidence: Confidence;
  evidenceCount: number;
  weightedEvidence: number;
  recentSuccessRate: number | null;
  recentFailureRate: number | null;
  lastAssessedAt: string | null;
  trend: Trend;
  stale: boolean;
  explanation: SkillExplanation;
}

const DAY_MS = 86_400_000;

export function sortEvidence<T extends EvidenceItem>(evidence: readonly T[]): T[] {
  return [...evidence].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || (a.order ?? 0) - (b.order ?? 0));
}

interface Posterior {
  estimate: number;
  weighted: number;
  alpha: number;
  beta: number;
}

function posterior(evidence: readonly EvidenceItem[], asOf: Date, config: SkillModelConfig): Posterior {
  let alpha = 0;
  let beta = 0;
  for (const item of evidence) {
    const ageDays = Math.max(0, (asOf.getTime() - Date.parse(item.occurredAt)) / DAY_MS);
    const weight = Math.pow(0.5, ageDays / config.recencyHalfLifeDays) * Math.min(Math.abs(item.delta), config.maxAbsDelta);
    if (item.delta > 0) alpha += weight;
    else beta += weight;
  }
  return {
    estimate: (alpha + config.priorSuccess) / (alpha + beta + config.priorSuccess + config.priorFailure),
    weighted: alpha + beta,
    alpha: alpha + config.priorSuccess,
    beta: beta + config.priorFailure,
  };
}

/** Evidence status and credible interval for one skill, from the same recency-weighted posterior as the level. */
export function assessSkillEvidence(
  skillId: string,
  allEvidence: readonly EvidenceItem[],
  asOf: Date,
  config: SkillModelConfig,
  policy: EvidencePolicy,
): EvidenceAssessment {
  const evidence = sortEvidence(allEvidence.filter((e) => e.skillId === skillId && Date.parse(e.occurredAt) <= asOf.getTime()));
  const observations = evidence.map((e) => ({ safe: e.delta > 0, occurredAt: e.occurredAt }));
  return assessEvidence(observations, evidence.length > 0 ? posterior(evidence, asOf, config) : null, asOf, policy);
}

export function levelForEstimate(estimate: number, config: SkillModelConfig): Exclude<SkillLevel, "insufficient_evidence"> {
  const b = config.bandUpperBounds;
  if (estimate < b.emerging) return "emerging";
  if (estimate < b.developing) return "developing";
  if (estimate < b.proficient) return "proficient";
  return "strong";
}

export function computeSkillState(skillId: string, allEvidence: readonly EvidenceItem[], asOf: Date, config: SkillModelConfig): SkillState {
  const evidence = sortEvidence(allEvidence.filter((e) => e.skillId === skillId && Date.parse(e.occurredAt) <= asOf.getTime()));
  const evidenceCount = evidence.length;
  const last = evidence.at(-1);

  const cueCounts = new Map<string, number>();
  for (const item of evidence) if (item.delta < 0) item.cues.forEach((c) => cueCounts.set(c, (cueCounts.get(c) ?? 0) + 1));
  const explanation: SkillExplanation = {
    observations: evidenceCount,
    safeObservations: evidence.filter((e) => e.delta > 0).length,
    unsafeObservations: evidence.filter((e) => e.delta < 0).length,
    firstObservedAt: evidence[0]?.occurredAt ?? null,
    lastObservedAt: last?.occurredAt ?? null,
    cuesInUnsafe: [...cueCounts.entries()]
      .map(([cue, count]) => ({ cue, count }))
      .sort((a, b) => b.count - a.count || a.cue.localeCompare(b.cue))
      .slice(0, 3),
  };

  if (evidenceCount === 0) {
    return {
      skillId,
      level: "insufficient_evidence",
      estimate: null,
      confidence: "low",
      evidenceCount: 0,
      weightedEvidence: 0,
      recentSuccessRate: null,
      recentFailureRate: null,
      lastAssessedAt: null,
      trend: "insufficient_evidence",
      stale: false,
      explanation,
    };
  }

  const { estimate, weighted } = posterior(evidence, asOf, config);
  const recent = evidence.slice(-config.recentWindow);
  const recentSuccessRate = round(recent.filter((e) => e.delta > 0).length / recent.length);

  let trend: Trend = "insufficient_evidence";
  const earlier = evidence.slice(0, Math.max(0, evidenceCount - config.trendWindow));
  if (earlier.length >= config.minEvidenceForLevel) {
    const diff = estimate - posterior(earlier, asOf, config).estimate;
    trend = diff >= config.trendThreshold ? "improving" : diff <= -config.trendThreshold ? "declining" : "stable";
  }

  return {
    skillId,
    level: evidenceCount < config.minEvidenceForLevel ? "insufficient_evidence" : levelForEstimate(estimate, config),
    estimate: round(estimate),
    confidence: weighted >= config.confidenceThresholds.high ? "high" : weighted >= config.confidenceThresholds.medium ? "medium" : "low",
    evidenceCount,
    weightedEvidence: round(weighted),
    recentSuccessRate,
    recentFailureRate: round(1 - recentSuccessRate),
    lastAssessedAt: last!.occurredAt,
    trend,
    stale: asOf.getTime() - Date.parse(last!.occurredAt) > config.staleAfterDays * DAY_MS,
    explanation,
  };
}

export function computeSkillStates(skillIds: readonly string[], evidence: readonly EvidenceItem[], asOf: Date, config: SkillModelConfig): SkillState[] {
  return skillIds.map((skillId) => computeSkillState(skillId, evidence, asOf, config));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export const LEVEL_LABELS: Record<SkillLevel, string> = {
  insufficient_evidence: "Not enough evidence yet",
  emerging: "Emerging",
  developing: "Developing",
  proficient: "Proficient",
  strong: "Strong",
};

export const TREND_LABELS: Record<Trend, string> = {
  improving: "Improving",
  stable: "Stable",
  declining: "Needs attention",
  insufficient_evidence: "Too early to tell",
};

/** Learner-facing, plain-language explanation of why the platform believes what it does about a skill. */
export function describeSkillState(state: SkillState, names: { skill: string; cue: (id: string) => string }, asOf: Date): string {
  const e = state.explanation;
  if (e.observations === 0) return `No scenarios have exercised ${names.skill.toLowerCase()} yet.`;
  const days = e.firstObservedAt ? Math.max(1, Math.round((asOf.getTime() - Date.parse(e.firstObservedAt)) / DAY_MS)) : 0;
  const parts = [
    `Based on ${e.observations} observed decision${e.observations === 1 ? "" : "s"} over ${days} day${days === 1 ? "" : "s"}: ${e.safeObservations} safe, ${e.unsafeObservations} unsafe.`,
  ];
  if (state.level === "insufficient_evidence") parts.push("A few more scenarios are needed before a level is shown.");
  if (e.unsafeObservations > 0 && e.cuesInUnsafe.length > 0) {
    parts.push(`Unsafe decisions most often involved ${joinNatural(e.cuesInUnsafe.slice(0, 2).map((c) => names.cue(c.cue).toLowerCase()))}.`);
  }
  if (state.trend === "improving") parts.push("Your recent decisions show improvement.");
  if (state.trend === "declining") parts.push("Recent decisions were less safe than earlier ones.");
  if (state.stale) parts.push("It has been a while since this was last practiced.");
  return parts.join(" ");
}

export function joinNatural(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
