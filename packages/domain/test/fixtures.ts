import {
  indexTaxonomy,
  parseScenarioDefinition,
  parseScoringConfig,
  type ScenarioDefinitionInput,
  type Taxonomy,
} from "../src/index.js";

/** Minimal, self-contained taxonomy so domain tests don't depend on shipped content. */
export const testTaxonomy: Taxonomy = {
  domains: [
    { id: "phishing", name: "Phishing", description: "d" },
    { id: "bec", name: "BEC", description: "d" },
  ],
  skills: [
    { id: "phishing_recognition", name: "Phishing Recognition", category: "recognition", description: "d", safeBehavior: "s", core: true },
    { id: "incident_reporting", name: "Incident Reporting", category: "data_and_response", description: "d", safeBehavior: "s", core: true },
    { id: "urgency_resistance", name: "Urgency Resistance", category: "manipulation_resistance", description: "d", safeBehavior: "s", core: true },
    { id: "authority_resistance", name: "Authority Resistance", category: "manipulation_resistance", description: "d", safeBehavior: "s", core: true },
    { id: "link_verification", name: "Link Verification", category: "verification", description: "d", safeBehavior: "s", core: false },
  ],
  cues: [
    { id: "urgency", name: "Urgency", description: "d" },
    { id: "authority", name: "Authority", description: "d" },
    { id: "familiarity", name: "Familiarity", description: "d" },
  ],
  behaviors: [
    { id: "link_clicked", name: "Clicked", polarity: "unsafe", signal: "none", description: "d" },
    { id: "reported", name: "Reported", polarity: "safe", signal: "report", description: "d" },
    { id: "verified_independent_channel", name: "Verified", polarity: "safe", signal: "verification", description: "d" },
    { id: "payment_executed", name: "Paid", polarity: "unsafe", signal: "none", description: "d" },
  ],
  audienceSegments: [
    { id: "all_users", name: "All", description: "d" },
    { id: "finance", name: "Finance", description: "d" },
  ],
};

export const taxonomyIndex = indexTaxonomy(testTaxonomy);
export const behaviorSignals = new Map(testTaxonomy.behaviors.map((b) => [b.id, b.signal]));

export const config = parseScoringConfig({
  version: 1,
  description: "test",
  skillModel: {
    priorSuccess: 1,
    priorFailure: 1,
    recencyHalfLifeDays: 120,
    minEvidenceForLevel: 3,
    bandUpperBounds: { emerging: 0.45, developing: 0.65, proficient: 0.82 },
    confidenceThresholds: { medium: 4, high: 9 },
    recentWindow: 5,
    trendWindow: 3,
    trendThreshold: 0.1,
    staleAfterDays: 90,
    maxAbsDelta: 3,
  },
  adaptive: {
    remediationWindowDays: 14,
    lookbackDays: 180,
    repeatCooldownDays: 21,
    cuePattern: { minUnsafe: 2, minUnsafeRate: 0.5 },
    challengeByLevel: { insufficient_evidence: 2, emerging: 1, developing: 2, proficient: 3, strong: 4 },
    streakForStepUp: 3,
    maxChallengeDistance: 2,
    weights: { focusSkill: 3, focusCue: 2, allFocusCuesBonus: 2, challengeDistance: 2, neverCompleted: 1, sameAsTriggerScenario: 3 },
  },
});

const feedback = { whatHappened: "w", why: "y", signals: [], nextTime: "n", reinforcedSkills: [] };

interface SimpleScenarioOptions {
  key: string;
  cues: string[];
  targetSkills?: string[];
  level: 1 | 2 | 3 | 4 | 5;
  domain?: string;
  audience?: string[];
}

/**
 * A one-decision scenario: "act" (unsafe, hits every target skill -2) or "verify" (safe, +2),
 * then report or not. Difficulty dimensions are all set to `level` so challengeLevel === level.
 */
export function simpleScenario(opts: SimpleScenarioOptions): ScenarioDefinitionInput {
  const skills = opts.targetSkills ?? ["urgency_resistance", "phishing_recognition"];
  const l = opts.level;
  return {
    schemaVersion: 1,
    key: opts.key,
    title: `Scenario ${opts.key}`,
    summary: "s",
    domain: opts.domain ?? "phishing",
    audience: opts.audience ?? ["all_users"],
    estimatedMinutes: 2,
    learningObjectives: [{ id: "o1", goal: "g", objective: "o", expectedOutcome: "e" }],
    targetSkills: skills,
    cues: opts.cues,
    difficulty: { cueSubtlety: l, contextRealism: l, ambiguity: l, urgencyPressure: l, authorityPressure: l, socialPressure: l, technicalComplexity: l },
    context: { setting: "s" },
    entryNodeId: "n1",
    nodes: [
      {
        id: "n1",
        kind: "decision",
        artifact: { type: "narrative", title: "t", text: ["x"] },
        prompt: "What do you do?",
        cues: opts.cues,
        inspectables: [{ id: "i1", kind: "sender", label: "Sender", reveals: "fake" }],
        options: [
          {
            id: "act",
            label: "Act now",
            classification: "unsafe",
            behaviors: ["link_clicked"],
            scoreDelta: -2,
            skillEffects: skills.map((skill) => ({ skill, delta: -2 })),
            next: "end-bad",
            feedback,
          },
          {
            id: "verify",
            label: "Verify",
            classification: "safe",
            behaviors: ["verified_independent_channel"],
            scoreDelta: 2,
            skillEffects: skills.map((skill) => ({ skill, delta: 2 })),
            next: { branches: [{ when: { inspected: "i1" }, goto: "end-good" }], otherwise: "end-good" },
            feedback,
          },
        ],
      },
      { id: "end-bad", kind: "end", outcome: "compromised", title: "bad", summary: "s" },
      { id: "end-good", kind: "end", outcome: "secure", title: "good", summary: "s" },
    ],
  };
}

export const parse = (input: ScenarioDefinitionInput) => parseScenarioDefinition(input);
