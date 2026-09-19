import { z } from "zod";
import type { Classification } from "../scenario/schema.js";
import { assessEvidence, type EvidenceAssessment, type EvidencePolicy } from "../evidence/uncertainty.js";

/**
 * Pressure-context profile (docs/STAGE3_DESIGN.md §6): how often decisions were unsafe when a pressure
 * (or a pair of pressures) was present, compared with the same person's decisions without it.
 * A comparison with the person's own baseline separates "harder under authority + urgency" from
 * "generally still learning". PRODUCT DECISION: thresholds; a performance pattern, not a diagnosis.
 */

export const ContextPolicySchema = z.object({
  lookbackDays: z.number().int().positive(),
  minComparison: z.number().int().min(1),
  minGap: z.number().gt(0).max(1),
  minUnsafe: z.number().int().min(1),
});
export type ContextPolicy = z.infer<typeof ContextPolicySchema>;

export const DEFAULT_CONTEXT_POLICY: ContextPolicy = { lookbackDays: 180, minComparison: 3, minGap: 0.25, minUnsafe: 2 };

export interface ContextDecision {
  classification: Classification;
  contexts: readonly string[];
  occurredAt: string;
}

export type ContextPattern = "harder_under_pressure" | "no_clear_difference" | "stronger_under_pressure" | "insufficient_evidence";

export interface ContextEntry {
  contexts: string[];
  decisions: number;
  unsafe: number;
  unsafeRate: number | null;
  comparison: { decisions: number; unsafeRate: number | null };
  /** Unsafe rate under this context minus the unsafe rate without it (positive = harder). */
  gap: number | null;
  pattern: ContextPattern;
  evidence: EvidenceAssessment;
}

export interface ContextProfile {
  baseline: { decisions: number; unsafeRate: number | null };
  single: ContextEntry[];
  pairs: ContextEntry[];
  /** Observed, context-specific weaknesses, strongest first. */
  weaknesses: ContextEntry[];
}

const DAY_MS = 86_400_000;

export function contextProfile(
  allDecisions: readonly ContextDecision[],
  asOf: Date,
  policy: ContextPolicy,
  evidencePolicy: EvidencePolicy,
): ContextProfile {
  const start = asOf.getTime() - policy.lookbackDays * DAY_MS;
  const decisions = allDecisions.filter(
    (d) => d.classification !== "neutral" && Date.parse(d.occurredAt) >= start && Date.parse(d.occurredAt) <= asOf.getTime(),
  );
  const unsafeCount = (list: readonly ContextDecision[]) => list.filter((d) => d.classification === "unsafe").length;

  const keys = new Map<string, string[]>();
  for (const d of decisions) {
    const contexts = [...new Set(d.contexts)].sort();
    for (let i = 0; i < contexts.length; i++) {
      keys.set(contexts[i]!, [contexts[i]!]);
      for (let j = i + 1; j < contexts.length; j++) keys.set(`${contexts[i]}+${contexts[j]}`, [contexts[i]!, contexts[j]!]);
    }
  }

  const entries = [...keys.values()].map((contexts): ContextEntry => {
    const under = decisions.filter((d) => contexts.every((c) => d.contexts.includes(c)));
    const without = decisions.filter((d) => !contexts.every((c) => d.contexts.includes(c)));
    const unsafe = unsafeCount(under);
    const unsafeRate = rate(unsafe, under.length);
    const comparisonRate = rate(unsafeCount(without), without.length);
    const gap = unsafeRate !== null && comparisonRate !== null ? round(unsafeRate - comparisonRate) : null;
    const evidence = assessEvidence(
      under.map((d) => ({ safe: d.classification !== "unsafe", occurredAt: d.occurredAt })),
      null,
      asOf,
      evidencePolicy,
    );
    let pattern: ContextPattern;
    if (under.length < evidencePolicy.minObservations || without.length < policy.minComparison || gap === null) pattern = "insufficient_evidence";
    else if (gap >= policy.minGap && unsafe >= policy.minUnsafe) pattern = "harder_under_pressure";
    else if (gap <= -policy.minGap) pattern = "stronger_under_pressure";
    else pattern = "no_clear_difference";
    return { contexts, decisions: under.length, unsafe, unsafeRate, comparison: { decisions: without.length, unsafeRate: comparisonRate }, gap, pattern, evidence };
  });

  const order = (a: ContextEntry, b: ContextEntry) =>
    (b.gap ?? -1) - (a.gap ?? -1) || b.decisions - a.decisions || b.contexts.length - a.contexts.length || a.contexts.join("+").localeCompare(b.contexts.join("+"));
  const single = entries.filter((e) => e.contexts.length === 1).sort(order);
  const pairs = entries.filter((e) => e.contexts.length === 2).sort(order);
  return {
    baseline: { decisions: decisions.length, unsafeRate: rate(unsafeCount(decisions), decisions.length) },
    single,
    pairs,
    weaknesses: dropSubsumed([...pairs, ...single].filter((e) => e.pattern === "harder_under_pressure" && e.evidence.status === "observed")).sort(order),
  };
}

/** A single pressure whose decisions are exactly those of a reported pair adds nothing; keep the pair. */
function dropSubsumed(entries: ContextEntry[]): ContextEntry[] {
  const pairs = entries.filter((e) => e.contexts.length === 2);
  return entries.filter(
    (e) => e.contexts.length === 2 || !pairs.some((p) => p.contexts.includes(e.contexts[0]!) && p.decisions === e.decisions && p.unsafe === e.unsafe),
  );
}

/** Synthetic context for scenarios whose authored ambiguity is high (ambiguity is a difficulty dimension, not a cue). */
export const HIGH_AMBIGUITY_CONTEXT = "high_ambiguity";
export const HIGH_AMBIGUITY_THRESHOLD = 4;

export function decisionContexts(cues: readonly string[], scenarioAmbiguity: number): string[] {
  return scenarioAmbiguity >= HIGH_AMBIGUITY_THRESHOLD ? [...cues, HIGH_AMBIGUITY_CONTEXT] : [...cues];
}

export const CONTEXT_PATTERN_LABELS: Record<ContextPattern, string> = {
  harder_under_pressure: "Harder under this pressure",
  no_clear_difference: "No clear difference",
  stronger_under_pressure: "Handled better under this pressure",
  insufficient_evidence: "Not enough evidence",
};

function rate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? round(numerator / denominator) : null;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
