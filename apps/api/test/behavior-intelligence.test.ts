import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many, one } from "../src/db/db.js";
import { rebuildDerived } from "../src/projection/rebuild.js";
import { createHarness, playSession, type Client, type Harness } from "./harness.js";

/**
 * Stage 3: decision paths, recovery, pressure context, intervention effectiveness, scenario
 * intelligence and the human risk map — correctness against independent SQL, privacy and access.
 */

let h: Harness;
let learner: Client;
let learnerId: string;
let newcomer: Client;
let admin: Client;
let leader: Client;
let manager: Client;
const DAY = 86_400_000;

async function playPath(client: Client, sessionId: string, steps: Array<{ inspect: string } | { option: string }>) {
  let view = (await client.get(`/api/sessions/${sessionId}`)).json().view;
  for (const step of steps) {
    h.clock.advance(10_000);
    const command = "inspect" in step ? { type: "inspect", inspectableId: step.inspect } : { type: "select_option", optionId: step.option };
    const response = await client.post(`/api/sessions/${sessionId}/commands`, { expectedSeq: view.seq, command });
    expect(response.statusCode, response.body).toBe(200);
    view = response.json().view;
    if (view.feedback) {
      h.clock.advance(5_000);
      view = (await client.post(`/api/sessions/${sessionId}/commands`, { expectedSeq: view.seq, command: { type: "continue" } })).json().view;
    }
  }
  expect(view.status).toBe("completed");
}

const start = async (client: Client, scenarioKey: string) => (await client.post("/api/sessions", { scenarioKey })).json().sessionId as string;
const report = async (client: Client, path: string) => client.get(`/api/reports/${path}?from=2026-01-01&to=2026-12-31`);

beforeAll(async () => {
  h = await createHarness();
  learnerId = await h.createUser({ email: "learner@test.local", roles: ["learner"], department: "Support" });
  await h.createUser({ email: "newcomer@test.local", roles: ["learner"], department: "Support" });
  await h.createUser({ email: "admin@test.local", roles: ["program_admin"], department: "IT" });
  await h.createUser({ email: "leader@test.local", roles: ["security_leader"], department: "IT" });
  const managerId = await h.createUser({ email: "manager@test.local", roles: ["manager"], department: "Support" });
  await h.pool.query("INSERT INTO manager_departments (user_id, department_id) SELECT $1, department_id FROM users WHERE id = $1", [managerId]);
  learner = await h.login("learner@test.local");
  newcomer = await h.login("newcomer@test.local");
  admin = await h.login("admin@test.local");
  leader = await h.login("leader@test.local");
  manager = await h.login("manager@test.local");
});
afterAll(async () => h?.close());

