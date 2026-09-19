import { describe, expect, it } from "vitest";
import { challengeLevel, deriveScenarioMetadata, validateScenario, type ScenarioDefinitionInput } from "../src/index.js";
import { parse, simpleScenario, taxonomyIndex } from "./fixtures.js";

const context = { taxonomy: taxonomyIndex, maxAbsDelta: 3 };
const clone = (s: ScenarioDefinitionInput): any => structuredClone(s);

describe("scenario validation", () => {
  it("accepts a well-formed scenario", () => {
    const result = validateScenario(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }), context);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("reports structural schema errors with paths", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    delete doc.entryNodeId;
    doc.key = "bad key";
    const result = validateScenario(doc, context);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["key", "entryNodeId"]));
  });

  it("detects unknown references, unreachable nodes, unknown next nodes and missing feedback", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes[0].options[0].next = "missing";
    doc.nodes[0].options[1].feedback = undefined;
    doc.nodes[0].options[1].skillEffects.push({ skill: "made_up_skill", delta: 1 });
    doc.nodes[0].options[0].behaviors = ["mystery"];
    doc.nodes.push({ id: "orphan", kind: "end", outcome: "neutral", title: "o", summary: "s" });
    const codes = validateScenario(doc, context).errors.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(["unknown_next_node", "missing_feedback", "unknown_skill", "unknown_behavior"]));
  });

  it("detects cycles and unreachable nodes", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes.splice(2, 0, {
      id: "n2",
      kind: "decision",
      artifact: { type: "narrative", title: "t", text: ["x"] },
      prompt: "p",
      options: [{ id: "back", label: "Back", classification: "neutral", next: "n1" }],
    });
    doc.nodes[0].options[0].next = "n2";
    expect(validateScenario(doc, context).errors.map((e) => e.code)).toContain("cycle");

    const orphaned = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    orphaned.nodes[0].options[0].next = "end-good";
    expect(validateScenario(orphaned, context).errors.map((e) => e.code)).toContain("unreachable_node");
  });

  it("enforces skill effects within target skills and the configured delta range", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes[0].options[1].skillEffects = [
      { skill: "authority_resistance", delta: 2 },
      { skill: "urgency_resistance", delta: 5 },
    ];
    const codes = validateScenario(doc, context).errors.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(["skill_not_targeted", "delta_out_of_range"]));
  });

  it("requires node cues to be declared and warns on unused declarations", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes[0].cues = ["authority"];
    const result = validateScenario(doc, context);
    expect(result.errors.map((e) => e.code)).toContain("undeclared_cue");
    expect(result.warnings.map((e) => e.code)).toContain("unused_cue");
  });

  it("rejects conditions that reference unknown inspectables", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes[0].options[1].next = { branches: [{ when: { inspected: "ghost" }, goto: "end-good" }], otherwise: "end-good" };
    expect(validateScenario(doc, context).errors.map((e) => e.code)).toContain("unknown_condition_ref");
  });

  it("warns when effects contradict classification", () => {
    const doc = clone(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 2 }));
    doc.nodes[0].options[0].skillEffects = [{ skill: "urgency_resistance", delta: 1 }, { skill: "phishing_recognition", delta: -1 }];
    expect(validateScenario(doc, context).warnings.map((w) => w.code)).toContain("effect_polarity");
  });
});

describe("difficulty model", () => {
  it("derives challenge level from multiple dimensions, using the strongest psychological pressure", () => {
    expect(challengeLevel({ cueSubtlety: 1, contextRealism: 1, ambiguity: 1, urgencyPressure: 5, authorityPressure: 1, socialPressure: 1, technicalComplexity: 1 })).toBe(2);
    expect(challengeLevel({ cueSubtlety: 5, contextRealism: 5, ambiguity: 4, urgencyPressure: 2, authorityPressure: 4, socialPressure: 1, technicalComplexity: 3 })).toBe(4);
  });

  it("derives metadata: decision points and measurable behaviors", () => {
    const meta = deriveScenarioMetadata(parse(simpleScenario({ key: "AAA-001", cues: ["urgency"], level: 3 })));
    expect(meta.challengeLevel).toBe(3);
    expect(meta.decisionPoints).toBe(1);
    expect(meta.measurableBehaviors).toEqual(["link_clicked", "verified_independent_channel"]);
  });
});
