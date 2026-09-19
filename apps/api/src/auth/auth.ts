import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../audit/audit.js";
import type { AppConfig } from "../config.js";
import { many, maybeOne, type Pool } from "../db/db.js";
import { AppError, forbidden, parseInput, unauthorized } from "../http/errors.js";
import { getDummyHash, randomToken, safeEqual, sha256, verifyPassword } from "./crypto.js";
import { permissionsFor, type Permission, type Role } from "./permissions.js";

export const SESSION_COOKIE = "sat_session";

export interface AuthContext {
  sessionId: string;
  csrfToken: string;
  user: {
    id: string;
    email: string;
    displayName: string;
    departmentId: string | null;
    departmentName: string | null;
    jobRole: string;
    audienceSegments: string[];
  };
  roles: Role[];
  permissions: Permission[];
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

interface SessionRow {
  session_id: string;
  csrf_token: string;
  last_seen_at: Date;
  user_id: string;
  email: string;
  display_name: string;
  department_id: string | null;
  department_name: string | null;
  job_role: string;
  audience_segments: string[];
  status: string;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function registerAuth(app: FastifyInstance, pool: Pool, config: AppConfig): void {
  app.decorateRequest("auth", null);

  app.addHook("onRequest", async (request) => {
    request.auth = null;
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const row = await maybeOne<SessionRow>(
      pool,
      `SELECT s.id AS session_id, s.csrf_token, s.last_seen_at, u.id AS user_id, u.email, u.display_name,
              u.department_id, d.name AS department_name, u.job_role, u.audience_segments, u.status
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN departments d ON d.id = u.department_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND s.last_seen_at > now() - make_interval(mins => $2)`,
      [sha256(token), config.session.idleTimeoutMinutes],
    );
    if (!row || row.status !== "active") return;
    const roles = (await many<{ role: Role }>(pool, "SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role", [row.user_id])).map((r) => r.role);
    request.auth = {
      sessionId: row.session_id,
      csrfToken: row.csrf_token,
      user: {
        id: row.user_id,
        email: row.email,
        displayName: row.display_name,
        departmentId: row.department_id,
        departmentName: row.department_name,
        jobRole: row.job_role,
        audienceSegments: row.audience_segments,
      },
      roles,
      permissions: permissionsFor(roles),
    };
    // Sliding idle timeout, written at most once a minute.
    if (Date.now() - row.last_seen_at.getTime() > 60_000) {
      await pool.query("UPDATE auth_sessions SET last_seen_at = now() WHERE id = $1", [row.session_id]);
    }
  });

  // CSRF: SameSite=Strict cookies plus a per-session token header on every state-changing request.
  app.addHook("preHandler", async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    if (request.auth) {
      const header = request.headers["x-csrf-token"];
      if (typeof header !== "string" || !safeEqual(header, request.auth.csrfToken)) {
        throw new AppError(403, "csrf_failed", "Missing or invalid CSRF token.");
      }
    }
    const origin = request.headers.origin;
    if (origin && origin !== config.webOrigin && origin !== `http://${request.headers.host}` && origin !== `https://${request.headers.host}`) {
      throw new AppError(403, "origin_rejected", "Cross-origin request rejected.");
    }
  });

  const LoginBody = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(200) });

  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: config.login.rateLimitPerMinute, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { email, password } = parseInput(LoginBody, request.body);
      const user = await maybeOne<{ id: string; password_hash: string; status: string; locked_until: Date | null; failed_login_count: number }>(
        pool,
        "SELECT id, password_hash, status, locked_until, failed_login_count FROM users WHERE lower(email) = $1",
        [email],
      );
      const invalid = new AppError(401, "invalid_credentials", "Invalid email or password, or the account is temporarily locked.");

      if (!user) {
        await verifyPassword(await getDummyHash(), password);
        await audit(pool, { actorUserId: null, action: "auth.login_failed", ip: request.ip, details: { reason: "unknown_account" } });
        throw invalid;
      }
      const locked = user.locked_until !== null && user.locked_until.getTime() > Date.now();
      const passwordOk = await verifyPassword(user.password_hash, password);
      if (!passwordOk || locked || user.status !== "active") {
        if (!passwordOk && !locked) {
          const failures = user.failed_login_count + 1;
          const lockNow = failures >= config.login.maxFailures;
          await pool.query(
            `UPDATE users SET failed_login_count = $2,
                    locked_until = CASE WHEN $3::boolean THEN now() + make_interval(mins => $4) ELSE locked_until END
              WHERE id = $1`,
            [user.id, lockNow ? 0 : failures, lockNow, config.login.lockMinutes],
          );
        }
        await audit(pool, {
          actorUserId: user.id,
          action: "auth.login_failed",
          ip: request.ip,
          details: { reason: locked ? "locked" : user.status !== "active" ? "disabled" : "bad_password" },
        });
        throw invalid;
      }

      const token = randomToken();
      const csrfToken = randomToken();
      await pool.query(
        `INSERT INTO auth_sessions (token_hash, user_id, csrf_token, expires_at, ip, user_agent)
         VALUES ($1, $2, $3, now() + make_interval(hours => $4), $5, $6)`,
        [sha256(token), user.id, csrfToken, config.session.absoluteTimeoutHours, request.ip, String(request.headers["user-agent"] ?? "").slice(0, 300)],
      );
      await pool.query("UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1", [user.id]);
      await audit(pool, { actorUserId: user.id, action: "auth.login_succeeded", ip: request.ip });

      reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: "strict",
        path: "/",
        maxAge: config.session.absoluteTimeoutHours * 3600,
      });
      return { ok: true };
    },
  );

  app.post("/api/auth/logout", async (request, reply) => {
    if (request.auth) {
      await pool.query("UPDATE auth_sessions SET revoked_at = now() WHERE id = $1", [request.auth.sessionId]);
      await audit(pool, { actorUserId: request.auth.user.id, action: "auth.logout", ip: request.ip });
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/auth/me", async (request) => {
    const auth = requireAuth(request);
    return { user: auth.user, roles: auth.roles, permissions: auth.permissions, csrfToken: auth.csrfToken };
  });
}

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}

export function requirePermission(request: FastifyRequest, permission: Permission): AuthContext {
  const auth = requireAuth(request);
  if (!auth.permissions.includes(permission)) throw forbidden();
  return auth;
}

export function requireAnyPermission(request: FastifyRequest, permissions: Permission[]): AuthContext {
  const auth = requireAuth(request);
  if (!permissions.some((p) => auth.permissions.includes(p))) throw forbidden();
  return auth;
}

export type RouteHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