describe("decision path and recovery are derived from the session", () => {
  it("records a mistake that was stopped and reported, after the warning had been inspected", async () => {
    const id = await start(learner, "PHISH-001");
    await playPath(learner, id, [{ inspect: "storage-sender" }, { option: "click-upgrade" }, { option: "close-and-report" }]);
    const path = await one<Record<string, unknown>>(h.pool, "SELECT * FROM session_paths WHERE session_id = $1", [id]);
    expect(path).toMatchObject({
      signals_available: true,
      signal_inspected: true,
      first_decision: "unsafe",
      knowing_doing_gap: true,
      recovery_opportunity: true,
      recovery_detected: true,
      recovery_stopped: true,
      recovery_reported: true,
      recovery_concealed: false,
      recovery_outcome: "recovered",
      consequence: "contained",
    });
  });

  it("records concealment as not recovered, and the next recommendation targets reporting after mistakes", async () => {
    const id = await start(learner, "PHISH-001");
    await playPath(learner, id, [{ option: "click-upgrade" }, { option: "enter-password" }, { option: "say-nothing" }]);
    const path = await one<Record<string, unknown>>(
      h.pool,
      "SELECT recovery_outcome, recovery_detected, recovery_reported, recovery_concealed, knowing_doing_gap FROM session_paths WHERE session_id = $1",
      [id],
    );
    expect(path).toEqual({ recovery_outcome: "not_recovered", recovery_detected: false, recovery_reported: false, recovery_concealed: true, knowing_doing_gap: false });

    const rec = (await learner.post("/api/learner/recommendations/next")).json().recommendation;
    expect(rec.primaryRule).toBe("R1_REMEDIATION_REASSESSMENT");
    expect(rec.focusSkills.map((s: { id: string }) => s.id)).toContain("incident_reporting");
    expect(rec.explanation).toMatch(/chance to report/);
    const stored = await one<{ reason_codes: string[]; scoring_config_version: number }>(h.pool, "SELECT reason_codes, scoring_config_version FROM recommendations WHERE id = $1", [rec.id]);
    expect(stored.reason_codes).toContain("recovery_gap");
    expect(stored.scoring_config_version).toBe(2);
  });

  it("excludes mistakes that end the scenario from recovery denominators", async () => {
    const id = await start(learner, "PHISH-003");
    await playPath(learner, id, [{ option: "use-link" }]);
    const path = await one<{ recovery_opportunity: boolean; recovery_outcome: string }>(h.pool, "SELECT recovery_opportunity, recovery_outcome FROM session_paths WHERE session_id = $1", [id]);
    expect(path).toEqual({ recovery_opportunity: false, recovery_outcome: "no_opportunity" });
  });
});

describe("learner behavior profile", () => {
  it("returns the learner's own evidence status, pressure profile and recovery history", async () => {
    const body = (await learner.get("/api/learner/behavior")).json();
    expect(body.recovery).toMatchObject({ opportunities: 2, reported: 1, concealed: 1 });
    expect(body.recovery.evidence.status).toBe("inferred");
    expect(body.recovery.recent.map((r: { outcome: string }) => r.outcome)).toEqual(["not_recovered", "recovered"]);
    expect(body.pressure.baseline.decisions).toBeGreaterThan(0);
    const reporting = body.skills.find((s: { id: string }) => s.id === "incident_reporting");
    expect(["observed", "inferred"]).toContain(reporting.evidence.status);
    expect(body.skills.find((s: { id: string }) => s.id === "password_security").evidence.status).toBe("unknown");
    expect(body.path.knowingDoingGap).toBe(1);
  });

  it("shows nothing but unknowns to a learner without history, and is not visible to other roles", async () => {
    const body = (await newcomer.get("/api/learner/behavior")).json();
    expect(body.skills.every((s: { evidence: { status: string } }) => s.evidence.status === "unknown")).toBe(true);
    expect(body.recovery.opportunities).toBe(0);
    expect(body.pressure.weaknesses).toEqual([]);
    expect((await admin.get("/api/learner/behavior")).statusCode).toBe(403);
    expect((await manager.get("/api/learner/behavior")).statusCode).toBe(403);
  });
});

describe("access control and small-group suppression", () => {
  it("limits behavior intelligence to program and leadership roles", async () => {
    for (const path of ["behavior", "risk-map", "scenario-intelligence"]) {
      expect((await report(learner, path)).statusCode, path).toBe(403);
      expect((await report(manager, path)).statusCode, path).toBe(403);
      expect((await report(admin, path)).statusCode, path).toBe(200);
    }
    expect((await report(leader, "behavior")).statusCode).toBe(200);
    expect((await report(leader, "risk-map")).statusCode).toBe(200);
    expect((await report(leader, "scenario-intelligence")).statusCode).toBe(403);
  });

  it("suppresses every group below the minimum size and never includes identities", async () => {
    const behavior = (await report(admin, "behavior")).json();
    expect(behavior.suppressed).toBe(true);
    expect(behavior.recovery).toBeUndefined();
    const map = (await report(admin, "risk-map")).json();
    expect(map.organization.suppressed).toBe(true);
    expect(map.departments.every((d: { suppressed: boolean }) => d.suppressed)).toBe(true);
    for (const body of [behavior, map, (await report(leader, "leadership")).json()]) {
      expect(JSON.stringify(body)).not.toMatch(/@test\.local|learner@|newcomer/);
    }
  });
});

