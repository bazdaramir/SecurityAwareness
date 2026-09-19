import { describe, expect, it } from "vitest";
import {
  assessSkillEvidence,
  computeSkillStates,
  DEFAULT_CONTEXT_POLICY,
  DEFAULT_EVIDENCE_POLICY,
  deriveScenarioMetadata,
  parseScoringConfig,
  selectNextScenario,
  type AdaptiveInput,
  type CandidateScenario,
  type CompletedSessionSummary,
  type EvidenceItem,
  type RecoveryAnalysis,
} from "../src/index.js";
import { config as v1, parse, simpleScenario, taxonomyIndex, testTaxonomy } from "./fixtures.js";

/** Stage 3 extensions of the selector. Each test also checks the explanation and trace stay honest. */

const NOW = new Date("2026-09-19T12:00:00.000Z");
const iso = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const config = parseScoringConfig({
  ...v1,
  version: 2,
  adaptive: { ...v1.adaptive, weights: { ...v1.adaptive.weights, recoveryStep: 2 }, interventionWindowDays: 30 },
});

const library = [
  simpleScenario({ key: "URG-001", cues: ["urgency"], targetSkills: ["urgency_resistance"], level: 1 }),
  simpleScenario({ key: "URG-002", cues: ["urgency"], targetSkills: ["urgency_resistance"], level: 2 }),
  simpleScenario({ key: "URG-003", cues: ["urgency"], targetSkills: ["urgency_resistance", "incident_reporting"], level: 2 }),
  simpleScenario({ key: "MIX-001", cues: ["urgency", "authority"], targetSkills: ["urgency_resistance", "authority_resistance"], level: 3 }),
  simpleScenario({ key: "AUT-001", cues: ["authority"], targetSkills: ["authority_resistance"], level: 2 }),
  simpleScenario({ key: "REP-001", cues: ["familiarity"], targetSkills: ["incident_reporting"], level: 2 }),
  simpleScenario({ key: "PHI-001", cues: ["familiarity"], targetSkills: ["phishing_recognition"], level: 2 }),
  simpleScenario({ key: "LNK-001", cues: ["familiarity"], targetSkills: ["link_verification"], level: 3 }),
].map((doc) => parse(doc));

const candidates: CandidateScenario[] = library.map((s) => ({
  scenarioVersionId: `${s.key}@v1`,
  metadata: deriveScenarioMetadata(s),
  recoveryCoverage: s.key === "URG-003" ? 1 : 0,
}));
const trainingModules = [
  { id: "verify_urgent_requests", title: "Pause and verify urgent requests", skills: ["urgency_resistance"], cues: ["urgency"] },
  { id: "urgency_second_look", title: "A second look at deadlines", skills: ["urgency_resistance"], cues: ["urgency"] },
];

function session(key: string, daysAgo: number, classification: "safe" | "unsafe", skills: string[], cues: string[], recovery?: RecoveryAnalysis): CompletedSessionSummary {
  return {
    sessionId: `${key}-${daysAgo}`,
    scenarioKey: key,
    scenarioTitle: `Scenario ${key}`,
    completedAt: iso(daysAgo),
    remediationTrainingModuleIds: ["verify_urgent_requests"],
    recovery,
    decisions: [{ classification, cues, skillEffects: skills.map((skill) => ({ skill, delta: classification === "safe" ? 2 : -2 })), occurredAt: iso(daysAgo) }],
  };
}

function recommend(history: CompletedSessionSummary[], extra: Partial<AdaptiveInput> = {}) {
  const evidence: EvidenceItem[] = history.flatMap((s, i) =>
    s.decisions.flatMap((d) => d.skillEffects.map((e) => ({ skillId: e.skill, delta: e.delta, cues: d.cues, occurredAt: d.occurredAt, order: i }))),
  );
  const skillIds = testTaxonomy.skills.map((s) => s.id);
  return selectNextScenario({
    asOf: NOW,
    config: config.adaptive,
    taxonomy: taxonomyIndex,
    audienceSegments: ["all_users"],
    skillStates: computeSkillStates(skillIds, evidence, NOW, config.skillModel).filter((s) => s.evidenceCount > 0),
    history,
    candidates,
    trainingModules,
    reportingSkillId: "incident_reporting",
    ...extra,
  })!;
}

const notReported: RecoveryAnalysis = { opportunity: true, detected: false, stopped: false, reported: false, concealed: true, contained: false, outcome: "not_recovered" };
const reported: RecoveryAnalysis = { opportunity: true, detected: true, stopped: true, reported: true, concealed: false, contained: true, outcome: "recovered" };

describe("recovery-aware remediation (R1)", () => {
  it("adds reporting to the focus when a mistake was not reported, and prefers scenarios that practise recovery", () => {
    const rec = recommend([session("URG-002", 2, "unsafe", ["urgency_resistance"], ["urgency"], notReported)]);
    expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
    expect(rec.focusSkills).toEqual(["urgency_resistance", "incident_reporting"]);
    expect(rec.reasonCodes).toContain("recovery_gap");
    expect(rec.explanation).toMatch(/chance to report/);
    expect(rec.ruleTrace[0]!.detail).toMatch(/not reported, kept to themselves/);
    expect(rec.scenarioKey).toBe("URG-003");
    expect(rec.candidateScores.find((c) => c.scenarioKey === "URG-003")!.factors.map((f) => f.factor)).toContain("includes a chance to report after a mistake");
  });

  it("does not add a recovery focus when the mistake was reported", () => {
    const rec = recommend([session("URG-002", 2, "unsafe", ["urgency_resistance"], ["urgency"], reported)]);
    expect(rec.reasonCodes).not.toContain("recovery_gap");
    expect(rec.focusSkills).toEqual(["urgency_resistance"]);
  });
});

