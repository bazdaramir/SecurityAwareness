import { deriveScenarioMetadata, validateScenario, type ScenarioDefinition } from "@awareness/domain";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit/audit.js";
import { requireAnyPermission, requirePermission, type AuthContext } from "../auth/auth.js";
import { many, maybeOne, withTransaction, type Queryable } from "../db/db.js";
import { AppError, badRequest, conflict, forbidden, notFound, parseInput, uuidParam } from "../http/errors.js";
import type { Services } from "../services.js";

/**
 * Scenario authoring with an enforced lifecycle: draft → in_review → approved → published → retired
 * (reference §24). Content is structured JSON validated by the same domain validator the tests use.
 * PRODUCT DECISION: reviewers cannot approve versions they created (separation of duties).
 */

const DefinitionBody = z.object({ definition: z.unknown() });
const TransitionBody = z.object({
  to: z.enum(["in_review", "approved", "published", "retired", "draft"]),
  note: z.string().trim().max(2000).optional(),
});

type Status = "draft" | "in_review" | "approved" | "published" | "retired";

export function registerAuthoringRoutes(app: FastifyInstance, services: Services): void {
  const { pool, catalog } = services;

  const validationContext = async () => ({
    taxonomy: catalog.taxonomy,
    trainingModuleIds: new Set(catalog.trainingModules.keys()),
    maxAbsDelta: (await catalog.activeConfig()).skillModel.maxAbsDelta,
  });

  const validate = async (definition: unknown) => {
    const result = validateScenario(definition, await validationContext());
    return {
      ...result,
      metadata: result.definition ? deriveScenarioMetadata(result.definition) : null,
    };
  };

  app.post("/api/authoring/validate", async (request) => {
    requirePermission(request, "authoring:view");
    const { definition } = parseInput(DefinitionBody, request.body);
    const result = await validate(definition);
    return { valid: result.valid, errors: result.errors, warnings: result.warnings, metadata: result.metadata };
  });

  app.get("/api/authoring/scenarios", async (request) => {
    requirePermission(request, "authoring:view");
    const rows = await many<{
      scenario_id: string; key: string; domain_id: string; version_id: string; version: number; status: Status; title: string;
      updated_at: Date; challenge_level: number; author: string | null;
    }>(
      pool,
      `SELECT s.id AS scenario_id, s.key, v.domain_id, v.id AS version_id, v.version, v.status, v.title, v.updated_at, v.challenge_level, u.display_name AS author
         FROM scenarios s JOIN scenario_versions v ON v.scenario_id = s.id LEFT JOIN users u ON u.id = v.created_by
        ORDER BY s.key, v.version DESC`,
    );
    const byScenario = new Map<string, { id: string; key: string; versions: unknown[]; title: string; domain: string }>();
    for (const r of rows) {
      const entry = byScenario.get(r.scenario_id) ?? { id: r.scenario_id, key: r.key, title: r.title, domain: r.domain_id, versions: [] };
      entry.versions.push({ id: r.version_id, version: r.version, status: r.status, title: r.title, updatedAt: r.updated_at, challengeLevel: r.challenge_level, author: r.author });
      byScenario.set(r.scenario_id, entry);
    }
    return { scenarios: [...byScenario.values()] };
  });

  app.get("/api/authoring/scenarios/:id", async (request) => {
    requirePermission(request, "authoring:view");
    const { id } = parseInput(uuidParam, request.params);
    const scenario = await maybeOne<{ id: string; key: string; domain_id: string }>(pool, "SELECT id, key, domain_id FROM scenarios WHERE id = $1", [id]);
    if (!scenario) throw notFound("Scenario");
    const versions = await many<{
      id: string; version: number; status: Status; definition: unknown; created_at: Date; updated_at: Date; review_notes: string | null;
      created_by: string | null; author: string | null; reviewer: string | null; publisher: string | null; published_at: Date | null;
    }>(
      pool,
      `SELECT v.id, v.version, v.status, v.definition, v.created_at, v.updated_at, v.review_notes, v.created_by, v.published_at,
              a.display_name AS author, r.display_name AS reviewer, p.display_name AS publisher
         FROM scenario_versions v
         LEFT JOIN users a ON a.id = v.created_by LEFT JOIN users r ON r.id = v.reviewed_by LEFT JOIN users p ON p.id = v.published_by
        WHERE v.scenario_id = $1 ORDER BY v.version DESC`,
      [id],
    );
    const log = await many<{ scenario_version_id: string; from_status: string | null; to_status: string; note: string | null; occurred_at: Date; actor: string | null }>(
      pool,
      `SELECT l.scenario_version_id, l.from_status, l.to_status, l.note, l.occurred_at, u.display_name AS actor
         FROM scenario_status_log l JOIN scenario_versions v ON v.id = l.scenario_version_id LEFT JOIN users u ON u.id = l.actor_id
        WHERE v.scenario_id = $1 ORDER BY l.occurred_at DESC`,
      [id],
    );
    const sessions = await many<{ scenario_version_id: string; n: number }>(
      pool,
      "SELECT scenario_version_id, count(*)::int AS n FROM scenario_sessions WHERE scenario_version_id IN (SELECT id FROM scenario_versions WHERE scenario_id = $1) GROUP BY scenario_version_id",
      [id],
    );
    return {
      scenario: { id: scenario.id, key: scenario.key },
      versions: await Promise.all(
        versions.map(async (v) => {
          const validation = await validate(v.definition);
          return {
            id: v.id,
            version: v.version,
            status: v.status,
            definition: v.definition,
            createdAt: v.created_at,
            updatedAt: v.updated_at,
            createdById: v.created_by,
            author: v.author,
            reviewer: v.reviewer,
            publisher: v.publisher,
            publishedAt: v.published_at,
            reviewNotes: v.review_notes,
            sessions: sessions.find((s) => s.scenario_version_id === v.id)?.n ?? 0,
            validation: { valid: validation.valid, errors: validation.errors, warnings: validation.warnings, metadata: validation.metadata },
            log: log.filter((l) => l.scenario_version_id === v.id),
          };
        }),
      ),
    };
  });

  app.post("/api/authoring/scenarios", async (request, reply) => {
    const auth = requirePermission(request, "authoring:edit");
    const { definition } = parseInput(DefinitionBody, request.body);
    const parsed = await requireStructurallyValid(definition);
    const result = await withTransaction(pool, async (db) => {
      const exists = await maybeOne(db, "SELECT 1 FROM scenarios WHERE key = $1", [parsed.key]);
      if (exists) throw conflict(`A scenario with key ${parsed.key} already exists.`);
      const scenario = await maybeOne<{ id: string }>(db, "INSERT INTO scenarios (key, domain_id, created_by) VALUES ($1, $2, $3) RETURNING id", [parsed.key, parsed.domain, auth.user.id]);
      const versionId = await insertVersion(db, scenario!.id, 1, parsed, definition, auth.user.id);
      await logStatus(db, versionId, null, "draft", auth.user.id, "Created");
      await audit(db, { actorUserId: auth.user.id, action: "scenario.created", targetType: "scenario", targetId: scenario!.id, ip: request.ip, details: { key: parsed.key } });
      return { scenarioId: scenario!.id, versionId };
    });
    return reply.status(201).send(result);
  });

  app.post("/api/authoring/scenarios/:id/drafts", async (request, reply) => {
    const auth = requirePermission(request, "authoring:edit");
    const { id } = parseInput(uuidParam, request.params);
    const result = await withTransaction(pool, async (db) => {
      const latest = await maybeOne<{ version: number; definition: unknown }>(
        db,
        "SELECT version, definition FROM scenario_versions WHERE scenario_id = $1 ORDER BY version DESC LIMIT 1 FOR UPDATE",
        [id],
      );
      if (!latest) throw notFound("Scenario");
      const open = await maybeOne<{ version: number; status: string }>(
        db,
        "SELECT version, status FROM scenario_versions WHERE scenario_id = $1 AND status IN ('draft', 'in_review', 'approved')",
        [id],
      );
      if (open) throw conflict(`Version ${open.version} is still ${open.status}. Finish or return it before starting another version.`);
      const parsed = await requireStructurallyValid(latest.definition);
      const versionId = await insertVersion(db, id, latest.version + 1, parsed, latest.definition, auth.user.id);
      await logStatus(db, versionId, null, "draft", auth.user.id, `New version based on v${latest.version}`);
      await audit(db, { actorUserId: auth.user.id, action: "scenario.draft_saved", targetType: "scenario_version", targetId: versionId, ip: request.ip, details: { basedOn: latest.version } });
      return { versionId, version: latest.version + 1 };
    });
    return reply.status(201).send(result);
  });

  app.put("/api/authoring/versions/:id", async (request) => {
    const auth = requirePermission(request, "authoring:edit");
    const { id } = parseInput(uuidParam, request.params);
    const { definition } = parseInput(DefinitionBody, request.body);
    const parsed = await requireStructurallyValid(definition);
    return withTransaction(pool, async (db) => {
      const version = await maybeOne<{ status: Status; key: string }>(
        db,
        "SELECT v.status, s.key FROM scenario_versions v JOIN scenarios s ON s.id = v.scenario_id WHERE v.id = $1 FOR UPDATE",
        [id],
      );
      if (!version) throw notFound("Scenario version");
      if (version.status !== "draft") throw conflict("Only drafts can be edited. Create a new version instead.");
      if (parsed.key !== version.key) throw badRequest(`The scenario key cannot change (expected ${version.key}).`);
      const metadata = deriveScenarioMetadata(parsed);
      await db.query(
        `UPDATE scenario_versions SET definition = $2, definition_hash = $3, title = $4, domain_id = $5, target_skills = $6, cues = $7, audience = $8,
           measurable_behaviors = $9, difficulty = $10, challenge_level = $11, decision_points = $12 WHERE id = $1`,
        [id, JSON.stringify(definition), hashDefinition(definition), metadata.title, metadata.domain, metadata.targetSkills, metadata.cues, metadata.audience,
          metadata.measurableBehaviors, JSON.stringify(metadata.difficulty), metadata.challengeLevel, metadata.decisionPoints],
      );
      await audit(db, { actorUserId: auth.user.id, action: "scenario.draft_saved", targetType: "scenario_version", targetId: id, ip: request.ip });
      const validation = await validate(definition);
      return { ok: true, validation: { valid: validation.valid, errors: validation.errors, warnings: validation.warnings, metadata: validation.metadata } };
    });
  });

  app.post("/api/authoring/versions/:id/transition", async (request) => {
    const auth = requireAnyPermission(request, ["authoring:edit", "authoring:review", "authoring:publish"]);
    const { id } = parseInput(uuidParam, request.params);
    const { to, note } = parseInput(TransitionBody, request.body);

    const result = await withTransaction(pool, async (db) => {
      const version = await maybeOne<{ status: Status; scenario_id: string; definition: unknown; created_by: string | null }>(
        db,
        "SELECT status, scenario_id, definition, created_by FROM scenario_versions WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (!version) throw notFound("Scenario version");
      const from = version.status;
      authorizeTransition(auth, from, to, version.created_by, note);

      if (to === "in_review" || to === "approved" || to === "published") {
        const validation = await validate(version.definition);
        if (!validation.valid) throw new AppError(422, "invalid_scenario", "The scenario has validation errors.", validation.errors);
      }

      if (to === "published") {
        const current = await maybeOne<{ id: string }>(db, "SELECT id FROM scenario_versions WHERE scenario_id = $1 AND status = 'published' FOR UPDATE", [version.scenario_id]);
        if (current) {
          await db.query("UPDATE scenario_versions SET status = 'retired', retired_at = now() WHERE id = $1", [current.id]);
          await logStatus(db, current.id, "published", "retired", auth.user.id, "Superseded by a newer published version");
        }
        await db.query("UPDATE scenario_versions SET status = 'published', published_by = $2, published_at = now() WHERE id = $1", [id, auth.user.id]);
      } else if (to === "approved" || (from === "in_review" && to === "draft")) {
        await db.query("UPDATE scenario_versions SET status = $2, reviewed_by = $3, reviewed_at = now(), review_notes = $4 WHERE id = $1", [id, to, auth.user.id, note ?? null]);
      } else if (to === "retired") {
        await db.query("UPDATE scenario_versions SET status = 'retired', retired_at = now() WHERE id = $1", [id]);
      } else if (to === "in_review") {
        await db.query("UPDATE scenario_versions SET status = 'in_review', submitted_at = now() WHERE id = $1", [id]);
      } else {
        await db.query("UPDATE scenario_versions SET status = $2, review_notes = $3 WHERE id = $1", [id, to, note ?? null]);
      }
      await logStatus(db, id, from, to, auth.user.id, note ?? null);
      await audit(db, { actorUserId: auth.user.id, action: "scenario.transitioned", targetType: "scenario_version", targetId: id, ip: request.ip, details: { from, to } });
      return { ok: true, from, to };
    });
    return result;
  });

  async function requireStructurallyValid(definition: unknown): Promise<ScenarioDefinition> {
    const result = await validate(definition);
    if (!result.definition) throw new AppError(422, "invalid_scenario", "The scenario document does not match the scenario schema.", result.errors);
    return result.definition;
  }
}

function authorizeTransition(auth: AuthContext, from: Status, to: Status, createdBy: string | null, note: string | undefined): void {
  const has = (p: AuthContext["permissions"][number]) => auth.permissions.includes(p);
  const allowed: Array<[Status, Status, boolean]> = [
    ["draft", "in_review", has("authoring:edit")],
    ["in_review", "approved", has("authoring:review")],
    ["in_review", "draft", has("authoring:review")],
    ["approved", "published", has("authoring:publish")],
    ["approved", "draft", has("authoring:publish")],
    ["published", "retired", has("authoring:publish")],
  ];
  const rule = allowed.find(([f, t]) => f === from && t === to);
  if (!rule) throw conflict(`A scenario cannot move from ${from} to ${to}.`);
  if (!rule[2]) throw forbidden();
  if (from === "in_review" && to === "approved" && createdBy === auth.user.id) {
    throw forbidden("Reviewers cannot approve scenario versions they created.");
  }
  if (to === "draft" && !note) throw badRequest("Please explain what needs to change when returning a scenario to draft.");
}

async function insertVersion(db: Queryable, scenarioId: string, version: number, parsed: ScenarioDefinition, raw: unknown, userId: string | null): Promise<string> {
  const metadata = deriveScenarioMetadata(parsed);
  const row = await maybeOne<{ id: string }>(
    db,
    `INSERT INTO scenario_versions (scenario_id, version, status, definition, definition_hash, schema_version, title, domain_id, target_skills, cues, audience,
       measurable_behaviors, difficulty, challenge_level, decision_points, created_by)
     VALUES ($1,$2,'draft',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [scenarioId, version, JSON.stringify(raw), hashDefinition(raw), parsed.schemaVersion, metadata.title, metadata.domain, metadata.targetSkills, metadata.cues,
      metadata.audience, metadata.measurableBehaviors, JSON.stringify(metadata.difficulty), metadata.challengeLevel, metadata.decisionPoints, userId],
  );
  return row!.id;
}

async function logStatus(db: Queryable, versionId: string, from: string | null, to: string, actorId: string | null, note: string | null): Promise<void> {
  await db.query("INSERT INTO scenario_status_log (scenario_version_id, from_status, to_status, actor_id, note) VALUES ($1,$2,$3,$4,$5)", [versionId, from, to, actorId, note]);
}

export function hashDefinition(definition: unknown): string {
  return createHash("sha256").update(JSON.stringify(definition)).digest("hex");
}

export { insertVersion, logStatus };
