import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many, one } from "../src/db/db.js";
import { mulberry32, SimulatedLearner } from "../src/demo/simulation.js";
import { createHarness, type Client, type Harness } from "./harness.js";

/**
 * Exercises every endpoint the web dashboards consume, on a small simulated organization produced through
 * the real services (sessions, projections, recommendations). Guards the reporting SQL against regressions.
 */

let h: Harness;
const clients: Record<string, Client> = {};
const DAY = 86_400_000;

beforeAll(async () => {
  h = await createHarness();
  await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 3");
  const start = new Date(h.clock.now.getTime());
  h.clock.now = new Date(start.getTime() + 150 * DAY); // "now" is after the simulated history

  const learners: string[] = [];
  for (let i = 0; i < 8; i++) {
    const department = i < 4 ? "Finance" : "Operations";
    const id = await h.createUser({ email: `l${i}@test.local`, roles: ["learner"], department, segments: ["all_users", "finance"] });
    learners.push(id);
    const user = await one<{ department_id: string }>(h.pool, "SELECT department_id FROM users WHERE id = $1", [id]);
    const sim = new SimulatedLearner(
      h.services,
      { userId: id, departmentId: user.department_id, jobRole: "Staff", audienceSegments: ["all_users", "finance"], base: 0.45 + i * 0.05, cueAdjustments: { authority: -0.1 }, learningRate: 0.08 },
      mulberry32(100 + i),
    );
    await sim.simulatePeriod(start, new Date(start.getTime() + 140 * DAY), { meanGapDays: 12 });
  }

  const managerId = await h.createUser({ email: "manager@test.local", roles: ["manager", "learner"], department: "Finance" });
  await h.pool.query("INSERT INTO manager_departments (user_id, department_id) SELECT $1, id FROM departments WHERE name = 'Finance'", [managerId]);
  const leaderId = await h.createUser({ email: "leader@test.local", roles: ["security_leader"], department: "Operations" });
  await h.createUser({ email: "admin@test.local", roles: ["program_admin", "author"], department: "Operations" });
  await h.createUser({ email: "exec@test.local", roles: ["executive"], department: "Operations" });
  await h.createUser({ email: "auditor@test.local", roles: ["auditor"], department: "Operations" });
  await h.pool.query("INSERT INTO maturity_assessments (assessed_by, sans_stage, notes) VALUES ($1, 3, 'Behavior metrics in place; culture measures pending.')", [leaderId]);

  for (const name of ["l0", "manager", "leader", "admin", "exec", "auditor"]) clients[name] = await h.login(`${name}@test.local`);
}, 300_000);
afterAll(async () => h?.close());

const ok = async (client: Client, url: string) => {
  const response = await client.get(url);
  expect(response.statusCode, `${url}: ${response.body.slice(0, 300)}`).toBe(200);
  return response.json();
};

describe("dashboards on simulated history", () => {
  it("produced a realistic amount of evidence through the real services", async () => {
    const sessions = await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM scenario_sessions WHERE status = 'completed'");
    const rules = await many<{ primary_rule: string }>(h.pool, "SELECT DISTINCT primary_rule FROM recommendations");
    expect(sessions.n).toBeGreaterThan(40);
    expect(rules.length).toBeGreaterThanOrEqual(2);
  });

  it("learner pages", async () => {
    const home = await ok(clients.l0!, "/api/learner/home");
    expect(home.recommendation.explanation.length).toBeGreaterThan(20);
    const profile = await ok(clients.l0!, "/api/learner/profile");
    expect(profile.skills.some((s: { evidenceCount: number }) => s.evidenceCount > 0)).toBe(true);
    await ok(clients.l0!, "/api/learner/history");
    await ok(clients.l0!, "/api/learner/library");
    await ok(clients.l0!, `/api/learner/recommendations/${home.recommendation.id}`);
    await ok(clients.l0!, "/api/training/report_early_no_blame");
    const [session] = await many<{ id: string }>(h.pool, "SELECT s.id FROM scenario_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'l0@test.local' AND s.status = 'completed' LIMIT 1");
    const debrief = await ok(clients.l0!, `/api/sessions/${session!.id}/debrief`);
    expect(debrief.decisions.length).toBeGreaterThan(0);
  });

  it("program overview returns every metric layer with real values", async () => {
    const report = await ok(clients.admin!, "/api/reports/program?from=2026-01-01");
    expect(report.process.sessionsStarted).toBeGreaterThan(0);
    expect(report.behavior.suppressed).toBe(false);
    expect(report.behavior.safeDecisionRate).toBeGreaterThan(0);
    expect(report.behavior.reportRate.opportunities).toBeGreaterThan(0);
    expect(report.trend.length).toBeGreaterThan(1);
    expect(report.themes.length).toBeGreaterThan(0);
    expect(report.skills.distribution.length).toBeGreaterThan(0);
    expect(report.skills.change.suppressed).toBe(false);
    const finance = report.filters.departments.find((d: { name: string }) => d.name === "Finance");
    const filtered = await ok(clients.admin!, `/api/reports/program?from=2026-01-01&departmentId=${finance.id}&domain=phishing`);
    expect(filtered.process.sessionsStarted).toBeLessThanOrEqual(report.process.sessionsStarted);
  });

  it("scenario effectiveness and detail", async () => {
    const list = await ok(clients.admin!, "/api/reports/scenarios?from=2026-01-01");
    expect(list.scenarios.length).toBeGreaterThan(0);
    const detail = await ok(clients.admin!, `/api/reports/scenarios/${list.scenarios[0].scenarioVersionId}?from=2026-01-01`);
    expect(detail.nodes.length).toBeGreaterThan(0);
  });

  it("manager, leadership and executive views", async () => {
    const team = await ok(clients.manager!, "/api/reports/team?from=2026-01-01");
    expect(team.departments.map((d: { name: string }) => d.name)).toEqual(["Finance"]);
    const leadership = await ok(clients.leader!, "/api/reports/leadership?from=2026-01-01");
    expect(leadership.indicators.suppressed).toBe(false);
    expect(leadership.maturity.stage).toBe(3);
    const exec = await ok(clients.exec!, "/api/reports/executive?from=2026-01-01");
    expect(exec.kpis.length).toBe(4);
    expect(exec.actions.length).toBeGreaterThan(0);
  });

  it("administration, studio and audit pages", async () => {
    await ok(clients.admin!, "/api/campaigns");
    await ok(clients.admin!, "/api/admin/users");
    await ok(clients.admin!, "/api/admin/meta");
    await ok(clients.admin!, "/api/program/maturity");
    await ok(clients.admin!, "/api/program/indicators");
    await ok(clients.admin!, "/api/program/settings");
    const studio = await ok(clients.admin!, "/api/authoring/scenarios");
    const detail = await ok(clients.admin!, `/api/authoring/scenarios/${studio.scenarios[0].id}`);
    expect(detail.versions[0].validation.valid).toBe(true);
    const audit = await ok(clients.auditor!, "/api/audit");
    expect(audit.entries.length).toBeGreaterThan(0);
  });
});
