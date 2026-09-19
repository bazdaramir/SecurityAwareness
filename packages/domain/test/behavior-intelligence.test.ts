import { describe, expect, it } from "vitest";
import {
  analyzeSessionPath,
  assessEvidence,
  assessSkillEvidence,
  behaviorRoles,
  betaQuantile,
  contextProfile,
  decisionContexts,
  DEFAULT_CONTEXT_POLICY,
  DEFAULT_EVIDENCE_POLICY,
  execute,
  indexTaxonomy,
  initialState,
  pointBiserial,
  recoveryCoverage,
  regularizedIncompleteBeta,
  scenarioIntelligence,
  type ContextDecision,
  type EngineContext,
  type ScenarioProfileInput,
  type SessionCommand,
  type SessionState,
} from "../src/index.js";
import { config, parse, testTaxonomy } from "./fixtures.js";

const NOW = new Date("2026-09-19T12:00:00.000Z");
const iso = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString();

describe("credible intervals", () => {
  it("matches closed-form Beta distributions", () => {
    for (const p of [0.1, 0.25, 0.5, 0.9]) {
      expect(betaQuantile(p, 1, 1)).toBeCloseTo(p, 6);
      expect(betaQuantile(p, 2, 1)).toBeCloseTo(Math.sqrt(p), 6);
      expect(betaQuantile(p, 1, 2)).toBeCloseTo(1 - Math.sqrt(1 - p), 6);
    }
    expect(betaQuantile(0.5, 3, 3)).toBeCloseTo(0.5, 6);
    expect(regularizedIncompleteBeta(0.3, 2, 2)).toBeCloseTo(3 * 0.09 - 2 * 0.027, 8);
  });

  it("narrows as consistent evidence accumulates", () => {
    const width = (n: number) => {
      const a = assessEvidence(Array.from({ length: n }, (_, i) => ({ safe: true, occurredAt: iso(n - i) })), null, NOW, DEFAULT_EVIDENCE_POLICY);
      return a.interval![1] - a.interval![0];
    };
    expect(width(2)).toBeGreaterThan(width(5));
    expect(width(5)).toBeGreaterThan(width(20));
  });
});

describe("evidence status: observed / inferred / unknown", () => {
  it("is unknown without observations", () => {
    const a = assessEvidence([], null, NOW, DEFAULT_EVIDENCE_POLICY);
    expect(a.status).toBe("unknown");
    expect(a.interval).toBeNull();
  });

  it("never treats one mistake as strong evidence", () => {
    const a = assessSkillEvidence("urgency_resistance", [{ skillId: "urgency_resistance", delta: -3, cues: [], occurredAt: iso(1) }], NOW, config.skillModel, DEFAULT_EVIDENCE_POLICY);
    expect(a.status).toBe("inferred");
    expect(a.limitations.join(" ")).toMatch(/Only 1 observation/);
    expect(a.interval![1] - a.interval![0]).toBeGreaterThan(0.3);
  });

  it("is observed for enough recent, consistent evidence, and inferred again once it goes stale", () => {
    const fresh = Array.from({ length: 8 }, (_, i) => ({ safe: true, occurredAt: iso(10 + i) }));
    expect(assessEvidence(fresh, null, NOW, DEFAULT_EVIDENCE_POLICY).status).toBe("observed");
    const old = Array.from({ length: 8 }, (_, i) => ({ safe: true, occurredAt: iso(200 + i) }));
    const stale = assessEvidence(old, null, NOW, DEFAULT_EVIDENCE_POLICY);
    expect(stale.status).toBe("inferred");
    expect(stale.limitations.join(" ")).toMatch(/days ago/);
  });

  it("reports consistency of the most recent observations", () => {
    const mixed = [true, false, true, false, true].map((safe, i) => ({ safe, occurredAt: iso(10 - i) }));
    expect(assessEvidence(mixed, null, NOW, DEFAULT_EVIDENCE_POLICY).consistency).toBe(0.6);
  });
});

