import { describe, expect, it } from "vitest";
import {
  computeSkillStates,
  deriveScenarioMetadata,
  levelForEstimate,
  selectNextScenario,
  type CandidateScenario,
  type CompletedSessionSummary,
  type EvidenceItem,
  type Recommendation,
} from "../src/index.js";
import { config, parse, simpleScenario, taxonomyIndex, testTaxonomy } from "./fixtures.js";

/**
 * Rule-by-rule validation of the adaptive selector: ordering, the evidence that triggers each rule,
 * what happens after success and after failure, and when reassessment is scheduled.
 */

const NOW = new Date("2026-09-19T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const iso = (d: number) => daysAgo(d).toISOString();

const library = [
  simpleScenario({ key: "URG-001", cues: ["urgency"], targetSkills: ["urgency_resistance"], level: 1 }),
  simpleScenario({ key: "URG-002", cues: ["urgency"], targetSkills: ["urgency_resistance"], level: 2 }),
  simpleScenario({ key: "URG-003", cues: ["urgency"], targetSkills: ["urgency_resistance"], level: 4 }),
  simpleScenario({ key: "MIX-001", cues: ["urgency", "authority"], targetSkills: ["urgency_resistance", "authority_resistance"], level: 3 }),
  simpleScenario({ key: "AUT-001", cues: ["authority"], targetSkills: ["authority_resistance"], level: 2 }),
  simpleScenario({ key: "REP-001", cues: ["familiarity"], targetSkills: ["incident_reporting"], level: 2 }),
  simpleScenario({ key: "PHI-001", cues: ["familiarity"], targetSkills: ["phishing_recognition"], level: 2 }),
  simpleScenario({ key: "LNK-001", cues: ["familiarity"], targetSkills: ["link_verification"], level: 3 }),
].map((doc) => parse(doc));

const candidates: CandidateScenario[] = library.map((s) => ({ scenarioVersionId: `${s.key}@v1`, metadata: deriveScenarioMetadata(s) }));
const trainingModules = [{ id: "verify_urgent_requests", title: "Pause and verify urgent requests", skills: ["urgency_resistance"], cues: ["urgency"] }];

function session(overrides: Partial<CompletedSessionSummary> & { key: string; daysAgo: number; classification: "safe" | "unsafe"; skills: string[]; cues: string[] }): CompletedSessionSummary {
  return {
    sessionId: `${overrides.key}-${overrides.daysAgo}`,
    scenarioKey: overrides.key,
    scenarioTitle: `Scenario ${overrides.key}`,
    completedAt: iso(overrides.daysAgo),
    remediationTrainingModuleIds: ["verify_urgent_requests"],
    decisions: [
      {
        classification: overrides.classification,
        cues: overrides.cues,
        skillEffects: overrides.skills.map((skill) => ({ skill, delta: overrides.classification === "safe" ? 2 : -2 })),
        occurredAt: iso(overrides.daysAgo),
      },
    ],
  };
}

function evidenceFrom(history: CompletedSessionSummary[]): EvidenceItem[] {
  return history.flatMap((s, i) =>
    s.decisions.flatMap((d) =>
      d.skillEffects.map((e) => ({ skillId: e.skill, delta: e.delta, cues: d.cues, occurredAt: d.occurredAt, order: i })),
    ),
  );
}

function recommend(history: CompletedSessionSummary[], asOf = NOW): Recommendation | null {
  const skillStates = computeSkillStates(
    testTaxonomy.skills.map((s) => s.id),
    evidenceFrom(history),
    asOf,
    config.skillModel,
  ).filter((s) => s.evidenceCount > 0);
  return selectNextScenario({
    asOf,
    config: config.adaptive,
    taxonomy: taxonomyIndex,
    audienceSegments: ["all_users"],
    skillStates,
    history,
    candidates,
    trainingModules,
  });
}

/** Three safe decisions for every core skill except urgency, so baseline coverage (R4) is satisfied. */
function coverOtherCoreSkills(): CompletedSessionSummary[] {
  const keys = ["PHI-001", "REP-001", "AUT-001", "LNK-001"];
  return testTaxonomy.skills
    .filter((s) => s.core && s.id !== "urgency_resistance")
    .flatMap((skill, i) =>
      [0, 1, 2].map((n) => session({ key: keys[i % keys.length]!, daysAgo: 60 - n, classification: "safe", skills: [skill.id], cues: ["familiarity"] })),
    );
}

const unsafeUrgency = (days: number, key = "URG-002") => session({ key, daysAgo: days, classification: "unsafe", skills: ["urgency_resistance"], cues: ["urgency"] });
const safeUrgency = (days: number, key = "URG-002") => session({ key, daysAgo: days, classification: "safe", skills: ["urgency_resistance"], cues: ["urgency"] });

describe("rule ordering and priority", () => {
  it("R1 outranks every later rule when the most recent session had a risky decision", () => {
    const history = [
      session({ key: "MIX-001", daysAgo: 40, classification: "unsafe", skills: ["urgency_resistance", "authority_resistance"], cues: ["urgency", "authority"] }),
      session({ key: "AUT-001", daysAgo: 30, classification: "unsafe", skills: ["authority_resistance"], cues: ["urgency", "authority"] }),
      unsafeUrgency(2),
    ];
    const rec = recommend(history)!;
    expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
    expect(rec.ruleTrace.filter((t) => t.matched).map((t) => t.rule)).toEqual(["R1_REMEDIATION_REASSESSMENT"]);
    expect(rec.ruleTrace.slice(1).every((t) => t.detail.includes("higher-priority"))).toBe(true);
    expect(rec.explanation).toMatch(/urgency resistance/i);
    expect(rec.trainingModuleId).toBe("verify_urgent_requests");
  });

  it("R2 takes over once the remediation window has passed, using the repeated cue pattern", () => {
    const history = [
      session({ key: "MIX-001", daysAgo: 60, classification: "unsafe", skills: ["urgency_resistance", "authority_resistance"], cues: ["urgency", "authority"] }),
      session({ key: "AUT-001", daysAgo: 40, classification: "unsafe", skills: ["authority_resistance"], cues: ["urgency", "authority"] }),
      safeUrgency(20, "URG-001"),
    ];
    const rec = recommend(history)!;
    expect(rec.primaryRule).toBe("R2_CUE_COMBINATION_PATTERN");
    expect(rec.focusCues).toEqual(["authority", "urgency"]);
    expect(rec.explanation).toMatch(/combined authority and urgency/i);
    expect(deriveScenarioMetadata(library.find((s) => s.key === rec.scenarioKey)!).cues).toEqual(expect.arrayContaining(["authority", "urgency"]));
  });

  it("R3 targets the weakest evidenced skill when no pattern and no recent failure exist", () => {
    const history = [unsafeUrgency(60, "URG-001"), unsafeUrgency(50), unsafeUrgency(40, "URG-003"), safeUrgency(30, "MIX-001")];
    const rec = recommend(history)!;
    expect(rec.primaryRule).toBe("R3_WEAK_SKILL");
    expect(rec.focusSkills).toEqual(["urgency_resistance"]);
  });

  it("R4 establishes a baseline for core skills that have no evidence", () => {
    const rec = recommend([])!;
    expect(rec.primaryRule).toBe("R4_BASELINE_COVERAGE");
    expect(rec.focusSkills).toEqual(["phishing_recognition"]);
    expect(rec.targetChallenge).toBe(2);
  });

  it("R5 schedules a retention check only after the skill goes stale", () => {
    const strong = [safeUrgency(200, "URG-001"), safeUrgency(195), safeUrgency(190, "URG-003")];
    const core = testTaxonomy.skills.filter((s) => s.core && s.id !== "urgency_resistance");
    const history = [
      ...strong,
      ...core.flatMap((skill, i) =>
        [0, 1, 2].map((n) =>
          session({ key: ["PHI-001", "REP-001", "AUT-001", "LNK-001"][i % 4]!, daysAgo: 20 - n, classification: "safe", skills: [skill.id], cues: ["familiarity"] }),
        ),
      ),
    ];
    const rec = recommend(history)!;
    expect(rec.primaryRule).toBe("R5_RETENTION_CHECK");
    expect(rec.focusSkills).toEqual(["urgency_resistance"]);
    expect(rec.explanation).toMatch(/hasn't been practiced for a while/i);
  });

  it("R6 raises the challenge when everything is healthy", () => {
    const core = testTaxonomy.skills.filter((s) => s.core);
    const history = core.flatMap((skill, i) =>
      [0, 1, 2].map((n) =>
        session({ key: ["PHI-001", "REP-001", "AUT-001", "LNK-001", "URG-001"][i % 5]!, daysAgo: 30 - n * 2, classification: "safe", skills: [skill.id], cues: ["familiarity"] }),
      ),
    );
    const rec = recommend(history)!;
    expect(rec.primaryRule).toBe("R6_STRETCH");
    expect(rec.targetChallenge).toBeGreaterThanOrEqual(4);
    expect(rec.explanation).toMatch(/raises the challenge/i);
  });
});

describe("what happens after success and after failure", () => {
  it("after a failure the same skill is reassessed with a different scenario at an approachable level", () => {
    const rec = recommend([unsafeUrgency(60, "URG-001"), unsafeUrgency(40), unsafeUrgency(1, "URG-003")])!;
    expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
    expect(rec.scenarioKey).not.toBe("URG-003");
    expect(rec.targetChallenge).toBeLessThanOrEqual(2);
    expect(rec.reasonCodes).toContain("recent_unsafe_decision");
  });

  it("after a success streak on the focus skill the target challenge steps up instead of repeating easy content", () => {
    const history = [
      ...coverOtherCoreSkills(),
      unsafeUrgency(120, "URG-001"),
      unsafeUrgency(110),
      unsafeUrgency(100, "URG-003"),
      safeUrgency(20, "URG-001"),
      safeUrgency(10, "MIX-001"),
      safeUrgency(5, "URG-003"),
    ];
    const rec = recommend(history)!;
    expect(rec.focusSkills).toEqual(["urgency_resistance"]);
    expect(rec.reasonCodes).toContain("difficulty_step_up");
    expect(rec.targetChallenge).toBeGreaterThanOrEqual(3);
  });

  it("does not repeat a scenario completed inside the cooldown window", () => {
    const history = [unsafeUrgency(60, "URG-001"), unsafeUrgency(40, "URG-003"), unsafeUrgency(3, "URG-002")];
    const rec = recommend(history)!;
    expect(rec.scenarioKey).not.toBe("URG-002");
    const repeated = rec.candidateScores.find((c) => c.scenarioKey === "URG-002");
    expect(repeated?.excluded).toMatch(/completed within/i);
  });

  it("is reproducible: identical evidence produces an identical recommendation", () => {
    const history = [unsafeUrgency(10), unsafeUrgency(5, "URG-001")];
    expect(recommend(history)).toEqual(recommend(history));
  });

  it("explains every rule it evaluated, including the ones that did not apply", () => {
    const rec = recommend([safeUrgency(5)])!;
    expect(rec.ruleTrace).toHaveLength(6);
    for (const entry of rec.ruleTrace) expect(entry.detail.length).toBeGreaterThan(10);
  });
});

describe("scoring and level bounds", () => {
  it("keeps the estimate inside (0,1) and levels inside the defined bands for extreme evidence", () => {
    const extremes: EvidenceItem[] = Array.from({ length: 60 }, (_, i) => ({ skillId: "urgency_resistance", delta: i % 2 === 0 ? -3 : 3, cues: ["urgency"], occurredAt: iso(i), order: i }));
    const [state] = computeSkillStates(["urgency_resistance"], extremes, NOW, config.skillModel);
    expect(state!.estimate!).toBeGreaterThan(0);
    expect(state!.estimate!).toBeLessThan(1);
    expect(["emerging", "developing", "proficient", "strong"]).toContain(state!.level);

    const allBad = Array.from({ length: 30 }, (_, i) => ({ skillId: "urgency_resistance", delta: -3, cues: [], occurredAt: iso(i), order: i }));
    const worst = computeSkillStates(["urgency_resistance"], allBad, NOW, config.skillModel)[0]!;
    expect(worst.estimate!).toBeGreaterThan(0);
    expect(worst.level).toBe("emerging");

    const allGood = allBad.map((e) => ({ ...e, delta: 3 }));
    const best = computeSkillStates(["urgency_resistance"], allGood, NOW, config.skillModel)[0]!;
    expect(best.estimate!).toBeLessThan(1);
    expect(best.level).toBe("strong");
  });

  it("maps estimates to bands exactly at the configured boundaries", () => {
    const bands = config.skillModel.bandUpperBounds;
    expect(levelForEstimate(bands.emerging - 0.001, config.skillModel)).toBe("emerging");
    expect(levelForEstimate(bands.emerging, config.skillModel)).toBe("developing");
    expect(levelForEstimate(bands.developing, config.skillModel)).toBe("proficient");
    expect(levelForEstimate(bands.proficient, config.skillModel)).toBe("strong");
  });

  it("never reports a level before the minimum evidence threshold", () => {
    for (let n = 1; n < config.skillModel.minEvidenceForLevel; n++) {
      const evidence = Array.from({ length: n }, (_, i) => ({ skillId: "urgency_resistance", delta: -3, cues: [], occurredAt: iso(i), order: i }));
      expect(computeSkillStates(["urgency_resistance"], evidence, NOW, config.skillModel)[0]!.level).toBe("insufficient_evidence");
    }
  });

  it("returns no recommendation when no scenario is eligible", () => {
    expect(
      selectNextScenario({
        asOf: NOW,
        config: config.adaptive,
        taxonomy: taxonomyIndex,
        audienceSegments: ["privileged_access"],
        skillStates: [],
        history: [],
        candidates,
        trainingModules,
      }),
    ).toBeNull();
  });
});
