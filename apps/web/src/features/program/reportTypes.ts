export type Suppressible<T> = ({ suppressed: false } & T) | { suppressed: true; reason: string };

export interface Rates {
  decisions: number;
  safeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  clickRate: number | null;
  disclosureRate: number | null;
  reportRate: number | null;
  verificationRate: number | null;
  inspectedBeforeDecidingRate: number | null;
}

export interface OpportunityRate {
  rate: number | null;
  sessions: number;
  opportunities: number;
}

export interface BehaviorFull {
  learners: number;
  decisions: number;
  safeDecisionRate: number | null;
  partiallySafeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  inspectedBeforeDecidingRate: number | null;
  clickRate: OpportunityRate;
  disclosureRate: OpportunityRate;
  reportRate: OpportunityRate;
  verificationRate: OpportunityRate;
  medianSecondsToReportDecision: number | null;
  learnersWithRepeatedErrorPattern: number;
  previousPeriod: Rates | null;
}

export type TrendPoint = { month: string } & Suppressible<{
  learners: number;
  completedSessions: number;
  safeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  clickRate: number | null;
  reportRate: number | null;
}>;

export type Theme = { cue: string; name: string } & Suppressible<{ decisions: number; unsafeRate: number | null; learners: number }>;

export type SkillDist = { skillId: string; name: string } & Suppressible<{
  assessedLearners: number;
  levels: { emerging: number; developing: number; proficient: number; strong: number };
  gapShare: number | null;
}>;

export type Change = Suppressible<{
  learners: number;
  learnerSkillPairs: number;
  improvedShare: number | null;
  unchangedShare: number | null;
  declinedShare: number | null;
  retention: { checks: number; retainedShare: number | null };
}>;

export interface ReportMeta {
  period: { from: string; to: string };
  privacy: { minGroupSize: number };
  notes: string[];
}