describe("pressure-context profile", () => {
  const decision = (daysAgo: number, unsafe: boolean, contexts: string[]): ContextDecision => ({ classification: unsafe ? "unsafe" : "safe", contexts, occurredAt: iso(daysAgo) });

  it("finds a weakness specific to authority + urgency when other decisions are safe", () => {
    const decisions = [
      ...[1, 2, 3, 4].map((d) => decision(d, true, ["authority", "urgency"])),
      ...[5, 6, 7, 8, 9].map((d) => decision(d, false, ["familiarity"])),
      decision(10, false, ["urgency"]),
    ];
    const profile = contextProfile(decisions, NOW, DEFAULT_CONTEXT_POLICY, DEFAULT_EVIDENCE_POLICY);
    const pair = profile.pairs.find((p) => p.contexts.join("+") === "authority+urgency")!;
    expect(pair.pattern).toBe("harder_under_pressure");
    expect(pair.gap).toBe(1);
    expect(profile.weaknesses[0]!.contexts).toEqual(["authority", "urgency"]);
    expect(profile.weaknesses.some((w) => w.contexts.join() === "authority")).toBe(false);
  });

  it("does not report a pressure-specific weakness when the learner struggles everywhere", () => {
    const decisions = [
      ...[1, 2, 3, 4].map((d) => decision(d, true, ["authority", "urgency"])),
      ...[5, 6, 7, 8].map((d) => decision(d, true, ["familiarity"])),
    ];
    const profile = contextProfile(decisions, NOW, DEFAULT_CONTEXT_POLICY, DEFAULT_EVIDENCE_POLICY);
    expect(profile.weaknesses).toEqual([]);
    expect(profile.pairs.find((p) => p.contexts.join("+") === "authority+urgency")!.pattern).toBe("no_clear_difference");
  });

  it("marks thin evidence as insufficient instead of guessing", () => {
    const profile = contextProfile([decision(1, true, ["fear"]), decision(2, false, ["trust"])], NOW, DEFAULT_CONTEXT_POLICY, DEFAULT_EVIDENCE_POLICY);
    expect(profile.single.every((e) => e.pattern === "insufficient_evidence")).toBe(true);
    expect(profile.weaknesses).toEqual([]);
  });

  it("ignores decisions outside the lookback window and neutral decisions", () => {
    const profile = contextProfile(
      [decision(400, true, ["fear"]), { classification: "neutral", contexts: ["fear"], occurredAt: iso(1) }],
      NOW,
      DEFAULT_CONTEXT_POLICY,
      DEFAULT_EVIDENCE_POLICY,
    );
    expect(profile.baseline.decisions).toBe(0);
  });

  it("adds a high-ambiguity context only for highly ambiguous scenarios", () => {
    expect(decisionContexts(["trust"], 5)).toEqual(["trust", "high_ambiguity"]);
    expect(decisionContexts(["trust"], 3)).toEqual(["trust"]);
  });
});

const taxonomy = indexTaxonomy({
  ...testTaxonomy,
  behaviors: [
    ...testTaxonomy.behaviors,
    { id: "verified_in_band", name: "In-band", polarity: "unsafe", signal: "verification", description: "d" },
    { id: "incident_concealed", name: "Concealed", polarity: "unsafe", signal: "concealment", description: "d" },
  ],
});
const roles = behaviorRoles(taxonomy);
const context = (definition: ReturnType<typeof parse>): EngineContext => ({
  definition,
  behaviorSignals: new Map([...taxonomy.behaviors.values()].map((b) => [b.id, b.signal])),
});
const feedback = { whatHappened: "w", why: "y", nextTime: "n" };

