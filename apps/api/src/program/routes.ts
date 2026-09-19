import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit/audit.js";
import { requireAnyPermission, requirePermission } from "../auth/auth.js";
import { many, maybeOne, one, withTransaction } from "../db/db.js";
import { badRequest, conflict, notFound, parseInput, uuidParam } from "../http/errors.js";
import type { Services } from "../services.js";

const INDICATORS = ["reported_suspicious_emails", "phishing_incidents", "account_compromises", "data_handling_incidents", "malware_infections"] as const;

export function registerProgramRoutes(app: FastifyInstance, services: Services): void {
  const { pool, catalog, clock } = services;

  // --- Program maturity (SANS stages; program-level self-assessment, never an individual score) ---
  app.get("/api/program/maturity", async (request) => {
    requireAnyPermission(request, ["program:manage", "reports:leadership"]);
    const assessments = await many(
      pool,
      `SELECT m.id, m.sans_stage AS stage, m.notes, m.evidence, m.assessed_at AS "assessedAt", u.display_name AS "assessedBy"
         FROM maturity_assessments m JOIN users u ON u.id = m.assessed_by ORDER BY m.assessed_at DESC LIMIT 50`,
    );
    return { assessments, evidence: await maturityEvidence() };
  });

  app.post("/api/program/maturity", async (request, reply) => {
    const auth = requirePermission(request, "program:manage");
    const body = parseInput(z.object({ stage: z.number().int().min(1).max(5), notes: z.string().trim().min(20).max(5000) }), request.body);
    const evidence = await maturityEvidence();
    const row = await one<{ id: string }>(
      pool,
      "INSERT INTO maturity_assessments (assessed_by, sans_stage, notes, evidence) VALUES ($1,$2,$3,$4) RETURNING id",
      [auth.user.id, body.stage, body.notes, JSON.stringify(evidence)],
    );
    await audit(pool, { actorUserId: auth.user.id, action: "program.maturity_recorded", targetType: "maturity_assessment", targetId: row.id, ip: request.ip, details: { stage: body.stage } });
    return reply.status(201).send({ id: row.id });
  });

  /** Facts about what the program currently measures — context for a human judgment, not a score. */
  async function maturityEvidence() {
    const since = new Date(clock().getTime() - 90 * 86_400_000).toISOString();
    const row = await one<{ sessions: number; learners: number; months_with_activity: number; reports_tracked: number; published: number; campaigns: number; indicators: number; retention_checks: number }>(
      pool,
      `SELECT (SELECT count(*) FROM scenario_sessions WHERE started_at >= $1)::int AS sessions,
              (SELECT count(DISTINCT user_id) FROM scenario_sessions WHERE started_at >= $1)::int AS learners,
              (SELECT count(DISTINCT date_trunc('month', started_at)) FROM scenario_sessions WHERE started_at >= now() - interval '12 months')::int AS months_with_activity,
              (SELECT count(*) FROM decision_facts WHERE 'reported' = ANY(behaviors) AND occurred_at >= $1)::int AS reports_tracked,
              (SELECT count(*) FROM scenario_versions WHERE status = 'published')::int AS published,
              (SELECT count(*) FROM campaigns WHERE created_at >= now() - interval '12 months')::int AS campaigns,
              (SELECT count(*) FROM outcome_indicators WHERE period_month >= now() - interval '12 months')::int AS indicators,
              (SELECT count(*) FROM skill_state_snapshots WHERE captured_at >= $1)::int AS retention_checks`,
      [since],
    );
    return {
      behaviorMetricsCollectedLast90Days: row.sessions > 0,
      learnersActiveLast90Days: row.learners,
      monthsWithActivityLast12: row.months_with_activity,
      reportingBehaviorTracked: row.reports_tracked > 0,
      publishedScenarios: row.published,
      campaignsLast12Months: row.campaigns,
      outcomeIndicatorEntriesLast12Months: row.indicators,
      longitudinalSkillTracking: row.retention_checks > 0,
    };
  }

  // --- Outcome indicators (manually entered program-level context) ---------------------------------
  app.get("/api/program/indicators", async (request) => {
    requireAnyPermission(request, ["program:manage", "reports:leadership"]);
    return {
      indicators: INDICATORS,
      entries: await many(
        pool,
        `SELECT i.id, to_char(i.period_month, 'YYYY-MM') AS month, i.indicator, i.value, i.source, i.notes, u.display_name AS "enteredBy", i.entered_at AS "enteredAt"
           FROM outcome_indicators i JOIN users u ON u.id = i.entered_by ORDER BY i.period_month DESC, i.indicator LIMIT 200`,
      ),
    };
  });

  app.post("/api/program/indicators", async (request, reply) => {
    const auth = requirePermission(request, "program:manage");
    const body = parseInput(
      z.object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        indicator: z.enum(INDICATORS),
        value: z.number().min(0).max(1_000_000),
        source: z.string().trim().min(2).max(200),
        notes: z.string().trim().max(1000).default(""),
      }),
      request.body,
    );
    const row = await withTransaction(pool, async (db) => {
      const r = await one<{ id: string }>(
        db,
        `INSERT INTO outcome_indicators (period_month, indicator, value, source, notes, entered_by) VALUES ($1::date, $2, $3, $4, $5, $6)
         ON CONFLICT (period_month, indicator) DO UPDATE SET value = EXCLUDED.value, source = EXCLUDED.source, notes = EXCLUDED.notes,
           entered_by = EXCLUDED.entered_by, entered_at = now()
         RETURNING id`,
        [`${body.month}-01`, body.indicator, body.value, body.source, body.notes, auth.user.id],
      );
      await audit(db, { actorUserId: auth.user.id, action: "program.indicator_recorded", targetType: "outcome_indicator", targetId: r.id, ip: request.ip, details: body });
      return r;
    });
    return reply.status(201).send({ id: row.id });
  });

  // --- Program settings -------------------------------------------------------------------------
  app.get("/api/program/settings", async (request) => {
    requirePermission(request, "program:manage");
    const settings = await one(pool, `SELECT org_name AS "orgName", min_aggregate_group_size AS "minAggregateGroupSize", abandon_after_hours AS "abandonAfterHours", event_retention_days AS "eventRetentionDays" FROM org_settings WHERE id = 1`);
    const config = await catalog.activeConfig();
    return { settings, scoringConfig: config };
  });

  app.patch("/api/program/settings", async (request) => {
    const auth = requirePermission(request, "program:manage");
    const body = parseInput(
      z.object({
        minAggregateGroupSize: z.number().int().min(3).max(50).optional(),
        abandonAfterHours: z.number().int().min(1).max(720).optional(),
        eventRetentionDays: z.number().int().min(30).max(3650).nullable().optional(),
      }),
      request.body,
    );
    await pool.query(
      `UPDATE org_settings SET min_aggregate_group_size = COALESCE($1, min_aggregate_group_size), abandon_after_hours = COALESCE($2, abandon_after_hours),
              event_retention_days = CASE WHEN $3::boolean THEN $4::int ELSE event_retention_days END, updated_at = now() WHERE id = 1`,
      [body.minAggregateGroupSize ?? null, body.abandonAfterHours ?? null, body.eventRetentionDays !== undefined, body.eventRetentionDays ?? null],
    );
    await audit(pool, { actorUserId: auth.user.id, action: "program.settings_changed", targetType: "org_settings", targetId: "1", ip: request.ip, details: { settings: body } });
    return { ok: true };
  });

  // --- Campaigns ------------------------------------------------------------------------------------
  app.get("/api/campaigns", async (request) => {
    requirePermission(request, "campaigns:manage");
    const rows = await many<{ id: string; name: string; description: string; status: string; starts_at: Date | null; ends_at: Date | null; created_at: Date; participants: number; scenarios: string[]; completed_participants: number }>(
      pool,
      `SELECT c.id, c.name, c.description, c.status, c.starts_at, c.ends_at, c.created_at,
              (SELECT count(*) FROM campaign_participants p WHERE p.campaign_id = c.id)::int AS participants,
              (SELECT array_agg(s.key ORDER BY s.key) FROM campaign_scenarios cs JOIN scenarios s ON s.id = cs.scenario_id WHERE cs.campaign_id = c.id) AS scenarios,
              (SELECT count(*) FROM campaign_participants p WHERE p.campaign_id = c.id AND
                 (SELECT count(DISTINCT v.scenario_id) FROM scenario_sessions ss JOIN scenario_versions v ON v.id = ss.scenario_version_id
                   WHERE ss.campaign_id = c.id AND ss.user_id = p.user_id AND ss.status = 'completed')
                 >= (SELECT count(*) FROM campaign_scenarios cs WHERE cs.campaign_id = c.id))::int AS completed_participants
         FROM campaigns c ORDER BY c.created_at DESC`,
    );
    return {
      campaigns: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        status: r.status,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        createdAt: r.created_at,
        participants: r.participants,
        scenarios: r.scenarios ?? [],
        completedParticipants: r.completed_participants,
      })),
    };
  });

  app.post("/api/campaigns", async (request, reply) => {
    const auth = requirePermission(request, "campaigns:manage");
    const body = parseInput(
      z.object({
        name: z.string().trim().min(3).max(120),
        description: z.string().trim().max(1000).default(""),
        startsAt: z.string().datetime().nullable().default(null),
        endsAt: z.string().datetime().nullable().default(null),
        scenarioKeys: z.array(z.string().regex(/^[A-Z]{2,6}-\d{3}$/)).min(1).max(20),
        departmentIds: z.array(z.string().uuid()).default([]),
        jobRoles: z.array(z.string().max(100)).default([]),
      }),
      request.body,
    );
    if (body.startsAt && body.endsAt && body.endsAt <= body.startsAt) throw badRequest("The end date must be after the start date.");
    const id = await withTransaction(pool, async (db) => {
      const scenarios = await many<{ id: string; key: string }>(
        db,
        "SELECT s.id, s.key FROM scenarios s WHERE s.key = ANY($1) AND EXISTS (SELECT 1 FROM scenario_versions v WHERE v.scenario_id = s.id AND v.status = 'published')",
        [body.scenarioKeys],
      );
      const missing = body.scenarioKeys.filter((k) => !scenarios.some((s) => s.key === k));
      if (missing.length) throw badRequest(`These scenarios are not published: ${missing.join(", ")}`);
      const campaign = await one<{ id: string }>(
        db,
        "INSERT INTO campaigns (name, description, status, starts_at, ends_at, created_by) VALUES ($1,$2,'draft',$3,$4,$5) RETURNING id",
        [body.name, body.description, body.startsAt, body.endsAt, auth.user.id],
      );
      for (const s of scenarios) await db.query("INSERT INTO campaign_scenarios (campaign_id, scenario_id) VALUES ($1, $2)", [campaign.id, s.id]);
      await db.query(
        `INSERT INTO campaign_participants (campaign_id, user_id)
         SELECT $1, u.id FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'learner'
          WHERE u.status = 'active' AND (cardinality($2::uuid[]) = 0 OR u.department_id = ANY($2::uuid[]))
            AND (cardinality($3::text[]) = 0 OR u.job_role = ANY($3::text[]))`,
        [campaign.id, body.departmentIds, body.jobRoles],
      );
      await audit(db, { actorUserId: auth.user.id, action: "campaign.created", targetType: "campaign", targetId: campaign.id, ip: request.ip, details: { scenarios: body.scenarioKeys } });
      return campaign.id;
    });
    return reply.status(201).send({ id });
  });

  app.post("/api/campaigns/:id/status", async (request) => {
    const auth = requirePermission(request, "campaigns:manage");
    const { id } = parseInput(uuidParam, request.params);
    const { status } = parseInput(z.object({ status: z.enum(["active", "closed"]) }), request.body);
    const campaign = await maybeOne<{ status: string }>(pool, "SELECT status FROM campaigns WHERE id = $1", [id]);
    if (!campaign) throw notFound("Campaign");
    const allowed = (campaign.status === "draft" && status === "active") || (campaign.status === "active" && status === "closed");
    if (!allowed) throw conflict(`A campaign cannot move from ${campaign.status} to ${status}.`);
    await pool.query("UPDATE campaigns SET status = $2 WHERE id = $1", [id, status]);
    await audit(pool, { actorUserId: auth.user.id, action: "campaign.status_changed", targetType: "campaign", targetId: id, ip: request.ip, details: { from: campaign.status, to: status } });
    return { ok: true };
  });

  // --- Audit log --------------------------------------------------------------------------------------
  app.get("/api/audit", async (request) => {
    requirePermission(request, "audit:view");
    const { before, action } = parseInput(z.object({ before: z.coerce.number().int().positive().optional(), action: z.string().max(60).optional() }), request.query);
    const entries = await many(
      pool,
      `SELECT a.id, a.action, a.target_type AS "targetType", a.target_id AS "targetId", a.ip, a.occurred_at AS "occurredAt", a.details, u.display_name AS actor
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE ($1::bigint IS NULL OR a.id < $1) AND ($2::text IS NULL OR a.action = $2)
        ORDER BY a.id DESC LIMIT 100`,
      [before ?? null, action ?? null],
    );
    return { entries };
  });
}
