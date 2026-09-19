import { allOptions, longestDecisionPath } from "./graph.js";
import type { DifficultyProfile, ScenarioDefinition } from "./schema.js";

/**
 * Multidimensional difficulty (docs/ARCHITECTURE.md §H.3).
 * PRODUCT DECISION: the dimensions and the challengeLevel formula are product design, not a standard.
 */

export const DIFFICULTY_DIMENSIONS = [
  "cueSubtlety",
  "contextRealism",
  "ambiguity",
  "urgencyPressure",
  "authorityPressure",
  "socialPressure",
  "technicalComplexity",
] as const satisfies ReadonlyArray<keyof DifficultyProfile>;

export const DIFFICULTY_LABELS: Record<keyof DifficultyProfile, string> = {
  cueSubtlety: "How hidden the warning signs are",
  contextRealism: "How closely it resembles normal work communication",
  ambiguity: "Competing legitimate signals",
  urgencyPressure: "Time pressure",
  authorityPressure: "Authority pressure",
  socialPressure: "Social pressure",
  technicalComplexity: "Technical complexity",
};

export function psychologicalPressure(profile: DifficultyProfile): number {
  return Math.max(profile.urgencyPressure, profile.authorityPressure, profile.socialPressure);
}

export function challengeLevel(profile: DifficultyProfile): number {
  const mean =
    (profile.cueSubtlety +
      profile.contextRealism +
      profile.ambiguity +
      psychologicalPressure(profile) +
      profile.technicalComplexity) /
    5;
  return Math.min(5, Math.max(1, Math.round(mean)));
}

export interface ScenarioMetadata {
  key: string;
  title: string;
  domain: string;
  audience: string[];
  targetSkills: string[];
  cues: string[];
  difficulty: DifficultyProfile;
  challengeLevel: number;
  decisionPoints: number;
  /** Behaviors the learner *could* exhibit — the denominator for opportunity-based metrics. */
  measurableBehaviors: string[];
  estimatedMinutes: number;
}

export function deriveScenarioMetadata(definition: ScenarioDefinition): ScenarioMetadata {
  const behaviors = new Set<string>();
  const cues = new Set<string>(definition.cues);
  for (const node of definition.nodes) if (node.kind === "decision") node.cues.forEach((c) => cues.add(c));
  for (const { option } of allOptions(definition)) option.behaviors.forEach((b) => behaviors.add(b));
  return {
    key: definition.key,
    title: definition.title,
    domain: definition.domain,
    audience: [...definition.audience],
    targetSkills: [...definition.targetSkills],
    cues: [...cues].sort(),
    difficulty: definition.difficulty,
    challengeLevel: challengeLevel(definition.difficulty),
    decisionPoints: longestDecisionPath(definition),
    measurableBehaviors: [...behaviors].sort(),
    estimatedMinutes: definition.estimatedMinutes,
  };
}
