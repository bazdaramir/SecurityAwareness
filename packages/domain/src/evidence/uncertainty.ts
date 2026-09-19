import { z } from "zod";

/**
 * Evidence status for any behavioral claim (docs/STAGE3_DESIGN.md §4).
 * PRODUCT DECISION: the three statuses and their thresholds are product design. The credible interval
 * is standard Bayesian arithmetic on the same Beta posterior the skill estimator already uses.
 */

export type EvidenceStatus = "observed" | "inferred" | "unknown";

export const EvidencePolicySchema = z.object({
  minObservations: z.number().int().min(1),
  maxIntervalWidth: z.number().gt(0).max(1),
  credibleMass: z.number().gt(0).lt(1),
  staleAfterDays: z.number().int().positive(),
  consistencyWindow: z.number().int().min(2),
});
export type EvidencePolicy = z.infer<typeof EvidencePolicySchema>;

export const DEFAULT_EVIDENCE_POLICY: EvidencePolicy = {
  minObservations: 3,
  maxIntervalWidth: 0.5,
  credibleMass: 0.8,
  staleAfterDays: 90,
  consistencyWindow: 5,
};

export interface EvidenceAssessment {
  status: EvidenceStatus;
  observations: number;
  /** Equal-tailed credible interval for the probability of a safe decision. */
  interval: [number, number] | null;
  /** Share of the most recent observations that agree with their majority direction. */
  consistency: number | null;
  daysSinceLast: number | null;
  /** Why the claim is not `observed`. Empty when it is. */
  limitations: string[];
}

export interface Observation {
  safe: boolean;
  occurredAt: string;
}

const DAY_MS = 86_400_000;

export function assessEvidence(
  observations: readonly Observation[],
  posterior: { alpha: number; beta: number } | null,
  asOf: Date,
  policy: EvidencePolicy,
): EvidenceAssessment {
  if (observations.length === 0) {
    return { status: "unknown", observations: 0, interval: null, consistency: null, daysSinceLast: null, limitations: ["No observations yet."] };
  }
  const sorted = [...observations].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const last = sorted.at(-1)!;
  const daysSinceLast = Math.max(0, Math.floor((asOf.getTime() - Date.parse(last.occurredAt)) / DAY_MS));
  const recent = sorted.slice(-policy.consistencyWindow);
  const safeRecent = recent.filter((o) => o.safe).length;
  const consistency = round(Math.max(safeRecent, recent.length - safeRecent) / recent.length);
  const { alpha, beta } = posterior ?? countPosterior(sorted);
  const tail = (1 - policy.credibleMass) / 2;
  const interval: [number, number] = [round(betaQuantile(tail, alpha, beta)), round(betaQuantile(1 - tail, alpha, beta))];

  const limitations: string[] = [];
  if (sorted.length < policy.minObservations) {
    limitations.push(`Only ${sorted.length} observation${sorted.length === 1 ? "" : "s"}; at least ${policy.minObservations} are needed.`);
  }
  if (daysSinceLast > policy.staleAfterDays) limitations.push(`Last observed ${daysSinceLast} days ago.`);
  if (interval[1] - interval[0] > policy.maxIntervalWidth) limitations.push("The evidence still allows a wide range of explanations.");

  return { status: limitations.length === 0 ? "observed" : "inferred", observations: sorted.length, interval, consistency, daysSinceLast, limitations };
}

function countPosterior(observations: readonly Observation[]): { alpha: number; beta: number } {
  const safe = observations.filter((o) => o.safe).length;
  return { alpha: safe + 1, beta: observations.length - safe + 1 };
}

export function betaQuantile(p: number, a: number, b: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (regularizedIncompleteBeta(mid, a, b) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  // The continued fraction converges quickly only on one side of the mean; use the symmetry otherwise.
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-12) break;
  }
  return h;
}

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function logGamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const x = z - 1;
  let sum = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i++) sum += LANCZOS[i]! / (x + i + 1);
  const t = x + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export const EVIDENCE_STATUS_LABELS: Record<EvidenceStatus, string> = {
  observed: "Observed",
  inferred: "Inferred",
  unknown: "Unknown",
};
