import { describeSkillState, LEVEL_LABELS } from "@awareness/domain";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit/audit.js";
import { requirePermission } from "../auth/auth.js";
import { hashPassword, passwordProblems } from "../auth/crypto.js";
import { ROLE_DESCRIPTIONS, ROLES } from "../auth/permissions.js";
import { many, maybeOne, withTransaction } from "../db/db.js";
import { badRequest, conflict, notFound, parseInput, uuidParam } from "../http/errors.js";
import type { Services } from "../services.js";

const Segments = z.array(z.string().regex(/^[a-z_]+$/)).min(1);

const CreateUserBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
  departmentId: z.string().uuid().nullable(),
  jobRole: z.string().trim().min(1).max(100),
  roles: z.array(z.enum(ROLES)).min(1),
  audienceSegments: Segments,
  managerDepartmentIds: z.array(z.string().uuid()).default([]),
});

const UpdateUserBody = CreateUserBody.omit({ email: true, password: true }).partial().extend({ status: z.enum(["active", "disabled"]).optional() });

export function registerAdminRoutes(app: FastifyInstance, services: Services): void {
  const { pool, catalog, recommendations, clock } = services;

  app.get("/api/admin/meta", async (request) => {
    requirePermission(request, "users:manage");
    return {
      roles: ROLES.map((r) => ({ id: r, description: ROLE_DESCRIPTIONS[r] })),
      audienceSegments: catalog.taxonomy.taxonomy.audienceSegments,
      departments: await many(pool, "SELECT id, name FROM departments ORDER BY name"),
    };
  });

  app.post("/api/admin/departments", async (request, reply) => {
    const auth = requirePermission(request, "users:manage");
    const { name } = parseInput(z.object({ name: z.string().trim().min(1).max(100) }), request.body);
    const existing = await maybeOne(pool, "SELECT 1 FROM departments WHERE lower(name) = lower($1)", [name]);
    if (existing) throw conflict("A department with that name already exists.");
    const row = await maybeOne<{ id: string }>(pool, "INSERT INTO departments (name) VALUES ($1) RETURNING id", [name]);
    await audit(pool, { actorUserId: auth.user.id, action: "user.updated", targetType: "department", targetId: row!.id, ip: request.ip, details: { created: name } });
    return reply.status(201).send({ id: row!.id, name });
  });

  app.get("/api/admin/users", async (request) => {
    requirePermission(request, "users:manage");
    const { q } = parseInput(z.object({ q: z.string().max(100).optional() }), request.query);
    const users = await many<{
      id: string; email: string; display_name: string; department: string | null; department_id: string | null; job_role: string;
      audience_segments: string[]; status: string; last_login_at: Date | null; roles: string[]; manager_departments: string[];
    }>(
      pool,
      `SELECT u.id, u.email, u.display_name, d.name AS department, u.department_id, u.job_role, u.audience_segments, u.status, u.last_login_at,
              COALESCE(array_agg(DISTINCT r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles,
              COALESCE(array_agg(DISTINCT md.department_id::text) FILTER (WHERE md.department_id IS NOT NULL), '{}') AS manager_departments
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN user_roles r ON r.user_id = u.id LEFT JOIN manager_departments md ON md.user_id = u.id
        WHERE ($1::text IS NULL OR u.email ILIKE '%' || $1 || '%' OR u.display_name ILIKE '%' || $1 || '%')
        GROUP BY u.id, d.name ORDER BY u.display_name LIMIT 500`,
      [q ?? null],
    );
    return {
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.display_name,
        department: u.department,
        departmentId: u.department_id,
        jobRole: u.job_role,
        audienceSegments: u.audience_segments,
        status: u.status,
        lastLoginAt: u.last_login_at,
        roles: u.roles,
        managerDepartmentIds: u.manager_departments,
      })),
    };
  });

  app.post("/api/admin/users", async (request, reply) => {
    const auth = requirePermission(request, "users:manage");
    const body = parseInput(CreateUserBody, request.body);
    const problems = passwordProblems(body.password);
    if (problems.length) throw badRequest("The initial password does not meet the policy.", problems.map((message) => ({ path: "password", message })));
    const passwordHash = await hashPassword(body.password);
    const id = await withTransaction(pool, async (db) => {
      if (await maybeOne(db, "SELECT 1 FROM users WHERE lower(email) = $1", [body.email])) throw conflict("A user with that email already exists.");
      const row = await maybeOne<{ id: string }>(
        db,
        "INSERT INTO users (email, display_name, password_hash, department_id, job_role, audience_segments) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [body.email, body.displayName, passwordHash, body.departmentId, body.jobRole, body.audienceSegments],
      );
      for (const role of body.roles) await db.query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)", [row!.id, role]);
      for (const dep of body.managerDepartmentIds) await db.query("INSERT INTO manager_departments (user_id, department_id) VALUES ($1, $2)", [row!.id, dep]);
      await audit(db, { actorUserId: auth.user.id, action: "user.created", targetType: "user", targetId: row!.id, ip: request.ip, details: { roles: body.roles } });
      return row!.id;
    });
    return reply.status(201).send({ id });
  });

  app.patch("/api/admin/users/:id", async (request) => {
    const auth = requirePermission(request, "users:manage");
    const { id } = parseInput(uuidParam, request.params);
    const body = parseInput(UpdateUserBody, request.body);
    if (id === auth.user.id && (body.status === "disabled" || (body.roles && !body.roles.includes("program_admin")))) {
      throw badRequest("You cannot disable yourself or remove your own program administrator role.");
    }
    await withTransaction(pool, async (db) => {
      const user = await maybeOne(db, "SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [id]);
      if (!user) throw notFound("User");
      await db.query(
        `UPDATE users SET display_name = COALESCE($2, display_name), department_id = CASE WHEN $3::boolean THEN $4::uuid ELSE department_id END,
                job_role = COALESCE($5, job_role), audience_segments = COALESCE($6, audience_segments), status = COALESCE($7, status), updated_at = now()
          WHERE id = $1`,
        [id, body.displayName ?? null, body.departmentId !== undefined, body.departmentId ?? null, body.jobRole ?? null, body.audienceSegments ?? null, body.status ?? null],
      );
      if (body.roles) {
        await db.query("DELETE FROM user_roles WHERE user_id = $1", [id]);
        for (const role of body.roles) await db.query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)", [id, role]);
      }
      if (body.managerDepartmentIds) {
        await db.query("DELETE FROM manager_departments WHERE user_id = $1", [id]);
        for (const dep of body.managerDepartmentIds) await db.query("INSERT INTO manager_departments (user_id, department_id) VALUES ($1, $2)", [id, dep]);
      }
      if (body.status === "disabled") await db.query("UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [id]);
      await audit(db, { actorUserId: auth.user.id, action: "user.updated", targetType: "user", targetId: id, ip: request.ip, details: { fields: Object.keys(body) } });
    });
    return { ok: true };
  });

  /** Individual-level drill-down: program admins only, purpose required, always audited. */
  app.get("/api/admin/users/:id/skills", async (request) => {
    const auth = requirePermission(request, "individual:view");
    const { id } = parseInput(uuidParam, request.params);
    const { purpose } = parseInput(z.object({ purpose: z.string().trim().min(10, "Describe the purpose (at least 10 characters).").max(300) }), request.query);
    const user = await maybeOne<{ display_name: string; email: string }>(pool, "SELECT display_name, email FROM users WHERE id = $1", [id]);
    if (!user) throw notFound("User");
    await audit(pool, { actorUserId: auth.user.id, action: "individual.skills_viewed", targetType: "user", targetId: id, ip: request.ip, details: { purpose } });
    const now = clock();
    const states = await recommendations.skillStates(id, now);
    return {
      user: { displayName: user.display_name, email: user.email },
      notice: "Individual data is provided to support learning. It must not be used for punitive action.",
      skills: states.map((s) => ({
        id: s.skillId,
        name: catalog.skillName(s.skillId),
        level: s.level,
        levelLabel: LEVEL_LABELS[s.level],
        trend: s.trend,
        evidenceCount: s.evidenceCount,
        estimate: s.estimate,
        explanation: describeSkillState(s, { skill: catalog.skillName(s.skillId), cue: (c) => catalog.cueName(c) }, now),
      })),
    };
  });
}
