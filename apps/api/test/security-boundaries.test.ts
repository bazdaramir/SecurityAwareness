import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many, one } from "../src/db/db.js";
import { createHarness, playSession, type Client, type Harness } from "./harness.js";

/**
 * Object-level authorization, input handling and session-lifetime boundaries.
 */

let h: Harness;
let learner: Client;
let learnerId: string;
let otherLearner: Client;
let admin: Client;
let sessionId: string;
let recommendationId: string;

beforeAll(async () => {
  h = await createHarness();
  learnerId = await h.createUser({ email: "a@test.local", roles: ["learner"], segments: ["all_users", "finance"] });
  await h.createUser({ email: "b@test.local", roles: ["learner"], segments: ["all_users"] });
  await h.createUser({ email: "admin@test.local", roles: ["program_admin"] });
  learner = await h.login("a@test.local");
  otherLearner = await h.login("b@test.local");
  admin = await h.login("admin@test.local");

  const home = (await learner.get("/api/learner/home")).json();
  recommendationId = home.recommendation.id;
  sessionId = (await learner.post("/api/sessions", { scenarioKey: "PHISH-001" })).json().sessionId;
});
afterAll(async () => h?.close());

describe("object-level authorization (IDOR/BOLA)", () => {
  it("hides another learner's session, commands and debrief", async () => {
    const view = (await learner.get(`/api/sessions/${sessionId}`)).json().view;
    expect((await otherLearner.get(`/api/sessions/${sessionId}`)).statusCode).toBe(404);
    expect((await otherLearner.post(`/api/sessions/${sessionId}/commands`, { expectedSeq: view.seq, command: { type: "abandon" } })).statusCode).toBe(404);
    expect((await otherLearner.get(`/api/sessions/${sessionId}/debrief`)).statusCode).toBe(404);
    const stillOwned = await one<{ user_id: string; status: string }>(h.pool, "SELECT user_id, status FROM scenario_sessions WHERE id = $1", [sessionId]);
    expect(stillOwned).toEqual({ user_id: learnerId, status: "in_progress" });
  });

  it("hides another learner's recommendation and its rule trace", async () => {
    expect((await learner.get(`/api/learner/recommendations/${recommendationId}`)).statusCode).toBe(200);
    expect((await otherLearner.get(`/api/learner/recommendations/${recommendationId}`)).statusCode).toBe(404);
  });

  it("refuses scenarios outside the learner's audience segments", async () => {
    expect((await learner.post("/api/sessions", { scenarioKey: "BEC-002" })).statusCode).toBe(201); // finance segment
    const denied = await otherLearner.post("/api/sessions", { scenarioKey: "BEC-002" });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.message).toMatch(/not part of your learning program/i);
  });

  it("rejects malformed and unknown identifiers distinctly", async () => {
    expect((await learner.get("/api/sessions/not-a-uuid")).statusCode).toBe(400);
    expect((await learner.get("/api/sessions/11111111-1111-4111-8111-111111111111")).statusCode).toBe(404);
    expect((await learner.get("/api/training/../../etc/passwd")).statusCode).toBe(404); // normalized away by the router
    expect((await learner.get("/api/training/%2e%2e%2f%2e%2e%2fetc%2fpasswd")).statusCode).toBe(400); // rejected by the id pattern
    expect((await learner.post("/api/sessions", { scenarioKey: "PHISH-001", campaignId: "nope" })).statusCode).toBe(400);
  });

  it("ignores attempts to set server-controlled fields (mass assignment)", async () => {
    const response = await learner.post("/api/sessions", { scenarioKey: "SMISH-001", origin: "preview", userId: "00000000-0000-0000-0000-000000000000" });
    expect(response.statusCode).toBe(400); // strict schema rejects unknown keys
    const created = await learner.post("/api/sessions", { scenarioKey: "SMISH-001" });
    const row = await one<{ origin: string; user_id: string }>(h.pool, "SELECT origin, user_id FROM scenario_sessions WHERE id = $1", [created.json().sessionId]);
    expect(row).toEqual({ origin: "library", user_id: learnerId });
  });

  it("prevents learners from granting themselves roles", async () => {
    expect((await learner.patch(`/api/admin/users/${learnerId}`, { roles: ["program_admin"] })).statusCode).toBe(403);
    const roles = await many<{ role: string }>(h.pool, "SELECT role FROM user_roles WHERE user_id = $1", [learnerId]);
    expect(roles.map((r) => r.role)).toEqual(["learner"]);
  });

  it("prevents an administrator from disabling their own access", async () => {
    const me = (await admin.get("/api/auth/me")).json();
    expect((await admin.patch(`/api/admin/users/${me.user.id}`, { status: "disabled" })).statusCode).toBe(400);
  });
});

describe("session lifetime", () => {
  it("expires sessions after the idle timeout", async () => {
    const client = await h.login("b@test.local");
    expect((await client.get("/api/auth/me")).statusCode).toBe(200);
    await h.pool.query("UPDATE auth_sessions SET last_seen_at = now() - interval '31 minutes' WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE email = 'b@test.local')");
    expect((await client.get("/api/auth/me")).statusCode).toBe(401);
  });

  it("expires sessions at the absolute timeout even when active", async () => {
    const client = await h.login("b@test.local");
    await h.pool.query("UPDATE auth_sessions SET expires_at = now() - interval '1 minute' WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE email = 'b@test.local')");
    expect((await client.get("/api/auth/me")).statusCode).toBe(401);
  });

  it("revokes all sessions when an account is disabled", async () => {
    const victimId = await h.createUser({ email: "victim@test.local", roles: ["learner"] });
    const victim = await h.login("victim@test.local");
    expect((await victim.get("/api/learner/home")).statusCode).toBe(200);
    await admin.patch(`/api/admin/users/${victimId}`, { status: "disabled" });
    expect((await victim.get("/api/learner/home")).statusCode).toBe(401);
  });
});

