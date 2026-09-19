import { describe, expect, it } from "vitest";
import {
  computeSkillStates,
  decisionFacts,
  deriveScenarioMetadata,
  execute,
  initialState,
  replay,
  selectNextScenario,
  skillEvidence,
  summarizeCompletedSession,
  type CandidateScenario,
  type CompletedSessionSummary,
  type EvidenceItem,
  type NewSessionEvent,
  type ScenarioDefinition,
} from "../src/index.js";
import { behaviorSignals, config, parse, simpleScenario, taxonomyIndex, testTaxonomy } from "./fixtures.js";

/**
 * The most important tests in the project (docs/ARCHITECTURE.md §K):
 * Scenario → Decision → Event → Evidence → Skill State → Recommendation, as one chain.
 */

const U = ["urgency_resistance"];
const library: ScenarioDefinition[] = [
  parse(simpleScenario({ key: "URG-001", cues: ["urgency"], targetSkills: U, level: 1 })),
  parse(simpleScenario({ key: "URG-002", cues: ["urgency"], targetSkills: U, level: 2 })),
  parse(simpleScenario({ key: "URG-003", cues: ["urgency", "authority"], targetSkills: ["urgency_resistance", "authority_resistance"], level: 3 })),
  parse(simpleScenario({ key: "URG-004", cues: ["urgency"], targetSkills: U, level: 4 })),
  parse(simpleScenario({ key: "URG-005", cues: ["urgency"], targetSkills: U, level: 2 })),
  parse(simpleScenario({ key: "URG-006", cues: ["urgency"], targetSkills: U, level: 1 })),
  parse(simpleScenario({ key: "LNK-001", cues: ["familiarity"], targetSkills: ["link_verification", "phishing_recognition"], level: 1 })),
  parse(simpleScenario({ key: "LNK-002", cues: ["familiarity"], targetSkills: ["link_verification", "phishing_recognition"], level: 3 })),
  parse(simpleScenario({ key: "LNK-003", cues: ["familiarity"], targetSkills: ["link_verification", "phishing_recognition"], level: 5 })),
  parse(simpleScenario({ key: "REP-001", cues: ["familiarity"], targetSkills: ["incident_reporting"], level: 1 })),
  parse(simpleScenario({ key: "REP-002", cues: ["familiarity"], targetSkills: ["incident_reporting"], level: 2 })),
  parse(simpleScenario({ key: "REP-003", cues: ["familiarity"], targetSkills: ["incident_reporting"], level: 4 })),
  parse(simpleScenario({ key: "AUTH-001", cues: ["authority"], targetSkills: ["authority_resistance"], level: 2 })),
  parse(simpleScenario({ key: "AUTH-002", cues: ["authority"], targetSkills: ["authority_resistance"], level: 4 })),
  parse(
    simpleScenario({
      key: "MIX-001",
      cues: ["urgency", "authority"],
      targetSkills: ["urgency_resistance", "authority_resistance", "phishing_recognition", "incident_reporting"],
      level: 5,
    }),
  ),
];
const byKey = new Map(library.map((s) => [s.key, s]));
const candidates: CandidateScenario[] = library.map((s) => ({ scenarioVersionId: `${s.key}@v1`, metadata: deriveScenarioMetadata(s) }));
const trainingModules = [{ id: "verify_urgent_requests", title: "Pause and verify urgent requests", skills: U, cues: ["urgency"] }];

