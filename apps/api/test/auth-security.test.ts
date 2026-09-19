import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { many } from "../src/db/db.js";
import { createHarness, PASSWORD, type Harness } from "./harness.js";

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
  await h.createUser({ email: "learner@test.local", roles: ["learner"] });
  await h.createUser({ email: "locked@test.local", roles: ["learner"] });
});
afterAll(async () => h?.close());

const login = (email: string, password: string, headers: Record<string, string> = {}) =>
  h.app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json", ...headers }, payload: JSON.stringify({ email, password }) });

describe("authentication", () => {
  it("rejects bad credentials with a non-enumerating message and records the attempt", async () => {
    const unknown = await login("nobody@test.local", "whatever-password");
    const wrong = await login("learner@test.local", "wrong-password-123");
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json().error.message).toBe(wrong.json().error.message);
    const audits = await many<{ action: string }>(h.pool, "SELECT action FROM audit_log WHERE action = 'auth.login_failed'");
    expect(audits.length).toBeGreaterThanOrEqual(2);
  });

  it("sets an HttpOnly, SameSite=Strict session cookie and never returns the password hash", async () => {
    const response = await login("learner@test.local", PASSWORD);
    expect(response.statusCode).toBe(200);
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const client = await h.login("learner@test.local");
    const me = await client.get("/api/auth/me");
    expect(me.body).not.toContain("argon2");
    expect(me.json().permissions).toEqual(["practice:self"]);
  });

  it("stores only a hash of the session token", async () => {
    const client = await h.login("learner@test.local");
    const token = decodeURIComponent(client.cookie.split("=")[1]!);
    const rows = await many<{ token_hash: Buffer }>(h.pool, "SELECT token_hash FROM auth_sessions");
    expect(rows.some((r) => r.token_hash.toString("utf8").includes(token))).toBe(false);
  });

  it("locks the account after repeated failures, even for the correct password", async () => {
    for (let i = 0; i < 5; i++) await login("locked@test.local", "wrong-password-123");
    expect((await login("locked@test.local", PASSWORD)).statusCode).toBe(401);
  });

  it("requires authentication for protected routes", async () => {
    const response = await h.app.inject({ method: "GET", url: "/api/learner/home" });
    expect(response.statusCode).toBe(401);
  });

  it("revokes the session on logout", async () => {
    const client = await h.login("learner@test.local");
    expect((await client.post("/api/auth/logout")).statusCode).toBe(200);
    expect((await client.get("/api/auth/me")).statusCode).toBe(401);
  });
});

describe("request security", () => {
  it("rejects state-changing requests without the CSRF token", async () => {
    const client = await h.login("learner@test.local");
    const response = await h.app.inject({
      method: "POST",
      url: "/api/learner/recommendations/next",
      headers: { cookie: client.cookie, "content-type": "application/json" },
      payload: "{}",
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("csrf_failed");
  });

  it("rejects cross-origin requests", async () => {
    const response = await login("learner@test.local", PASSWORD, { origin: "https://evil.example" });
    expect(response.statusCode).toBe(403);
  });

  it("rejects non-JSON bodies", async () => {
    const response = await h.app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "email=a&password=b" });
    expect(response.statusCode).toBe(415);
  });

  it("enforces role permissions (learners cannot read program reports or author scenarios)", async () => {
    const client = await h.login("learner@test.local");
    expect((await client.get("/api/reports/program")).statusCode).toBe(403);
    expect((await client.get("/api/authoring/scenarios")).statusCode).toBe(403);
    expect((await client.get("/api/audit")).statusCode).toBe(403);
  });

  it("validates input and returns field-level errors", async () => {
    const client = await h.login("learner@test.local");
    const response = await client.post("/api/sessions", { scenarioKey: "not a key" });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.details.length).toBeGreaterThan(0);
  });

  it("rate-limits login attempts", async () => {
    const { buildApp } = await import("../src/app.js");
    const strict = await buildApp({ ...h.services, config: { ...h.services.config, login: { ...h.services.config.login, rateLimitPerMinute: 3 } } });
    const attempt = () =>
      strict.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email: "x@test.local", password: "nope-nope-nope" }) });
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await attempt()).statusCode);
    await strict.close();
    expect(codes).toEqual([401, 401, 401, 429]);
  });

  it("sets security headers", async () => {
    const response = await h.app.inject({ method: "GET", url: "/api/health" });
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("hides internal error details", async () => {
    const response = await h.app.inject({ method: "GET", url: "/api/does-not-exist" });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain("at ");
  });
});