describe("evidence integrity", () => {
  it("accepts only one of two concurrent commands for the same step", async () => {
    const started = (await learner.post("/api/sessions", { scenarioKey: "MFA-001" })).json();
    const seq = started.view.seq;
    const [first, second] = await Promise.all([
      learner.post(`/api/sessions/${started.sessionId}/commands`, { expectedSeq: seq, command: { type: "select_option", optionId: "deny-and-report" } }),
      learner.post(`/api/sessions/${started.sessionId}/commands`, { expectedSeq: seq, command: { type: "select_option", optionId: "approve-to-stop" } }),
    ]);
    const codes = [first.statusCode, second.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    const selections = await many<{ option_id: string }>(h.pool, "SELECT option_id FROM session_events WHERE session_id = $1 AND event_type = 'option_selected'", [started.sessionId]);
    expect(selections).toHaveLength(1);
  });

  it("rejects replaying a decision on a finished session", async () => {
    const started = (await learner.post("/api/sessions", { scenarioKey: "IR-001" })).json();
    await playSession(learner, h, started.sessionId, "safe");
    const view = (await learner.get(`/api/sessions/${started.sessionId}`)).json().view;
    const replay = await learner.post(`/api/sessions/${started.sessionId}/commands`, { expectedSeq: view.seq, command: { type: "select_option", optionId: "report-now" } });
    expect(replay.statusCode).toBe(409);
  });

  it("keeps raw events append-only even for administrators", async () => {
    await expect(h.pool.query("UPDATE session_events SET option_id = 'tampered' WHERE session_id = $1", [sessionId])).rejects.toThrow(/append-only/);
    await expect(h.pool.query("DELETE FROM audit_log")).rejects.toThrow(/append-only/);
    await expect(h.pool.query("UPDATE learner_activity_events SET event_type = 'training_completed'")).rejects.toThrow(/append-only/);
  });

  it("audits publishing and individual data access", async () => {
    const actions = await many<{ action: string }>(h.pool, "SELECT DISTINCT action FROM audit_log");
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(["auth.login_succeeded", "user.updated"]));
    await admin.get(`/api/admin/users/${learnerId}/skills?purpose=${encodeURIComponent("Coaching preparation for Stage 2 test")}`);
    const individual = await one<{ n: number }>(h.pool, "SELECT count(*)::int AS n FROM audit_log WHERE action = 'individual.skills_viewed'");
    expect(individual.n).toBeGreaterThan(0);
  });
});

describe("rate limiting behind a shared IP", () => {
  it("limits scenario commands per signed-in session, so one learner cannot throttle colleagues behind the same NAT", async () => {
    const busy = await h.login("a@test.local");
    const colleagueClient = await h.login("b@test.local");
    const own = (await busy.post("/api/sessions", { scenarioKey: "SMISH-001" })).json().sessionId;
    const theirs = (await colleagueClient.post("/api/sessions", { scenarioKey: "SMISH-001" })).json().sessionId;
    const codes: number[] = [];
    for (let i = 0; i < 121; i++) {
      codes.push((await busy.post(`/api/sessions/${own}/commands`, { expectedSeq: 9999, command: { type: "abandon", reason: "learner_exit" } })).statusCode);
    }
    expect(codes.slice(0, 120).every((c) => c === 409)).toBe(true);
    expect(codes[120]).toBe(429);
    const colleague = await colleagueClient.post(`/api/sessions/${theirs}/commands`, { expectedSeq: 9999, command: { type: "abandon", reason: "learner_exit" } });
    expect(colleague.statusCode).toBe(409);
  });
});

describe("transport and headers", () => {
  it("sets an API content security policy and no-store caching", async () => {
    const response = await h.app.inject({ method: "GET", url: "/api/health" });
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("rejects oversized payloads", async () => {
    const response = await learner.post("/api/authoring/validate", { definition: { padding: "x".repeat(600_000) } });
    expect([403, 413]).toContain(response.statusCode);
  });
});

describe("single-origin web serving (SERVE_WEB)", () => {
  it("serves the SPA with its own CSP and never escapes the dist directory", async () => {
    const { buildApp } = await import("../src/app.js");
    const app = await buildApp({ ...h.services, config: { ...h.services.config, serveWeb: true } });
    try {
      const root = await app.inject({ method: "GET", url: "/" });
      expect(root.statusCode).toBe(200);
      expect(root.headers["content-security-policy"]).toContain("script-src 'self'");
      expect(root.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(root.body).toContain("<div id=\"root\">");

      expect((await app.inject({ method: "GET", url: "/profile" })).statusCode).toBe(200); // SPA deep link
      expect((await app.inject({ method: "GET", url: "/api/nope" })).statusCode).toBe(404); // API 404s stay API 404s

      for (const url of ["/..%2f..%2fpackage.json", "/assets/../../package.json", "/%2e%2e/%2e%2e/.env"]) {
        const response = await app.inject({ method: "GET", url });
        expect(response.body, url).not.toContain("security-awareness-platform");
        expect(response.body, url).not.toContain("DATABASE_URL");
      }
    } finally {
      await app.close();
    }
  });
});
