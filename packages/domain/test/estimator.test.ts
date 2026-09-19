import { describe, expect, it } from "vitest";
import { computeSkillState, describeSkillState, type EvidenceItem } from "../src/index.js";
import { config } from "./fixtures.js";

const model = config.skillModel;
const asOf = new Date("2026-06-01T12:00:00.000Z");
const daysAgo = (d: number) => new Date(asOf.getTime() - d * 86_400_000).toISOString();
const ev = (delta: number, days: number, cues: string[] = []): EvidenceItem => ({ skillId: "urgency_resistance", delta, occurredAt: daysAgo(days), cues });

describe("skill estimator", () => {
  it("reports insufficient evidence with no or few observations", () => {
    expect(computeSkillState("urgency_resistance", [], asOf, model)).toMatchObject({ level: "insufficient_evidence", estimate: null, evidenceCount: 0 });
    const two = computeSkillState("urgency_resistance", [ev(2, 3), ev(2, 2)], asOf, model);
    expect(two.level).toBe("insufficient_evidence");
    expect(two.estimate).toBeGreaterThan(0.5);
  });

  it("classifies repeated failures as emerging and repeated successes as strong", () => {
    expect(computeSkillState("urgency_resistance", [ev(-2, 5), ev(-2, 4), ev(-2, 3)], asOf, model).level).toBe("emerging");
    expect(computeSkillState("urgency_resistance", [ev(2, 5), ev(2, 4), ev(3, 3), ev(2, 2)], asOf, model).level).toBe("strong");
  });

  it("weights recent evidence more than old evidence", () => {
    const oldBadNewGood = computeSkillState("urgency_resistance", [ev(-3, 400), ev(-3, 390), ev(2, 2), ev(2, 1)], asOf, model);
    const oldGoodNewBad = computeSkillState("urgency_resistance", [ev(2, 400), ev(2, 390), ev(-3, 2), ev(-3, 1)], asOf, model);
    expect(oldBadNewGood.estimate!).toBeGreaterThan(oldGoodNewBad.estimate!);
  });

  it("detects improvement and decline trends", () => {
    const improving = computeSkillState("urgency_resistance", [ev(-2, 30), ev(-2, 25), ev(-2, 20), ev(2, 3), ev(2, 2), ev(2, 1)], asOf, model);
    expect(improving.trend).toBe("improving");
    const declining = computeSkillState("urgency_resistance", [ev(2, 30), ev(2, 25), ev(2, 20), ev(-2, 3), ev(-2, 2), ev(-2, 1)], asOf, model);
    expect(declining.trend).toBe("declining");
  });

  it("marks skills as stale after the configured period", () => {
    const state = computeSkillState("urgency_resistance", [ev(2, 120), ev(2, 110), ev(2, 100)], asOf, model);
    expect(state.stale).toBe(true);
    expect(computeSkillState("urgency_resistance", [ev(2, 10), ev(2, 9), ev(2, 8)], asOf, model).stale).toBe(false);
  });

  it("ignores evidence after the as-of time (supports historical recomputation)", () => {
    const state = computeSkillState("urgency_resistance", [ev(-2, 10), { ...ev(2, 0), occurredAt: new Date(asOf.getTime() + 1000).toISOString() }], asOf, model);
    expect(state.evidenceCount).toBe(1);
  });

  it("explains its belief with counts and cue patterns, not a bare number", () => {
    const state = computeSkillState("urgency_resistance", [ev(-2, 10, ["urgency", "authority"]), ev(-2, 5, ["urgency", "authority"]), ev(2, 1, ["urgency"])], asOf, model);
    expect(state.explanation).toMatchObject({ observations: 3, safeObservations: 1, unsafeObservations: 2 });
    expect(state.explanation.cuesInUnsafe[0]).toEqual({ cue: "authority", count: 2 });
    const text = describeSkillState(state, { skill: "Urgency Resistance", cue: (c) => c[0]!.toUpperCase() + c.slice(1) }, asOf);
    expect(text).toContain("3 observed decisions");
    expect(text).toContain("authority and urgency");
  });

  it("is deterministic", () => {
    const evidence = [ev(-2, 10), ev(1, 5), ev(2, 1)];
    expect(computeSkillState("urgency_resistance", evidence, asOf, model)).toEqual(computeSkillState("urgency_resistance", [...evidence].reverse(), asOf, model));
  });
});
