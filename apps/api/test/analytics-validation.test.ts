import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many, one } from "../src/db/db.js";
import { mulberry32, SimulatedLearner } from "../src/demo/simulation.js";
import { createHarness, playSession, type Client, type Harness } from "./harness.js";

/**
 * Cross-checks the reporting layer against independent SQL over the same evidence: denominators,
 * duplicate protection, aggregation, outlier handling and privacy thresholds.
 */

let h: Harness;
let admin: Client;
const DAY = 86_400_000;

beforeAll(async () => {
  h = await createHarness();
  await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 3");
  const start = new Date(h.clock.now.getTime());
  h.clock.now = new Date(start.getTime() + 120 * DAY);

  for (let i = 0; i < 6; i++) {
    const id = await h.createUser({ email: `m${i}@test.local`, roles: ["learner"], department: i < 3 ? "Finance" : "Operations", segments: ["all_users", "finance"] });
    const user = await one<{ department_id: string }>(h.pool, "SELECT department_id FROM users WHERE id = $1", [id]);
    const sim = new SimulatedLearner(
      h.services,
      { userId: id, departmentId: user.department_id, jobRole: "Staff", audienceSegments: ["all_users", "finance"], base: 0.4 + i * 0.08, cueAdjustments: {}, learningRate: 0.05 },
      mulberry32(500 + i),
    );
    await sim.simulatePeriod(start, new Date(start.getTime() + 110 * DAY), { meanGapDays: 14 });
  }
  await h.createUser({ email: "admin@test.local", roles: ["program_admin"], department: "IT" });
  admin = await h.login("admin@test.local");
}, 300_000);
afterAll(async () => h?.close());

const report = async (query = "?from=2026-01-01") => (await admin.get(`/api/reports/program${query}`)).json();

describe("metric definitions match independent SQL", () => {
  it("safe/unsafe decision rates use classified choices only", async () => {
    const api = (await report()).behavior;
    const sql = await one<{ decisions: number; safe: number; unsafe: number }>(
      h.pool,
      `SELECT count(*)::int AS decisions, count(*) FILTER (WHERE classification = 'safe')::int AS safe,
              count(*) FILTER (WHERE classification = 'unsafe')::int AS unsafe
         FROM decision_facts WHERE is_choice AND classification <> 'neutral'`,
    );
    expect(api.decisions).toBe(sql.decisions);
    expect(api.safeDecisionRate).toBeCloseTo(sql.safe / sql.decisions, 3);
    expect(api.unsafeDecisionRate).toBeCloseTo(sql.unsafe / sql.decisions, 3);
    expect(api.safeDecisionRate + api.partiallySafeDecisionRate + api.unsafeDecisionRate).toBeCloseTo(1, 2);
  });

  it("behavior rates use opportunity denominators, never all sessions", async () => {
    const api = (await report()).behavior;
    const sessions = await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM scenario_sessions");
    const opportunities = await one<{ click: number; report: number }>(
      h.pool,
      `SELECT count(DISTINCT s.id) FILTER (WHERE v.measurable_behaviors && ARRAY['link_clicked','attachment_opened'])::int AS click,
              count(DISTINCT s.id) FILTER (WHERE 'reported' = ANY(v.measurable_behaviors))::int AS report
         FROM scenario_sessions s JOIN scenario_versions v ON v.id = s.scenario_version_id
        WHERE EXISTS (SELECT 1 FROM decision_facts f WHERE f.session_id = s.id AND f.is_choice)`,
    );
    expect(api.clickRate.opportunities).toBe(opportunities.click);
    expect(api.reportRate.opportunities).toBe(opportunities.report);
    expect(api.clickRate.opportunities).toBeLessThanOrEqual(sessions.n);
    expect(api.clickRate.sessions).toBeLessThanOrEqual(api.clickRate.opportunities);
    expect(api.reportRate.rate).toBeLessThanOrEqual(1);
  });

  it("records exactly one decision fact per option_selected event", async () => {
    const duplicates = await many<{ session_event_id: number }>(
      h.pool,
      "SELECT session_event_id FROM decision_facts GROUP BY session_event_id HAVING count(*) > 1",
    );
    expect(duplicates).toEqual([]);
    const counts = await one<{ events: number; facts: number }>(
      h.pool,
      `SELECT (SELECT count(*) FROM session_events WHERE event_type = 'option_selected')::int AS events,
              (SELECT count(*) FROM decision_facts)::int AS facts`,
    );
    expect(counts.facts).toBe(counts.events);
  });

  it("monthly trend participants never exceed period participants and months are unique", async () => {
    const data = await report();
    const months = data.trend.map((t: { month: string }) => t.month);
    expect(new Set(months).size).toBe(months.length);
    const visible = data.trend.filter((t: { suppressed: boolean }) => !t.suppressed);
    for (const month of visible) expect(month.learners).toBeLessThanOrEqual(data.process.participants);
    const completed = visible.reduce((sum: number, m: { completedSessions: number }) => sum + m.completedSessions, 0);
    expect(completed).toBeLessThanOrEqual(data.process.sessionsCompleted);
  });

  it("filters narrow the data instead of silently ignoring the filter", async () => {
    const all = await report();
    const finance = await one<{ id: string }>(h.pool, "SELECT id FROM departments WHERE name = 'Finance'");
    const scoped = await report(`?from=2026-01-01&departmentId=${finance.id}`);
    expect(scoped.process.sessionsStarted).toBeLessThan(all.process.sessionsStarted);
    expect(scoped.process.activeLearners).toBeLessThan(all.process.activeLearners);
    const sql = await one<{ n: number }>(
      h.pool,
      "SELECT count(*)::int AS n FROM scenario_sessions s JOIN departments d ON d.id = s.department_id WHERE d.name = 'Finance'",
    );
    expect(scoped.process.sessionsStarted).toBe(sql.n);
  });

  it("excludes idle outliers from timing metrics but not from decision rates", async () => {
    const learner = await h.login("m0@test.local");
    const started = (await learner.post("/api/sessions", { scenarioKey: "IR-001" })).json();
    h.clock.advance(45 * 60 * 1000); // learner left the tab open
    const view = started.view;
    await learner.post(`/api/sessions/${started.sessionId}/commands`, { expectedSeq: view.seq, command: { type: "select_option", optionId: "report-now" } });
    await playSession(learner, h, started.sessionId, "safe");

    const slow = await one<{ decision_ms: number }>(h.pool, "SELECT max(decision_ms) AS decision_ms FROM decision_facts WHERE session_id = $1", [started.sessionId]);
    expect(Number(slow.decision_ms)).toBeGreaterThan(15 * 60 * 1000);
    const api = (await report()).behavior;
    expect(api.medianSecondsToReportDecision).toBeLessThan(15 * 60);
    const reported = await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM decision_facts WHERE 'reported' = ANY(behaviors) AND session_id = $1", [started.sessionId]);
    expect(reported.n).toBeGreaterThan(0);
  });
});