describe("intervention history", () => {
  const failure = [session("URG-002", 2, "unsafe", ["urgency_resistance"], ["urgency"])];

  it("does not repeat a refresher that preceded the same failure, and scaffolds the challenge down", () => {
    const baseline = recommend(failure);
    const rec = recommend(failure, { interventions: [{ moduleId: "verify_urgent_requests", completedAt: iso(5) }] });
    expect(baseline.trainingModuleId).toBe("verify_urgent_requests");
    expect(rec.trainingModuleId).toBe("urgency_second_look");
    expect(rec.reasonCodes).toContain("intervention_not_yet_effective");
    expect(rec.targetChallenge).toBe(Math.max(1, baseline.targetChallenge - 1));
    expect(rec.ruleTrace.some((t) => /Intervention history/.test(t.detail))).toBe(true);
    expect(rec.explanation).toMatch(/one level easier/);
  });

  it("ignores refreshers completed long before the failure or after it", () => {
    for (const completedAt of [iso(90), iso(1)]) {
      const rec = recommend(failure, { interventions: [{ moduleId: "verify_urgent_requests", completedAt }] });
      expect(rec.trainingModuleId).toBe("verify_urgent_requests");
      expect(rec.reasonCodes).not.toContain("intervention_not_yet_effective");
    }
  });
});

describe("pressure-specific patterns (R2)", () => {
  const everywhere = [
    session("MIX-001", 60, "unsafe", ["urgency_resistance", "authority_resistance"], ["urgency", "authority"]),
    session("MIX-001", 50, "unsafe", ["urgency_resistance", "authority_resistance"], ["urgency", "authority"]),
    session("PHI-001", 45, "unsafe", ["phishing_recognition"], ["familiarity"]),
    session("REP-001", 40, "unsafe", ["incident_reporting"], ["familiarity"]),
    session("LNK-001", 35, "unsafe", ["link_verification"], ["familiarity"]),
  ];

  it("treats a pair as general difficulty when the learner is just as unsafe without it", () => {
    const rec = recommend(everywhere, { contextPolicy: DEFAULT_CONTEXT_POLICY });
    const r2 = rec.ruleTrace.find((t) => t.rule === "R2_CUE_COMBINATION_PATTERN")!;
    expect(r2.matched).toBe(false);
    expect(r2.detail).toMatch(/general rather than pressure-specific/);
    expect(rec.primaryRule).not.toBe("R2_CUE_COMBINATION_PATTERN");
  });

  it("keeps the V1 behavior when no context policy is supplied", () => {
    expect(recommend(everywhere).primaryRule).toBe("R2_CUE_COMBINATION_PATTERN");
  });

  it("fires, with the comparison in the trace, when the pair is harder than the baseline", () => {
    const specific = [
      session("MIX-001", 60, "unsafe", ["urgency_resistance", "authority_resistance"], ["urgency", "authority"]),
      session("MIX-001", 50, "unsafe", ["urgency_resistance", "authority_resistance"], ["urgency", "authority"]),
      session("PHI-001", 45, "safe", ["phishing_recognition"], ["familiarity"]),
      session("REP-001", 40, "safe", ["incident_reporting"], ["familiarity"]),
      session("LNK-001", 35, "safe", ["link_verification"], ["familiarity"]),
    ];
    const rec = recommend(specific, { contextPolicy: DEFAULT_CONTEXT_POLICY });
    expect(rec.primaryRule).toBe("R2_CUE_COMBINATION_PATTERN");
    expect(rec.ruleTrace.find((t) => t.rule === "R2_CUE_COMBINATION_PATTERN")!.detail).toMatch(/Without this pair: 0% unsafe/);
  });
});

describe("evidence-aware weak-skill ranking (R3)", () => {
  it("prefers the skill that is most certainly weak over one with a lower but thinner estimate", () => {
    const history = [
      ...[80, 70, 60].map((d) => session("AUT-001", d, "unsafe", ["authority_resistance"], ["authority"])),
      ...[79, 69, 59, 49, 39, 29].map((d, i) => session("URG-001", d, i < 4 ? "unsafe" : "safe", ["urgency_resistance"], ["urgency"])),
    ];
    const plain = recommend(history);
    const evidence: EvidenceItem[] = history.flatMap((s, i) => s.decisions.flatMap((d) => d.skillEffects.map((e) => ({ skillId: e.skill, delta: e.delta, cues: d.cues, occurredAt: d.occurredAt, order: i }))));
    const skillEvidence = new Map(
      ["authority_resistance", "urgency_resistance"].map((id) => [id, assessSkillEvidence(id, evidence, NOW, config.skillModel, DEFAULT_EVIDENCE_POLICY)] as const),
    );
    const aware = recommend(history, { skillEvidence });
    expect(plain.primaryRule).toBe("R3_WEAK_SKILL");
    expect(aware.primaryRule).toBe("R3_WEAK_SKILL");
    const upper = (id: string) => skillEvidence.get(id)!.interval![1];
    const expected = upper("authority_resistance") <= upper("urgency_resistance") ? "authority_resistance" : "urgency_resistance";
    expect(aware.focusSkills).toEqual([expected]);
    expect(aware.ruleTrace.find((t) => t.rule === "R3_WEAK_SKILL")!.detail).toMatch(/80% interval/);
  });

  it("stays deterministic with every Stage 3 input supplied", () => {
    const history = [session("URG-002", 2, "unsafe", ["urgency_resistance"], ["urgency"], notReported)];
    const extra = { contextPolicy: DEFAULT_CONTEXT_POLICY, interventions: [{ moduleId: "verify_urgent_requests", completedAt: iso(5) }] };
    expect(recommend(history, extra)).toEqual(recommend(history, extra));
  });
});
