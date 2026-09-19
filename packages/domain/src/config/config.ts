import { z } from "zod";
import { ContextPolicySchema, DEFAULT_CONTEXT_POLICY } from "../behavior/context.js";
import { DEFAULT_EVIDENCE_POLICY, EvidencePolicySchema } from "../evidence/uncertainty.js";

/**
 * Versioned scoring + adaptation configuration. Every numeric value here is a PRODUCT DECISION
 * (docs/ARCHITECTURE.md §G.2, §H). Derived data records the config version it was computed with.
 */

const probability = z.number().min(0).max(1);

export const SkillLevelSchema = z.enum(["insufficient_evidence", "emerging", "developing", "proficient", "strong"]);
export type SkillLevel = z.infer<typeof SkillLevelSchema>;
export const EVIDENCED_LEVELS = ["emerging", "developing", "proficient", "strong"] as const;
export type EvidencedLevel = (typeof EVIDENCED_LEVELS)[number];

export const SkillModelConfigSchema = z
  .object({
    priorSuccess: z.number().positive(),
    priorFailure: z.number().positive(),
    recencyHalfLifeDays: z.number().positive(),
    minEvidenceForLevel: z.number().int().min(1),
    /** Upper bounds (exclusive) of the estimate for each band; anything above `proficient` is `strong`. */
    bandUpperBounds: z.object({ emerging: probability, developing: probability, proficient: probability }),
    confidenceThresholds: z.object({ medium: z.number().positive(), high: z.number().positive() }),
    recentWindow: z.number().int().min(1),
    trendWindow: z.number().int().min(1),
    trendThreshold: probability,
    staleAfterDays: z.number().int().positive(),
    maxAbsDelta: z.number().int().min(1).max(10),
  })
  .refine((c) => c.bandUpperBounds.emerging < c.bandUpperBounds.developing && c.bandUpperBounds.developing < c.bandUpperBounds.proficient, {
    message: "band bounds must be strictly increasing",
  })
  .refine((c) => c.confidenceThresholds.medium < c.confidenceThresholds.high, { message: "confidence thresholds must increase" });

export const AdaptiveConfigSchema = z.object({
  remediationWindowDays: z.number().int().positive(),
  lookbackDays: z.number().int().positive(),
  repeatCooldownDays: z.number().int().min(0),
  cuePattern: z.object({ minUnsafe: z.number().int().min(1), minUnsafeRate: probability }),
  challengeByLevel: z.object({
    insufficient_evidence: z.number().int().min(1).max(5),
    emerging: z.number().int().min(1).max(5),
    developing: z.number().int().min(1).max(5),
    proficient: z.number().int().min(1).max(5),
    strong: z.number().int().min(1).max(5),
  }),
  streakForStepUp: z.number().int().min(1),
  /** Candidates further than this from the target challenge are used only if nothing closer fits. */
  maxChallengeDistance: z.number().int().min(0).max(4),
  weights: z.object({
    focusSkill: z.number(),
    focusCue: z.number(),
    allFocusCuesBonus: z.number(),
    challengeDistance: z.number(),
    neverCompleted: z.number(),
    sameAsTriggerScenario: z.number(),
    recoveryStep: z.number().default(0),
  }),
  /** A micro-training completed this many days before a repeated failure is treated as not (yet) effective. */
  interventionWindowDays: z.number().int().min(0).default(0),
  /** Skill reinforced when a learner did not report after a mistake (recovery-aware R1). */
  reportingSkillId: z.string().optional(),
});

export const ScoringConfigSchema = z.object({
  version: z.number().int().positive(),
  description: z.string(),
  skillModel: SkillModelConfigSchema,
  adaptive: AdaptiveConfigSchema,
  evidence: EvidencePolicySchema.default(DEFAULT_EVIDENCE_POLICY),
  context: ContextPolicySchema.default(DEFAULT_CONTEXT_POLICY),
});

export type SkillModelConfig = z.infer<typeof SkillModelConfigSchema>;
export type AdaptiveConfig = z.infer<typeof AdaptiveConfigSchema>;
export type ScoringConfig = z.infer<typeof ScoringConfigSchema>;

export function parseScoringConfig(input: unknown): ScoringConfig {
  return ScoringConfigSchema.parse(input);
}
