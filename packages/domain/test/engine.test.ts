import { describe, expect, it } from "vitest";
import {
  buildDebrief,
  buildPublicView,
  decide,
  decisionFacts,
  EngineError,
  execute,
  initialState,
  replay,
  sessionResult,
  type EngineContext,
  type SessionState,
} from "../src/index.js";
import { behaviorSignals, parse } from "./fixtures.js";

const definition = parse({
  schemaVersion: 1,
  key: "TEST-001",
  title: "Branching test",
  summary: "s",
  domain: "phishing",
  audience: ["all_users"],
  estimatedMinutes: 3,
  learningObjectives: [{ id: "o", goal: "g", objective: "o", expectedOutcome: "e" }],
  targetSkills: ["phishing_recognition", "incident_reporting", "link_verification"],
  cues: ["urgency"],
  difficulty: { cueSubtlety: 2, contextRealism: 2, ambiguity: 2, urgencyPressure: 3, authorityPressure: 1, socialPressure: 1, technicalComplexity: 1 },
  context: { setting: "s" },
  entryNodeId: "email",
  nodes: [
    {
      id: "email",
      kind: "decision",
      artifact: {
        type: "email",
        from: { name: "IT", address: "it@evil.example" },
        to: "you@example.com",
        subject: "Urgent",
        receivedAt: "09:00",
        body: ["Click now"],
        links: [{ id: "l1", text: "Click", displayedUrl: "https://good.example", actualUrl: "https://evil.example/login" }],
      },
      prompt: "What do you do?",
      cues: ["urgency"],
      inspectables: [{ id: "link-check", kind: "link", targetRef: "l1", label: "Link", reveals: "evil.example" }],
      options: [
        {
          id: "click",
          label: "Click",
          classification: "unsafe",
          behaviors: ["link_clicked"],
          scoreDelta: -2,
          skillEffects: [{ skill: "phishing_recognition", delta: -2 }],
          next: "end-bad",
          feedback: { whatHappened: "w", why: "y", nextTime: "n" },
        },
        {
          id: "report",
          label: "Report",
          classification: "safe",
          behaviors: ["reported"],
          scoreDelta: 2,
          skillEffects: [{ skill: "incident_reporting", delta: 2 }],
          setFlags: ["reported"],
          next: { branches: [{ when: { inspected: "link-check" }, goto: "thanks-inspected" }], otherwise: "thanks" },
          feedback: { whatHappened: "w", why: "y", nextTime: "n" },
        },
        {
          id: "secret",
          label: "Only after inspecting",
          availableWhen: { inspected: "link-check" },
          classification: "safe",
          behaviors: ["verified_independent_channel"],
          skillEffects: [{ skill: "link_verification", delta: 2 }],
          next: "end-good",
          feedback: { whatHappened: "w", why: "y", nextTime: "n" },
        },
      ],
    },
    {
      id: "thanks",
      kind: "decision",
      artifact: { type: "narrative", title: "t", text: ["Thanks"] },
      prompt: "Continue",
      options: [{ id: "continue", label: "Continue", classification: "neutral", next: "end-good" }],
    },
    {
      id: "thanks-inspected",
      kind: "decision",
      artifact: { type: "narrative", title: "t", text: ["Thanks, and nice inspection"] },
      prompt: "Continue",
      options: [{ id: "continue", label: "Continue", classification: "neutral", next: "end-good" }],
    },
    { id: "end-bad", kind: "end", outcome: "compromised", title: "Bad", summary: "s" },
    { id: "end-good", kind: "end", outcome: "secure", title: "Good", summary: "s" },
  ],
});

const context: EngineContext = { definition, behaviorSignals };
const t0 = new Date("2026-01-01T09:00:00.000Z");
const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

