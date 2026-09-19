import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { buildApp } from "../src/app.js";
import { hashPassword } from "../src/auth/crypto.js";
import type { Role } from "../src/auth/permissions.js";
import { loadConfig } from "../src/config.js";
import { syncContent } from "../src/content-sync.js";
import { createPool, one, type Pool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";
import { createServices, type Services } from "../src/services.js";

export const PASSWORD = "Correct-Horse-Battery-9";

export interface Harness {
  app: FastifyInstance;
  pool: Pool;
  services: Services;
  clock: { now: Date; advance(ms: number): void };
  createUser(opts: { email: string; roles: Role[]; department?: string; segments?: string[]; jobRole?: string }): Promise<string>;
  login(email: string, password?: string): Promise<Client>;
  close(): Promise<void>;
}

export interface Client {
  cookie: string;
  csrf: string;
  get(url: string): Promise<LightMyRequestResponse>;
  post(url: string, body?: unknown, headers?: Record<string, string>): Promise<LightMyRequestResponse>;
  put(url: string, body?: unknown): Promise<LightMyRequestResponse>;
  patch(url: string, body?: unknown): Promise<LightMyRequestResponse>;
}

let passwordHash: Promise<string> | null = null;

/** Fresh schema per test file: real PostgreSQL, real migrations, real content import. */
export async function createHarness(): Promise<Harness> {
  const config = loadConfig({ LOGIN_RATE_LIMIT_PER_MINUTE: "1000", RATE_LIMIT_PER_MINUTE: "100000", ...process.env, NODE_ENV: "test" });
  if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL must be set for API integration tests (see .env.example).");
  const pool = createPool(config.databaseUrl);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool);

  const clock = {
    now: new Date("2026-06-01T09:00:00.000Z"),
    advance(ms: number) {
      this.now = new Date(this.now.getTime() + ms);
    },
  };
  const services = createServices(config, pool, () => clock.now);
  await syncContent(pool, services.catalog);
  const app = await buildApp(services);
  passwordHash ??= hashPassword(PASSWORD);

  const departments = new Map<string, string>();
  const departmentId = async (name: string) => {
    if (!departments.has(name)) departments.set(name, (await one<{ id: string }>(pool, "INSERT INTO departments (name) VALUES ($1) RETURNING id", [name])).id);
    return departments.get(name)!;
  };

  const request = (cookie: string, csrf: string) => {
    const send = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, body?: unknown, headers: Record<string, string> = {}) =>
      app.inject({
        method,
        url,
        headers: { cookie, ...(method === "GET" ? {} : { "x-csrf-token": csrf, "content-type": "application/json" }), ...headers },
        ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
      });
    return {
      get: (url: string) => send("GET", url),
      post: (url: string, body?: unknown, headers?: Record<string, string>) => send("POST", url, body ?? {}, headers),
      put: (url: string, body?: unknown) => send("PUT", url, body ?? {}),
      patch: (url: string, body?: unknown) => send("PATCH", url, body ?? {}),
    };
  };

  return {
    app,
    pool,
    services,
    clock,
    async createUser({ email, roles, department = "Finance", segments = ["all_users"], jobRole = "Staff" }) {
      const user = await one<{ id: string }>(
        pool,
        "INSERT INTO users (email, display_name, password_hash, department_id, job_role, audience_segments) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [email, email.split("@")[0], await passwordHash!, await departmentId(department), jobRole, segments],
      );
      for (const role of roles) await pool.query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)", [user.id, role]);
      return user.id;
    },
    async login(email, password = PASSWORD) {
      const response = await app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email, password }) });
      if (response.statusCode !== 200) throw new Error(`login failed for ${email}: ${response.statusCode} ${response.body}`);
      const setCookie = response.headers["set-cookie"];
      const cookie = (Array.isArray(setCookie) ? setCookie[0]! : setCookie!).split(";")[0]!;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
      const csrf = me.json().csrfToken as string;
      return { cookie, csrf, ...request(cookie, csrf) };
    },
    async close() {
      await app.close();
      await pool.end();
    },
  };
}

/** Plays a session by always picking options with the given classification preference. */
export async function playSession(
  client: Client,
  harness: Harness,
  sessionId: string,
  prefer: "safe" | "unsafe",
): Promise<void> {
  let view = (await client.get(`/api/sessions/${sessionId}`)).json().view;
  const version = await harness.services.catalog.getVersion(
    (await one<{ scenario_version_id: string }>(harness.pool, "SELECT scenario_version_id FROM scenario_sessions WHERE id = $1", [sessionId])).scenario_version_id,
  );
  let guard = 0;
  while (view.status === "in_progress" && guard++ < 30) {
    harness.clock.advance(15_000);
    let command: unknown;
    if (view.feedback) {
      command = { type: "continue" };
    } else {
      const node = version.definition.nodes.find((n) => n.id === view.step.nodeId);
      if (node?.kind !== "decision") throw new Error("unexpected node");
      const available = new Set((view.step.options as Array<{ id: string }>).map((o) => o.id));
      const options = node.options.filter((o) => available.has(o.id));
      const choice = options.find((o) => o.classification === prefer) ?? options.find((o) => o.classification === "neutral") ?? options[0]!;
      command = { type: "select_option", optionId: choice.id };
    }
    const response = await client.post(`/api/sessions/${sessionId}/commands`, { expectedSeq: view.seq, command });
    if (response.statusCode !== 200) throw new Error(`command failed: ${response.statusCode} ${response.body}`);
    view = response.json().view;
  }
}