const NOW = new Date("2026-09-01T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

/** A simulated learner that stores only what the platform stores: raw events per session. */
class Learner {
  readonly sessions: Array<{ id: string; definition: ScenarioDefinition; events: NewSessionEvent[] }> = [];

  play(key: string, choice: "act" | "verify", when: Date, inspectFirst = false) {
    const definition = byKey.get(key)!;
    const context = { definition, behaviorSignals };
    let state = initialState();
    const events: NewSessionEvent[] = [];
    const step = (command: Parameters<typeof execute>[2], offsetSeconds: number) => {
      const result = execute(context, state, command, new Date(when.getTime() + offsetSeconds * 1000));
      state = result.state;
      events.push(...result.events);
    };
    step({ type: "start", origin: "recommended" }, 0);
    if (inspectFirst) step({ type: "inspect", inspectableId: "i1" }, 5);
    step({ type: "select_option", optionId: choice }, 20);
    step({ type: "continue" }, 30);
    expect(state.status).toBe("completed");
    this.sessions.push({ id: `${key}#${this.sessions.length}`, definition, events });
    return this;
  }

  /** OBSERVE → SCORE → PROFILE, rebuilt from events exactly as the projection service does. */
  profile(asOf: Date) {
    const evidence: EvidenceItem[] = [];
    const history: CompletedSessionSummary[] = [];
    for (const session of this.sessions) {
      const context = { definition: session.definition, behaviorSignals };
      const state = replay(context, session.events);
      const facts = decisionFacts(session.definition, state);
      evidence.push(...skillEvidence(facts).map((e, i) => ({ ...e, order: i, scenarioKey: session.definition.key })));
      history.push(summarizeCompletedSession(session.id, session.definition, state));
    }
    const skillStates = computeSkillStates(testTaxonomy.skills.map((s) => s.id), evidence, asOf, config.skillModel);
    return { evidence, history, skillStates, state: (skill: string) => skillStates.find((s) => s.skillId === skill)! };
  }

  /** ADAPT */
  recommend(asOf: Date) {
    const { history, skillStates } = this.profile(asOf);
    return selectNextScenario({
      asOf,
      config: config.adaptive,
      taxonomy: taxonomyIndex,
      audienceSegments: ["all_users"],
      skillStates,
      history,
      candidates,
      trainingModules,
    })!;
  }
}

describe("behavioral chain: scenario → decision → event → evidence → skill state → recommendation", () => {
  it("records every decision as events and derives evidence from them", () => {
    const learner = new Learner().play("URG-001", "act", daysAgo(3));
    const types = learner.sessions[0]!.events.map((e) => e.type);
    expect(types).toEqual(["scenario_started", "node_viewed", "option_selected", "feedback_viewed", "node_viewed", "scenario_completed"]);
    const { evidence } = learner.profile(NOW);
    expect(evidence).toEqual([expect.objectContaining({ skillId: "urgency_resistance", delta: -2, cues: ["urgency"] })]);
  });

  describe("User A fails urgency-related scenarios three times", () => {
    const userA = () => new Learner().play("URG-001", "act", daysAgo(10)).play("URG-002", "act", daysAgo(9)).play("URG-005", "act", daysAgo(8));

    it("urgency_resistance decreases and the weakness becomes detectable", () => {
      const learner = userA();
      expect(learner.profile(daysAgo(10.5)).state("urgency_resistance").estimate).toBeNull();
      const afterOne = new Learner().play("URG-001", "act", daysAgo(10)).profile(NOW).state("urgency_resistance");
      const afterThree = learner.profile(NOW).state("urgency_resistance");
      expect(afterThree.estimate!).toBeLessThan(afterOne.estimate!);
      expect(afterThree.level).toBe("emerging");
      expect(afterThree.explanation).toMatchObject({ observations: 3, unsafeObservations: 3 });
      expect(afterThree.explanation.cuesInUnsafe[0]).toEqual({ cue: "urgency", count: 3 });
    });

    it("the adaptive engine immediately selects an urgency-focused reassessment with a refresher, and explains why", () => {
      const rec = userA().recommend(NOW);
      expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
      expect(rec.focusSkills[0]).toBe("urgency_resistance");
      const chosen = byKey.get(rec.scenarioKey)!;
      expect(chosen.cues).toContain("urgency");
      expect(chosen.targetSkills).toContain("urgency_resistance");
      expect(["URG-001", "URG-002", "URG-005"]).not.toContain(rec.scenarioKey); // no immediate repetition
      expect(deriveScenarioMetadata(chosen).challengeLevel).toBeLessThanOrEqual(2); // kept approachable
      expect(rec.trainingModuleId).toBe("verify_urgent_requests");
      expect(rec.explanation).toMatch(/urgency resistance/i);
    });

    it("later (outside the remediation window) the weak-skill rule still targets urgency", () => {
      const rec = userA().recommend(new Date(NOW.getTime() + 20 * 86_400_000));
      expect(rec.primaryRule).toBe("R3_WEAK_SKILL");
      expect(rec.focusSkills).toEqual(["urgency_resistance"]);
      expect(byKey.get(rec.scenarioKey)!.cues).toContain("urgency");
      expect(rec.explanation).toMatch(/difficulty with urgency resistance/i);
    });

    it("after successful reassessments the skill improves and the trend is detected", () => {
      const learner = userA().play("URG-006", "verify", daysAgo(6)).play("URG-003", "verify", daysAgo(4)).play("URG-004", "verify", daysAgo(2));
      const state = learner.profile(NOW).state("urgency_resistance");
      expect(state.trend).toBe("improving");
      expect(["developing", "proficient", "strong"]).toContain(state.level);
    });
  });

  describe("User B consistently succeeds", () => {
    const userB = () =>
      new Learner()
        .play("URG-001", "verify", daysAgo(80), true)
        .play("LNK-001", "verify", daysAgo(75), true)
        .play("REP-001", "verify", daysAgo(70))
        .play("AUTH-001", "verify", daysAgo(65))
        .play("URG-002", "verify", daysAgo(60))
        .play("REP-002", "verify", daysAgo(55))
        .play("LNK-002", "verify", daysAgo(50))
        .play("URG-003", "verify", daysAgo(45))
        .play("AUTH-002", "verify", daysAgo(40))
        .play("LNK-003", "verify", daysAgo(35))
        .play("REP-003", "verify", daysAgo(30));

    it("skills improve to proficient or strong", () => {
      const { skillStates } = userB().profile(NOW);
      for (const state of skillStates) expect(["proficient", "strong"], state.skillId).toContain(state.level);
    });

    it("the system increases difficulty rather than repeating beginner content", () => {
      const rec = userB().recommend(NOW);
      expect(rec.primaryRule).toBe("R6_STRETCH");
      expect(rec.reasonCodes).toContain("stretch");
      expect(rec.targetChallenge).toBeGreaterThanOrEqual(4);
      const chosen = deriveScenarioMetadata(byKey.get(rec.scenarioKey)!);
      expect(chosen.challengeLevel).toBeGreaterThanOrEqual(4);
      expect(rec.explanation).toMatch(/raises the challenge/i);
    });

    it("contrasts with a new learner, who gets an approachable baseline scenario", () => {
      const rec = new Learner().recommend(NOW);
      expect(rec.primaryRule).toBe("R4_BASELINE_COVERAGE");
      expect(rec.targetChallenge).toBe(2);
      expect(deriveScenarioMetadata(byKey.get(rec.scenarioKey)!).challengeLevel).toBeLessThanOrEqual(2);
    });
  });

  it("detects a cue-combination pattern (authority + urgency) as a scenario-performance pattern", () => {
    const learner = new Learner().play("URG-003", "act", daysAgo(40)).play("MIX-001", "act", daysAgo(35)).play("LNK-001", "verify", daysAgo(20));
    const rec = learner.recommend(NOW);
    expect(rec.primaryRule).toBe("R2_CUE_COMBINATION_PATTERN");
    expect(rec.focusCues).toEqual(["authority", "urgency"]);
    const chosen = byKey.get(rec.scenarioKey)!;
    expect(chosen.cues).toEqual(expect.arrayContaining(["authority", "urgency"]));
    expect(rec.explanation).toMatch(/combined authority and urgency/i);
  });

  it("retention check targets skills that were strong but have gone stale", () => {
    const learner = new Learner()
      .play("REP-001", "verify", daysAgo(200))
      .play("REP-002", "verify", daysAgo(190))
      .play("REP-003", "verify", daysAgo(180))
      .play("LNK-001", "verify", daysAgo(10))
      .play("LNK-002", "verify", daysAgo(9))
      .play("LNK-003", "verify", daysAgo(8))
      .play("URG-001", "verify", daysAgo(7))
      .play("URG-002", "verify", daysAgo(6))
      .play("URG-003", "verify", daysAgo(5))
      .play("AUTH-001", "verify", daysAgo(4))
      .play("AUTH-002", "verify", daysAgo(3));
    const rec = learner.recommend(NOW);
    expect(rec.primaryRule).toBe("R5_RETENTION_CHECK");
    expect(rec.focusSkills).toEqual(["incident_reporting"]);
  });

  it("is deterministic: identical evidence yields identical recommendations and a full rule trace", () => {
    const a = new Learner().play("URG-001", "act", daysAgo(5)).recommend(NOW);
    const b = new Learner().play("URG-001", "act", daysAgo(5)).recommend(NOW);
    expect(a).toEqual(b);
    expect(a.ruleTrace.map((t) => t.rule)).toEqual([
      "R1_REMEDIATION_REASSESSMENT",
      "R2_CUE_COMBINATION_PATTERN",
      "R3_WEAK_SKILL",
      "R4_BASELINE_COVERAGE",
      "R5_RETENTION_CHECK",
      "R6_STRETCH",
    ]);
  });

  it("respects audience eligibility", () => {
    const financeOnly = [{ scenarioVersionId: "X@v1", metadata: { ...deriveScenarioMetadata(byKey.get("URG-001")!), audience: ["finance"] } }];
    const rec = selectNextScenario({
      asOf: NOW,
      config: config.adaptive,
      taxonomy: taxonomyIndex,
      audienceSegments: ["all_users"],
      skillStates: [],
      history: [],
      candidates: financeOnly,
      trainingModules: [],
    });
    expect(rec).toBeNull();
  });
});