const recoveryScenario = parse({
  schemaVersion: 1,
  key: "REC-001",
  title: "Recovery",
  summary: "s",
  domain: "phishing",
  audience: ["all_users"],
  estimatedMinutes: 2,
  learningObjectives: [{ id: "o", goal: "g", objective: "o", expectedOutcome: "e" }],
  targetSkills: ["phishing_recognition", "incident_reporting"],
  cues: ["urgency"],
  difficulty: { cueSubtlety: 2, contextRealism: 2, ambiguity: 2, urgencyPressure: 3, authorityPressure: 1, socialPressure: 1, technicalComplexity: 1 },
  context: { setting: "s" },
  entryNodeId: "mail",
  nodes: [
    {
      id: "mail",
      kind: "decision",
      artifact: { type: "narrative", title: "t", text: ["x"] },
      prompt: "?",
      cues: ["urgency"],
      inspectables: [{ id: "sender", kind: "sender", label: "Sender", reveals: "fake" }],
      options: [
        { id: "click", label: "Click", classification: "unsafe", behaviors: ["link_clicked"], skillEffects: [{ skill: "phishing_recognition", delta: -2 }], next: "after", feedback },
        { id: "ask-sender", label: "Reply to ask", classification: "unsafe", behaviors: ["verified_in_band"], skillEffects: [{ skill: "phishing_recognition", delta: -1 }], next: "end-bad", feedback },
        { id: "report", label: "Report", classification: "safe", behaviors: ["reported"], skillEffects: [{ skill: "phishing_recognition", delta: 2 }], next: "end-good", feedback },
      ],
    },
    {
      id: "after",
      kind: "decision",
      artifact: { type: "narrative", title: "t", text: ["Page asks for password"] },
      prompt: "?",
      cues: [],
      options: [
        { id: "report-now", label: "Report", classification: "safe", behaviors: ["reported"], skillEffects: [{ skill: "incident_reporting", delta: 2 }], next: "end-contained", feedback },
        { id: "hide", label: "Say nothing", classification: "unsafe", behaviors: ["incident_concealed"], skillEffects: [{ skill: "incident_reporting", delta: -2 }], next: "end-bad", feedback },
      ],
    },
    { id: "end-good", kind: "end", outcome: "secure", title: "t", summary: "s" },
    { id: "end-contained", kind: "end", outcome: "contained", title: "t", summary: "s" },
    { id: "end-bad", kind: "end", outcome: "compromised", title: "t", summary: "s" },
  ],
});

function play(commands: SessionCommand[]): SessionState {
  const ctx = context(recoveryScenario);
  let state = initialState();
  let t = 0;
  for (const command of [{ type: "start", origin: "library" } as SessionCommand, ...commands]) {
    state = execute(ctx, state, command, new Date(NOW.getTime() + (t += 5) * 1000)).state;
    if (state.awaitingContinue) state = execute(ctx, state, { type: "continue" }, new Date(NOW.getTime() + (t += 5) * 1000)).state;
  }
  return state;
}

