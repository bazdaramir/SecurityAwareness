import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many } from "../src/db/db.js";
import { createHarness, playSession, type Client, type Harness } from "./harness.js";

let h: Harness;
let admin: Client;
let manager: Client;

beforeAll(async () => {
  h = await createHarness();
  await h.createUser({ email: "admin@test.local", roles: ["program_admin"], department: "IT" });
  const managerId = await h.createUser({ email: "manager@test.local", roles: ["manager"], department: "Finance" });
  await h.pool.query("INSERT INTO manager_departments (user_id, department_id) SELECT $1, id FROM departments WHERE name = 'Finance'", [managerId]);
  await h.createUser({ email: "exec@test.local", roles: ["executive"], department: "IT" });

  // Three finance learners: one clicks, two report.
  for (const [i, prefer] of (["unsafe", "safe", "safe"] as const).entries()) {
    await h.createUser({ email: `fin${i}@test.local`, roles: ["learner"], department: "Finance" });
    const client = await h.login(`fin${i}@test.local`);
    const started = (await client.post("/api/sessions", { scenarioKey: "PHISH-001" })).json();
    await playSession(client, h, started.sessionId, prefer);
  }
  h.clock.advance(86_400_000);
  admin = await h.login("admin@test.local");
  manager = await h.login("manager@test.local");
});
afterAll(async () => h?.close());

describe("aggregate reporting privacy", () => {
  it("suppresses behavior metrics for groups below the minimum size", async () => {
    const report = (await admin.get("/api/reports/program")).json();
    expect(report.privacy.minGroupSize).toBe(5);
    expect(report.behavior.suppressed).toBe(true);
    expect(report.departments.every((d: { suppressed: boolean }) => d.suppressed)).toBe(true);
    expect(report.process.sessionsStarted).toBe(3); // process counts are not individual behavior
    expect(JSON.stringify(report)).not.toContain("fin0");
  });

  it("computes opportunity-based behavior rates once the group is large enough", async () => {
    await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 3");
    const report = (await admin.get("/api/reports/program")).json();
    expect(report.behavior.suppressed).toBe(false);
    expect(report.behavior.clickRate).toEqual({ rate: 0.333, sessions: 1, opportunities: 3 });
    expect(report.behavior.reportRate.rate).toBe(0.667);
    expect(report.notes.join(" ")).toMatch(/simulated scenarios/);
    await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 5");
  });

  it("limits managers to their own departments and to aggregates", async () => {
    const team = await manager.get("/api/reports/team");
    expect(team.statusCode).toBe(200);
    expect(team.json().departments.map((d: { name: string }) => d.name)).toEqual(["Finance"]);
    const it = (await many<{ id: string }>(h.pool, "SELECT id FROM departments WHERE name = 'IT'"))[0]!;
    expect((await manager.get(`/api/reports/team?departmentId=${it.id}`)).statusCode).toBe(403);
    expect((await manager.get("/api/reports/program")).statusCode).toBe(403);
  });

  it("requires a stated purpose for individual drill-down and audits every access", async () => {
    const [learner] = await many<{ id: string }>(h.pool, "SELECT id FROM users WHERE email = 'fin0@test.local'");
    expect((await admin.get(`/api/admin/users/${learner!.id}/skills`)).statusCode).toBe(400);
    const response = await admin.get(`/api/admin/users/${learner!.id}/skills?purpose=${encodeURIComponent("Preparing supportive coaching session")}`);
    expect(response.statusCode).toBe(200);
    expect(response.json().notice).toMatch(/must not be used for punitive/);
    const audits = await many<{ details: { purpose: string } }>(h.pool, "SELECT details FROM audit_log WHERE action = 'individual.skills_viewed'");
    expect(audits[0]!.details.purpose).toMatch(/coaching/);
    expect((await manager.get(`/api/admin/users/${learner!.id}/skills?purpose=curious-about-it`)).statusCode).toBe(403);
  });

  it("gives executives a concise, suppressed-when-small summary without individual detail", async () => {
    const exec = await h.login("exec@test.local");
    const summary = (await exec.get("/api/reports/executive")).json();
    expect(summary.suppressed).toBe(true);
    expect(summary.kpis).toEqual([]);
    expect((await exec.get("/api/reports/program")).statusCode).toBe(403);
  });

  it("reports scenario effectiveness with calibration flags", async () => {
    const report = (await admin.get("/api/reports/scenarios")).json();
    const phish = report.scenarios.find((s: { key: string }) => s.key === "PHISH-001");
    expect(phish.sessionsStarted).toBe(3);
    expect(phish.calibration.flag).toBe("insufficient_data");
    const detail = (await admin.get(`/api/reports/scenarios/${phish.scenarioVersionId}`)).json();
    const entry = detail.nodes.find((n: { nodeId: string }) => n.nodeId === "storage-email");
    expect(entry.responses).toBe(3);
  });
});