describe("with a population", () => {
  const completers: string[] = [];
  const comparison: string[] = [];

  beforeAll(async () => {
    await h.pool.query("UPDATE org_settings SET min_aggregate_group_size = 3");
    for (let i = 0; i < 10; i++) completers.push(await h.createUser({ email: `op${i}@test.local`, roles: ["learner"], department: "Operations" }));
    for (let i = 0; i < 11; i++) {
      comparison.push(await h.createUser({ email: `fi${i}@test.local`, roles: ["learner"], department: "Finance", jobRole: i === 0 ? "Controller" : "Staff" }));
    }
    const t0 = h.clock.now.getTime();
    const clients = new Map<string, Client>();
    for (const [i, id] of [...completers, ...comparison].entries()) {
      const email = i < 10 ? `op${i}@test.local` : `fi${i - 10}@test.local`;
      const client = await h.login(email);
      clients.set(id, client);
      await playSession(client, h, await start(client, "MFA-001"), "unsafe");
    }
    const t1 = new Date(t0 + DAY).toISOString();
    const version = await one<{ id: string }>(h.pool, "SELECT v.id FROM scenario_versions v JOIN scenarios s ON s.id = v.scenario_id WHERE s.key = 'MFA-001' AND v.status = 'published'");
    for (const id of completers) {
      await h.pool.query("INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id, occurred_at) VALUES ($1, 'training_completed', 'training_module', 'mfa_prompts_and_codes', $2)", [id, t1]);
    }
    for (const id of comparison) {
      await h.pool.query(
        `INSERT INTO recommendations (user_id, scenario_version_id, training_module_id, primary_rule, reason_codes, explanation, reasons, rule_trace,
           candidate_scores, focus_skills, focus_cues, target_challenge, scoring_config_version, status, created_at)
         VALUES ($1, $2, 'mfa_prompts_and_codes', 'R1_REMEDIATION_REASSESSMENT', '{}', 'x', '[]', '[]', '[]', '{}', '{}', 2, 2, 'superseded', $3)`,
        [id, version.id, t1],
      );
    }
    h.clock.now = new Date(t0 + 10 * DAY);
    for (const id of completers) await playSession(clients.get(id)!, h, await start(clients.get(id)!, "MFA-001"), "safe");
    for (const id of comparison) await playSession(clients.get(id)!, h, await start(clients.get(id)!, "MFA-001"), "unsafe");
  }, 300_000);

  it("reports recovery rates that match independent SQL over session paths", async () => {
    const body = (await report(admin, "behavior")).json();
    expect(body.suppressed).toBe(false);
    const sql = await one<{ opp: number; reported: number; concealed: number }>(
      h.pool,
      `SELECT count(*) FILTER (WHERE recovery_opportunity)::int AS opp,
              count(*) FILTER (WHERE recovery_opportunity AND recovery_reported)::int AS reported,
              count(*) FILTER (WHERE recovery_opportunity AND recovery_concealed)::int AS concealed FROM session_paths`,
    );
    expect(body.recovery.opportunities).toBe(sql.opp);
    expect(body.recovery.reportedRate).toBeCloseTo(sql.reported / sql.opp, 3);
    expect(body.recovery.concealedRate).toBeCloseTo(sql.concealed / sql.opp, 3);
    expect(body.path.sessions).toBe((await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM session_paths")).n);
  });

  it("separates a helpful refresher from regression to the mean using the comparison group", async () => {
    const body = (await report(admin, "behavior")).json();
    const mfa = body.interventions.find((m: { moduleId: string }) => m.moduleId === "mfa_prompts_and_codes");
    expect(mfa.completed).toMatchObject({ suppressed: false, learners: 10, beforeSafeRate: 0, afterSafeRate: 1, change: 1 });
    expect(mfa.notCompleted).toMatchObject({ suppressed: false, learners: 11, change: 0 });
    expect(mfa.differenceInChange).toBe(1);
    expect(mfa.assessment).toBe("appears_helpful");
    expect(body.interventionCaveats.join(" ")).toMatch(/not an experiment/);
    for (const m of body.interventions) {
      for (const group of [m.completed, m.notCompleted]) {
        if (!group.suppressed) {
          expect(group.learners).toBeGreaterThanOrEqual(3);
          expect(group.retention.learners === null || group.retention.learners >= 3).toBe(true);
        }
      }
    }
    const other = body.interventions.find((m: { moduleId: string }) => m.moduleId === "handle_data_safely");
    expect(other.assessment).toBe("insufficient_data");
  });

  it("builds the risk map with complementary suppression for roles and departments", async () => {
    const map = (await report(admin, "risk-map")).json();
    expect(map.organization.suppressed).toBe(false);
    const byName = new Map(map.departments.map((d: { name: string }) => [d.name, d]));
    const support = byName.get("Support") as { suppressed: boolean; reason: string };
    expect(support.suppressed).toBe(true);
    const operations = byName.get("Operations") as { suppressed: boolean; reason: string };
    expect(operations.suppressed).toBe(true);
    expect(operations.reason).toMatch(/subtraction/);
    const finance = byName.get("Finance") as { suppressed: false; learners: number; roles: Array<{ jobRole: string; suppressed: boolean; reason?: string }> };
    expect(finance.suppressed).toBe(false);
    expect(finance.learners).toBe(11);
    const roles = new Map(finance.roles.map((r) => [r.jobRole, r]));
    expect(roles.get("Controller")!.suppressed).toBe(true);
    expect(roles.get("Staff")!.suppressed).toBe(true);
    expect(roles.get("Staff")!.reason).toMatch(/subtraction/);
    expect(map.departments.map((d: { name: string }) => d.name)).toEqual([...map.departments.map((d: { name: string }) => d.name)].sort());
  });

  it("only reports pressure hotspots that are backed by enough people and decisions", async () => {
    const map = (await report(admin, "risk-map")).json();
    const finance = map.departments.find((d: { name: string }) => d.name === "Finance");
    for (const hotspot of finance.pressureHotspots) {
      expect(hotspot.decisions).toBeGreaterThanOrEqual(10);
      expect(hotspot.gap).toBeGreaterThanOrEqual(0.15);
    }
    for (const gap of finance.skillGaps) expect(gap.observations).toBeGreaterThanOrEqual(10);
  });

  it("measures scenarios as instruments without exposing people", async () => {
    const body = (await report(admin, "scenario-intelligence")).json();
    const mfa = body.scenarios.find((s: { key: string }) => s.key.startsWith("MFA-001"));
    expect(mfa.sessions).toBe(42);
    expect(mfa.observedDifficulty).toBeCloseTo(32 / 42, 3);
    expect(mfa.failureConcentration).toMatchObject({ share: 0.5, unsafeChoices: 64 });
    expect(mfa.flags.map((f: { flag: string }) => f.flag)).not.toContain("concentrated_failure");
    expect(mfa.recoveryCoverage).toBe(1);
    const phish003 = body.scenarios.find((s: { key: string }) => s.key.startsWith("PHISH-003"));
    expect(phish003.recoveryCoverage).toBeLessThan(1);
    const financial = body.pressureCoverage.find((c: { cue: string }) => c.cue === "financial_pressure");
    expect(financial.scenarios).toEqual(["BEC-001", "BEC-002", "BEC-003", "PHISH-003", "SMISH-001"]);
    expect(JSON.stringify(body)).not.toMatch(/@test\.local/);
  });

  it("rebuilds session paths identically from raw events", async () => {
    const snapshot = () => many(h.pool, "SELECT * FROM session_paths ORDER BY session_id");
    const before = await snapshot();
    await rebuildDerived(h.services);
    expect(await snapshot()).toEqual(before);
  });
});