describe("decision path and recovery", () => {
  it("records a full recovery: mistake, then stop and report", () => {
    const path = analyzeSessionPath(recoveryScenario, play([{ type: "select_option", optionId: "click" }, { type: "select_option", optionId: "report-now" }]), roles)!;
    expect(path.firstDecision).toBe("unsafe");
    expect(path.recovery).toMatchObject({ opportunity: true, detected: true, stopped: true, reported: true, concealed: false, contained: true, outcome: "recovered" });
    expect(path.consequence).toBe("contained");
  });

  it("records concealment after a mistake as not recovered", () => {
    const path = analyzeSessionPath(recoveryScenario, play([{ type: "select_option", optionId: "click" }, { type: "select_option", optionId: "hide" }]), roles)!;
    expect(path.recovery).toMatchObject({ opportunity: true, detected: false, reported: false, concealed: true, outcome: "not_recovered" });
  });

  it("excludes mistakes with no later choice from recovery denominators", () => {
    const path = analyzeSessionPath(recoveryScenario, play([{ type: "select_option", optionId: "ask-sender" }]), roles)!;
    expect(path.verification).toBe("in_band");
    expect(path.recovery.outcome).toBe("no_opportunity");
    expect(path.recovery.opportunity).toBe(false);
  });

  it("detects the knowing-doing gap: warning inspected, unsafe choice anyway", () => {
    const path = analyzeSessionPath(recoveryScenario, play([{ type: "inspect", inspectableId: "sender" }, { type: "select_option", optionId: "click" }, { type: "select_option", optionId: "report-now" }]), roles)!;
    expect(path.signalInspected).toBe(true);
    expect(path.knowingDoingGap).toBe(true);
    const safe = analyzeSessionPath(recoveryScenario, play([{ type: "inspect", inspectableId: "sender" }, { type: "select_option", optionId: "report" }]), roles)!;
    expect(safe.knowingDoingGap).toBe(false);
    expect(safe.recovery.outcome).toBe("no_mistake");
  });

  it("returns nothing for a session that did not complete", () => {
    expect(analyzeSessionPath(recoveryScenario, initialState(), roles)).toBeNull();
  });

  it("measures how much of a scenario can observe recovery", () => {
    expect(recoveryCoverage(recoveryScenario, roles)).toEqual({ unsafeOptions: 2, withRecoveryStep: 1, share: 0.5 });
  });
});

describe("scenario intelligence", () => {
  const base = (key: string, overrides: Partial<ScenarioProfileInput> = {}): ScenarioProfileInput => ({
    key,
    title: key,
    domain: "phishing",
    challengeLevel: 2,
    targetSkills: ["phishing_recognition"],
    cues: ["urgency"],
    recoveryCoverage: 1,
    sessions: [],
    unsafeChoices: [],
    ...overrides,
  });

  it("computes point-biserial correlation", () => {
    expect(pointBiserial([[true, 1], [false, 0], [true, 1], [false, 0]])).toBe(1);
    expect(pointBiserial([[true, 0.5], [false, 0.5]])).toBeNull();
  });

  it("flags a scenario that stronger decision-makers fail more often", () => {
    const sessions = Array.from({ length: 30 }, (_, i) => ({ firstDecisionSafe: i % 2 === 0, restScore: i % 2 === 0 ? 0.3 : 0.9 }));
    const [result] = scenarioIntelligence([base("A-001", { sessions })]);
    expect(result!.discrimination).toBeLessThan(0);
    expect(result!.flags).toContain("negative_discrimination");
  });

  it("withholds discrimination until enough sessions exist", () => {
    const sessions = Array.from({ length: 5 }, () => ({ firstDecisionSafe: true, restScore: 0.8 }));
    const [result] = scenarioIntelligence([base("A-001", { sessions })]);
    expect(result!.discrimination).toBeNull();
    expect(result!.flags).toContain("insufficient_data");
  });

  it("finds concentrated failures, near-duplicates and scenarios that cannot measure recovery", () => {
    const sessions = Array.from({ length: 25 }, (_, i) => ({ firstDecisionSafe: i > 10, restScore: i / 25 }));
    const results = scenarioIntelligence([
      base("A-001", { sessions, unsafeChoices: [{ optionId: "click", label: "Click", count: 18 }, { optionId: "reply", label: "Reply", count: 2 }] }),
      base("A-002", { recoveryCoverage: 0 }),
      base("B-001", { domain: "bec", targetSkills: ["authority_resistance"], cues: ["authority"], challengeLevel: 4 }),
    ]);
    const a = results.find((r) => r.key === "A-001")!;
    expect(a.failureConcentration).toMatchObject({ optionId: "click", share: 0.9 });
    expect(a.flags).toEqual(expect.arrayContaining(["concentrated_failure", "possibly_redundant"]));
    expect(a.mostSimilar).toEqual({ key: "A-002", similarity: 1 });
    expect(results.find((r) => r.key === "A-002")!.flags).toContain("no_recovery_measurement");
    expect(results.find((r) => r.key === "B-001")!.flags).not.toContain("possibly_redundant");
  });
});
