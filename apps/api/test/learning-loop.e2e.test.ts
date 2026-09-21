import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many, one } from "../src/db/db.js";
import { createHarness, playSession, type Client, type Harness } from "./harness.js";

/**
 * End-to-end (API level) proof of the product loop (docs/ARCHITECTURE.md §K, brief §34):
 * enter scenario → decide → recorded → skill evidence → skill state → targeted next scenario → explanation
 * → improvement measured over time.
 */

let h: Harness;
let learner: Client;
let learnerId: string;

beforeAll(async () => {
  h = await createHarness();
  learnerId = await h.createUser({ email: "sam@test.local", roles: ["learner"], segments: ["all_users", "finance"] });
  learner = await h.login("sam@test.local");
});
afterAll(async () => h?.close());

describe("the SIMULATE → OBSERVE → SCORE → PROFILE → ADAPT → RETRAIN → REASSESS loop", () => {
  let firstSessionId: string;

  it("offers a new learner an explained baseline recommendation", async () => {
    const home = (await learner.get("/api/learner/home")).json();
    expect(home.recommendation.primaryRule).toBe("R4_BASELINE_COVERAGE");
    expect(home.recommendation.explanation).toMatch(/enough evidence/i);
    expect(home.skillSnapshot.assessedSkills).toBe(0);
  });

  it("starts a realistic scenario without leaking the answers to the browser", async () => {
    const response = await learner.post("/api/sessions", { scenarioKey: "BEC-001" });
    expect(response.statusCode).toBe(201);
    const { sessionId, view } = response.json();
    firstSessionId = sessionId;
    expect(view.step.artifact.type).toBe("email");
    const body = response.body;
    expect(body).not.toContain("classification");
    expect(body).not.toContain("skillEffects");
    expect(body).not.toContain("whatHappened");
  });

  it("rejects stale commands (optimistic concurrency)", async () => {
    const response = await learner.post(`/api/sessions/${firstSessionId}/commands`, { expectedSeq: 0, command: { type: "continue" } });
    expect(response.statusCode).toBe(409);
  });

  it("records inspections and decisions as append-only events", async () => {
    const { view } = (await learner.get(`/api/sessions/${firstSessionId}`)).json();
    h.clock.advance(20_000);
    const inspected = (await learner.post(`/api/sessions/${firstSessionId}/commands`, { expectedSeq: view.seq, command: { type: "inspect", inspectableId: "ceo-sender" } })).json().view;
    expect(inspected.step.inspectables.find((i: { id: string }) => i.id === "ceo-sender").reveals).toMatch(/lookalike|مشابه/i);

    h.clock.advance(30_000);
    const decided = (await learner.post(`/api/sessions/${firstSessionId}/commands`, { expectedSeq: inspected.seq, command: { type: "select_option", optionId: "pay-now" } })).json().view;
    expect(decided.feedback.classification).toBe("unsafe");
    expect(decided.feedback.content.nextTime).toMatch(/verify|راستی‌آزمایی|تایید/i);

    h.clock.advance(10_000);
    const done = (await learner.post(`/api/sessions/${firstSessionId}/commands`, { expectedSeq: decided.seq, command: { type: "continue" } })).json().view;
    expect(done.status).toBe("completed");
    expect(done.end.outcome).toBe("compromised");

    const events = await many<{ event_type: string }>(h.pool, "SELECT event_type FROM session_events WHERE session_id = $1 ORDER BY seq", [firstSessionId]);
    expect(events.map((e) => e.event_type)).toEqual(["scenario_started", "node_viewed", "sender_inspected", "option_selected", "feedback_viewed", "node_viewed", "scenario_completed"]);
    await expect(h.pool.query("UPDATE session_events SET event_type = 'report_attempted' WHERE session_id = $1", [firstSessionId])).rejects.toThrow(/append-only/);
    await expect(h.pool.query("DELETE FROM session_events WHERE session_id = $1", [firstSessionId])).rejects.toThrow(/append-only/);
  });

  it("scores the decision into explainable skill evidence and a debrief", async () => {
    const decision = await one<{ classification: string; behaviors: string[]; decision_ms: number; inspected_before: boolean }>(
      h.pool,
      "SELECT classification, behaviors, decision_ms, inspected_before FROM decision_facts WHERE session_id = $1 AND is_choice",
      [firstSessionId],
    );
    expect(decision).toEqual({ classification: "unsafe", behaviors: ["payment_executed"], decision_ms: 50_000, inspected_before: true });
    const evidence = await many<{ skill_id: string; delta: number }>(h.pool, "SELECT skill_id, delta FROM skill_evidence WHERE session_id = $1 ORDER BY skill_id", [firstSessionId]);
    expect(evidence).toEqual([
      { skill_id: "authority_resistance", delta: -2 },
      { skill_id: "independent_verification", delta: -2 },
      { skill_id: "suspicious_request_recognition", delta: -2 },
      { skill_id: "urgency_resistance", delta: -2 },
    ]);
    const debrief = (await learner.get(`/api/sessions/${firstSessionId}/debrief`)).json();
    expect(debrief.result.outcome).toBe("unsafe_action");
    expect(debrief.decisions[0].safestAlternative.optionId).toBe("call-directory");
    expect(debrief.trainingModules.map((m: { id: string }) => m.id)).toContain("verify_urgent_requests");
  });

  it("adapts: the next recommendation targets the demonstrated weakness and explains why", async () => {
    h.clock.advance(3600_000);
    const home = (await learner.get("/api/learner/home")).json();
    const rec = home.recommendation;
    expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
    expect(rec.scenario.key).not.toBe("BEC-001");
    expect(rec.explanation).toMatch(/Urgent Finance Request|درخواست مالی فوری/);
    expect(rec.trainingModule.id).toBe("verify_urgent_requests");
    const why = (await learner.get(`/api/learner/recommendations/${rec.id}`)).json();
    expect(why.ruleTrace[0]).toMatchObject({ rule: "R1_REMEDIATION_REASSESSMENT", matched: true });
    expect(why.candidateScores.length).toBeGreaterThan(0);
  });

  it("retrains and reassesses: repeated safe practice improves the skill state over time", async () => {
    await learner.post("/api/training/verify_urgent_requests/complete");
    for (let i = 0; i < 4; i++) {
      h.clock.advance(3 * 86_400_000);
      const rec = (await learner.get("/api/learner/home")).json().recommendation;
      const started = (await learner.post("/api/sessions", { recommendationId: rec.id })).json();
      await playSession(learner, h, started.sessionId, "safe");
    }
    const profile = (await learner.get("/api/learner/profile")).json();
    const independent = profile.skills.find((s: { id: string }) => s.id === "independent_verification");
    expect(independent.evidenceCount).toBeGreaterThanOrEqual(3);
    expect(["developing", "proficient", "strong"]).toContain(independent.level);
    expect(independent.explanation).toMatch(/safe|امن/);
    expect(independent.history.length).toBeGreaterThanOrEqual(2);
    const started = await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM scenario_sessions WHERE user_id = $1 AND origin = 'recommended'", [learnerId]);
    expect(started.n).toBe(4);
  });

  it("marks inactive sessions as abandoned with an event", async () => {
    const started = (await learner.post("/api/sessions", { scenarioKey: "PHISH-001" })).json();
    h.clock.advance(30 * 3600_000);
    await learner.get("/api/learner/home");
    const session = await one<{ status: string }>(h.pool, "SELECT status FROM scenario_sessions WHERE id = $1", [started.sessionId]);
    expect(session.status).toBe("abandoned");
    const last = await one<{ event_type: string; metadata: { reason: string } }>(h.pool, "SELECT event_type, metadata FROM session_events WHERE session_id = $1 ORDER BY seq DESC LIMIT 1", [started.sessionId]);
    expect(last).toEqual({ event_type: "scenario_abandoned", metadata: { reason: "inactivity" } });
  });

  it("prevents learners from reading other learners' sessions", async () => {
    await h.createUser({ email: "other@test.local", roles: ["learner"] });
    const other = await h.login("other@test.local");
    expect((await other.get(`/api/sessions/${firstSessionId}`)).statusCode).toBe(404);
    expect((await other.get(`/api/sessions/${firstSessionId}/debrief`)).statusCode).toBe(404);
  });

  it("rebuilds all derived data deterministically from raw events", async () => {
    const snapshot = async () => ({
      facts: await many(h.pool, "SELECT session_event_id, classification, behaviors, cues, decision_ms FROM decision_facts ORDER BY session_event_id"),
      evidence: await many(h.pool, "SELECT session_event_id, skill_id, delta FROM skill_evidence ORDER BY session_event_id, skill_id"),
      results: await many(h.pool, "SELECT session_id, outcome, safe_count, unsafe_count FROM session_results ORDER BY session_id"),
      snapshots: await many(h.pool, "SELECT session_id, skill_id, level, estimate FROM skill_state_snapshots ORDER BY session_id, skill_id"),
    });
    const before = await snapshot();
    const { rebuildDerived } = await import("../src/projection/rebuild.js");
    await rebuildDerived(h.services);
    expect(await snapshot()).toEqual(before);
  });
});