describe("privacy thresholds and freshness", () => {
  it("suppresses groups below the configured minimum and never leaks identifiers", async () => {
    await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 5");
    const data = await report();
    const finance = data.departments.find((d: { name: string }) => d.name === "Finance");
    expect(finance.suppressed).toBe(true);
    expect(JSON.stringify(data)).not.toContain("m0@test.local");
    await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 3");
  });

  it("reports how fresh the cached skill levels are", async () => {
    const data = await report();
    expect(data.skills.freshness.oldestComputedAt).toBeTruthy();
    expect(new Date(data.skills.freshness.oldestComputedAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("recomputing skill state as of a fixed time is deterministic", async () => {
    const config = await h.services.catalog.activeConfig();
    const users = await many<{ user_id: string }>(h.pool, "SELECT DISTINCT user_id FROM skill_evidence");
    const asOf = h.clock.now;
    const snapshot = async () => many(h.pool, "SELECT user_id, skill_id, level, estimate, evidence_count, trend, stale FROM user_skill_states ORDER BY user_id, skill_id");
    for (const { user_id } of users) await h.services.projector.refreshUserSkillStates(h.pool, user_id, config, asOf);
    const first = await snapshot();
    for (const { user_id } of users) await h.services.projector.refreshUserSkillStates(h.pool, user_id, config, asOf);
    expect(await snapshot()).toEqual(first);
  });

  it("keeps scenario effectiveness rates within range and flags small samples", async () => {
    const scenarios = (await admin.get("/api/reports/scenarios?from=2026-01-01")).json().scenarios;
    for (const s of scenarios) {
      for (const key of ["completionRate", "abandonmentRate", "safeDecisionRate", "unsafeDecisionRate", "firstDecisionSafeRate", "reportRate"]) {
        if (s[key] !== null) {
          expect(s[key], `${s.key}.${key}`).toBeGreaterThanOrEqual(0);
          expect(s[key], `${s.key}.${key}`).toBeLessThanOrEqual(1);
        }
      }
      if (s.sessionsStarted < 10) expect(s.calibration.flag).toBe("insufficient_data");
    }
  });
});
