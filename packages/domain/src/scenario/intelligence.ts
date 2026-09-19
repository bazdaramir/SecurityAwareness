/**
 * Scenario intelligence (docs/STAGE3_DESIGN.md §8). Measures scenarios as measurement instruments:
 * does a scenario separate people who usually decide safely from people who usually don't, where do its
 * failures concentrate, and does it duplicate another scenario? Discrimination is the classical
 * item-analysis idea (point-biserial correlation with a rest score) [INFERENCE: applied here to
 * simulated decisions]. Flags are prompts for human review, never automatic changes.
 */

export interface ScenarioSessionObservation {
  firstDecisionSafe: boolean;
  /** The same learner's safe-decision share in *other* scenarios (null when they have none). */
  restScore: number | null;
}

export interface ScenarioProfileInput {
  key: string;
  title: string;
  domain: string;
  challengeLevel: number;
  targetSkills: readonly string[];
  cues: readonly string[];
  recoveryCoverage: number | null;
  sessions: readonly ScenarioSessionObservation[];
  unsafeChoices: ReadonlyArray<{ optionId: string; label: string; count: number }>;
}

export interface IntelligencePolicy {
  minSessions: number;
  lowDiscrimination: number;
  concentratedFailureShare: number;
  redundancySimilarity: number;
}

export const DEFAULT_INTELLIGENCE_POLICY: IntelligencePolicy = {
  minSessions: 20,
  lowDiscrimination: 0.1,
  concentratedFailureShare: 0.8,
  redundancySimilarity: 0.7,
};

export type IntelligenceFlag =
  | "insufficient_data"
  | "negative_discrimination"
  | "low_discrimination"
  | "concentrated_failure"
  | "possibly_redundant"
  | "no_recovery_measurement";

export interface ScenarioIntelligence {
  key: string;
  title: string;
  sessions: number;
  observedDifficulty: number | null;
  discrimination: number | null;
  discriminationSessions: number;
  failureConcentration: { optionId: string; label: string; share: number; unsafeChoices: number } | null;
  mostSimilar: { key: string; similarity: number } | null;
  recoveryCoverage: number | null;
  flags: IntelligenceFlag[];
}

export function scenarioIntelligence(inputs: readonly ScenarioProfileInput[], policy: IntelligencePolicy = DEFAULT_INTELLIGENCE_POLICY): ScenarioIntelligence[] {
  return inputs.map((scenario) => {
    const n = scenario.sessions.length;
    const firstSafe = scenario.sessions.filter((s) => s.firstDecisionSafe).length;
    const paired = scenario.sessions.filter((s) => s.restScore !== null);
    const discrimination = paired.length >= policy.minSessions ? pointBiserial(paired.map((s) => [s.firstDecisionSafe, s.restScore!])) : null;

    const unsafeTotal = scenario.unsafeChoices.reduce((sum, c) => sum + c.count, 0);
    const top = [...scenario.unsafeChoices].sort((a, b) => b.count - a.count || a.optionId.localeCompare(b.optionId))[0];
    const failureConcentration = top && unsafeTotal > 0 ? { optionId: top.optionId, label: top.label, share: round(top.count / unsafeTotal), unsafeChoices: unsafeTotal } : null;

    const mostSimilar = inputs
      .filter((other) => other.key !== scenario.key && Math.abs(other.challengeLevel - scenario.challengeLevel) <= 1)
      .map((other) => ({ key: other.key, similarity: round(jaccard(features(scenario), features(other))) }))
      .sort((a, b) => b.similarity - a.similarity || a.key.localeCompare(b.key))[0] ?? null;

    const flags: IntelligenceFlag[] = [];
    if (n < policy.minSessions) flags.push("insufficient_data");
    if (discrimination !== null && discrimination < 0) flags.push("negative_discrimination");
    else if (discrimination !== null && discrimination < policy.lowDiscrimination) flags.push("low_discrimination");
    if (n >= policy.minSessions && failureConcentration && scenario.unsafeChoices.length > 1 && failureConcentration.share >= policy.concentratedFailureShare) {
      flags.push("concentrated_failure");
    }
    if (mostSimilar && mostSimilar.similarity >= policy.redundancySimilarity) flags.push("possibly_redundant");
    if (scenario.recoveryCoverage === 0) flags.push("no_recovery_measurement");

    return {
      key: scenario.key,
      title: scenario.title,
      sessions: n,
      observedDifficulty: n > 0 ? round(1 - firstSafe / n) : null,
      discrimination,
      discriminationSessions: paired.length,
      failureConcentration,
      mostSimilar,
      recoveryCoverage: scenario.recoveryCoverage,
      flags,
    };
  });
}

/** Which pressures the library can exercise, and how many scenarios exercise each one. */
export function pressureCoverage(scenarios: ReadonlyArray<{ key: string; cues: readonly string[] }>, cueIds: readonly string[]): Array<{ cue: string; scenarios: string[] }> {
  return cueIds.map((cue) => ({ cue, scenarios: scenarios.filter((s) => s.cues.includes(cue)).map((s) => s.key).sort() }));
}

export function pointBiserial(pairs: ReadonlyArray<readonly [boolean, number]>): number | null {
  const n = pairs.length;
  if (n < 2) return null;
  const xs: number[] = pairs.map(([b]) => (b ? 1 : 0));
  const ys = pairs.map(([, y]) => y);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (xs[i]! - mx) * (ys[i]! - my);
    vx += (xs[i]! - mx) ** 2;
    vy += (ys[i]! - my) ** 2;
  }
  if (vx === 0 || vy === 0) return null;
  return round(cov / Math.sqrt(vx * vy));
}

function features(s: ScenarioProfileInput): Set<string> {
  return new Set([`domain:${s.domain}`, ...s.targetSkills.map((k) => `skill:${k}`), ...s.cues.map((c) => `cue:${c}`)]);
}

function jaccard(a: Set<string>, b: Set<string>): number {
  const intersection = [...a].filter((x) => b.has(x)).length;
  return intersection / (a.size + b.size - intersection);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export const INTELLIGENCE_FLAG_LABELS: Record<IntelligenceFlag, string> = {
  insufficient_data: "Too few sessions to judge",
  negative_discrimination: "People who usually decide safely fail this more often — review for ambiguity or a misleading 'correct' answer",
  low_discrimination: "Barely separates safer from less safe decision-makers — may add little information",
  concentrated_failure: "Almost all unsafe choices are the same option — a clear teaching target, or a give-away distractor",
  possibly_redundant: "Very similar to another scenario at a similar challenge level",
  no_recovery_measurement: "Unsafe choices end the scenario — it cannot measure reporting after a mistake",
};