function run(commands: Array<[Parameters<typeof decide>[2], number]>): { state: SessionState; events: ReturnType<typeof decide> } {
  let state = initialState();
  const events: ReturnType<typeof decide> = [];
  for (const [command, second] of commands) {
    const result = execute(context, state, command, at(second));
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

describe("scenario engine", () => {
  it("starts at the entry node and records start events", () => {
    const { state, events } = run([[{ type: "start", origin: "library" }, 0]]);
    expect(events.map((e) => e.type)).toEqual(["scenario_started", "node_viewed"]);
    expect(state.status).toBe("in_progress");
    expect(state.currentNodeId).toBe("email");
  });

  it("records an unsafe decision with server-measured decision time, then waits for feedback acknowledgement", () => {
    const { state, events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "click" }, 12],
    ]);
    const selected = events.find((e) => e.type === "option_selected")!;
    expect(selected.metadata.decisionMs).toBe(12_000);
    expect(state.awaitingContinue).toEqual({ nodeId: "email", optionId: "click", nextNodeId: "end-bad" });
    expect(state.status).toBe("in_progress");
  });

  it("completes after continue, with feedback_viewed and scenario_completed events", () => {
    const { state, events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "click" }, 5],
      [{ type: "continue" }, 9],
    ]);
    expect(events.map((e) => e.type)).toEqual([
      "scenario_started",
      "node_viewed",
      "option_selected",
      "feedback_viewed",
      "node_viewed",
      "scenario_completed",
    ]);
    expect(state.status).toBe("completed");
    expect(state.endNodeId).toBe("end-bad");
  });

  it("emits report_attempted for options with a report behavior", () => {
    const { events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "report" }, 3],
    ]);
    expect(events.map((e) => e.type)).toContain("report_attempted");
  });

  it("follows conditional branches based on inspections", () => {
    const withoutInspect = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "report" }, 3],
      [{ type: "continue" }, 4],
    ]);
    expect(withoutInspect.state.currentNodeId).toBe("thanks");

    const withInspect = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "inspect", inspectableId: "link-check" }, 2],
      [{ type: "select_option", optionId: "report" }, 3],
      [{ type: "continue" }, 4],
    ]);
    expect(withInspect.state.currentNodeId).toBe("thanks-inspected");
    expect(withInspect.state.decisions[0]!.inspectedBefore).toEqual(["link-check"]);
  });

  it("auto-advances neutral options without feedback", () => {
    const { state } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "report" }, 3],
      [{ type: "continue" }, 4],
      [{ type: "select_option", optionId: "continue" }, 6],
    ]);
    expect(state.status).toBe("completed");
    expect(state.awaitingContinue).toBeNull();
  });

  it("hides conditional options until their condition is met", () => {
    let { state } = run([[{ type: "start", origin: "library" }, 0]]);
    expect(() => decide(context, state, { type: "select_option", optionId: "secret" }, at(1))).toThrowError(EngineError);
    ({ state } = execute(context, state, { type: "inspect", inspectableId: "link-check" }, at(2)));
    expect(decide(context, state, { type: "select_option", optionId: "secret" }, at(3))[0]!.optionId).toBe("secret");
  });

  it("treats repeated inspection as idempotent", () => {
    const { events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "inspect", inspectableId: "link-check" }, 1],
      [{ type: "inspect", inspectableId: "link-check" }, 2],
    ]);
    expect(events.filter((e) => e.type === "link_inspected")).toHaveLength(1);
  });

  it("rejects invalid commands with typed errors", () => {
    const { state } = run([[{ type: "start", origin: "library" }, 0]]);
    expect(() => decide(context, initialState(), { type: "continue" }, at(1))).toThrow(/not started/);
    expect(() => decide(context, state, { type: "select_option", optionId: "nope" }, at(1))).toThrow(/does not exist/);
    expect(() => decide(context, state, { type: "continue" }, at(1))).toThrow(/no feedback/);
    const afterSelect = execute(context, state, { type: "select_option", optionId: "click" }, at(2)).state;
    expect(() => decide(context, afterSelect, { type: "select_option", optionId: "report" }, at(3))).toThrow(/already made/);
  });

  it("rejects commands after completion or abandonment", () => {
    const abandoned = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "abandon", reason: "learner_exit" }, 1],
    ]).state;
    expect(abandoned.status).toBe("abandoned");
    expect(() => decide(context, abandoned, { type: "inspect", inspectableId: "link-check" }, at(2))).toThrow(/abandoned/);
  });

  it("replays events into an identical state (determinism)", () => {
    const { state, events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "inspect", inspectableId: "link-check" }, 2],
      [{ type: "select_option", optionId: "report" }, 3],
      [{ type: "continue" }, 4],
      [{ type: "select_option", optionId: "continue" }, 6],
    ]);
    expect(replay(context, events)).toEqual(state);
  });

  it("rejects out-of-order event sequences during replay", () => {
    const { events } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "click" }, 2],
    ]);
    expect(() => replay(context, [events[0]!, events[2]!])).toThrow(/seq/);
  });
});

describe("public view", () => {
  it("never exposes classifications, skill effects, unrevealed inspections or real link targets before a decision", () => {
    const { state } = run([[{ type: "start", origin: "library" }, 0]]);
    const view = buildPublicView(definition, state);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain("evil.example/login");
    expect(serialized).not.toContain("classification");
    expect(serialized).not.toContain("skillEffects");
    expect(serialized).not.toContain("scoreDelta");
    expect(view.step!.inspectables[0]!.reveals).toBeNull();
    expect(view.step!.options.map((o) => o.id)).toEqual(["click", "report"]);
  });

  it("reveals inspection results after inspecting and feedback after deciding", () => {
    const { state } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "inspect", inspectableId: "link-check" }, 1],
      [{ type: "select_option", optionId: "click" }, 2],
    ]);
    const view = buildPublicView(definition, state);
    expect(view.step!.inspectables[0]!.reveals).toBe("evil.example");
    expect(view.feedback!.classification).toBe("unsafe");
    expect(view.step!.options).toEqual([]);
  });
});

describe("scoring", () => {
  it("produces decision facts, an explainable session result and a debrief", () => {
    const { state } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "click" }, 4],
      [{ type: "continue" }, 6],
    ]);
    const facts = decisionFacts(definition, state);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ classification: "unsafe", behaviors: ["link_clicked"], cues: ["urgency"], decisionMs: 4000 });
    const result = sessionResult(definition, state, facts);
    expect(result).toMatchObject({ unsafeCount: 1, safeCount: 0, outcome: "unsafe_action", endOutcome: "compromised" });
    const debrief = buildDebrief(definition, state);
    expect(debrief.decisions[0]!.safestAlternative).toEqual({ optionId: "report", label: "Report" });
  });

  it("excludes neutral continue steps from the session outcome", () => {
    const { state } = run([
      [{ type: "start", origin: "library" }, 0],
      [{ type: "select_option", optionId: "report" }, 3],
      [{ type: "continue" }, 4],
      [{ type: "select_option", optionId: "continue" }, 6],
    ]);
    const result = sessionResult(definition, state, decisionFacts(definition, state));
    expect(result).toMatchObject({ safeCount: 1, neutralCount: 1, outcome: "secure_handling" });
  });
});
