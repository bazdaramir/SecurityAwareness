import { buildDebrief, buildPublicView, decide, replay, applyEvent, type PublicSessionView, type SessionCommand } from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, maybeOne, withTransaction, type Pool, type Queryable } from "../db/db.js";
import { AppError, badRequest, conflict, forbidden, notFound } from "../http/errors.js";
import type { Projector } from "../projection/projector.js";
import { appendEvents, loadEvents, updateSessionProjection } from "./events-store.js";

export type StartInput =
  | { recommendationId: string }
  | { scenarioKey: string; campaignId?: string | null };

export type LearnerCommand =
  | { type: "inspect"; inspectableId: string }
  | { type: "select_option"; optionId: string }
  | { type: "continue" }
  | { type: "abandon" };

interface SessionRow {
  id: string;
  user_id: string;
  scenario_version_id: string;
  status: string;
  last_seq: number;
  started_at: Date;
}

export interface SessionUser {
  id: string;
  departmentId: string | null;
  jobRole: string;
  audienceSegments: readonly string[];
}

/**
 * Session Service: the only writer of behavioral events. The client sends commands; the server
 * replays the event history, lets the domain engine decide, and appends the resulting events.
 */
export class SessionService {
  constructor(
    private readonly pool: Pool,
    private readonly catalog: Catalog,
    private readonly projector: Projector,
  ) {}

  async start(user: SessionUser, input: StartInput, now: Date): Promise<{ sessionId: string; view: PublicSessionView; resumed: boolean }> {
    await this.abandonInactiveSessions(user.id, now);

    return withTransaction(this.pool, async (db) => {
      let versionId: string;
      let origin: "recommended" | "campaign" | "library";
      let recommendationId: string | null = null;
      let campaignId: string | null = null;

      if ("recommendationId" in input) {
        const rec = await maybeOne<{ scenario_version_id: string; status: string }>(
          db,
          "SELECT scenario_version_id, status FROM recommendations WHERE id = $1 AND user_id = $2 FOR UPDATE",
          [input.recommendationId, user.id],
        );
        if (!rec) throw notFound("Recommendation");
        versionId = rec.scenario_version_id;
        origin = "recommended";
        recommendationId = input.recommendationId;
      } else if (input.campaignId) {
        const assigned = await maybeOne<{ scenario_version_id: string }>(
          db,
          `SELECT v.id AS scenario_version_id
             FROM campaigns c
             JOIN campaign_participants p ON p.campaign_id = c.id AND p.user_id = $2
             JOIN campaign_scenarios cs ON cs.campaign_id = c.id
             JOIN scenarios s ON s.id = cs.scenario_id AND s.key = $3
             JOIN scenario_versions v ON v.scenario_id = s.id AND v.status = 'published'
            WHERE c.id = $1 AND c.status = 'active'`,
          [input.campaignId, user.id, input.scenarioKey],
        );
        if (!assigned) throw notFound("Campaign assignment");
        versionId = assigned.scenario_version_id;
        origin = "campaign";
        campaignId = input.campaignId;
      } else {
        const published = await this.catalog.publishedVersionByKey(input.scenarioKey, db);
        if (!published.metadata.audience.some((segment) => user.audienceSegments.includes(segment))) {
          throw forbidden("This scenario is not part of your learning program.");
        }
        versionId = published.id;
        origin = "library";
      }

      const version = await this.catalog.getVersion(versionId, db);
      if (version.status !== "published") throw new AppError(409, "scenario_unavailable", "This scenario is no longer available.");

      const existing = await maybeOne<{ id: string }>(
        db,
        "SELECT id FROM scenario_sessions WHERE user_id = $1 AND scenario_version_id = $2 AND status = 'in_progress'",
        [user.id, versionId],
      );
      if (existing) return { sessionId: existing.id, view: await this.view(db, existing.id, user.id), resumed: true };

      const session = await maybeOne<{ id: string }>(
        db,
        `INSERT INTO scenario_sessions (user_id, scenario_version_id, origin, recommendation_id, campaign_id, department_id, job_role, started_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [user.id, versionId, origin, recommendationId, campaignId, user.departmentId, user.jobRole, now.toISOString()],
      );
      const sessionId = session!.id;
      const context = this.catalog.engineContext(version.definition);
      const events = decide(context, replay(context, []), { type: "start", origin, recommendationId, campaignId }, now);
      await appendEvents(db, { id: sessionId, userId: user.id, scenarioVersionId: versionId }, events);
      const state = events.reduce((s, e) => applyEvent(context, s, e), replay(context, []));
      await updateSessionProjection(db, sessionId, state);
      if (recommendationId) await db.query("UPDATE recommendations SET status = 'started' WHERE id = $1", [recommendationId]);
      return { sessionId, view: buildPublicView(version.definition, state), resumed: false };
    });
  }

  async getView(sessionId: string, userId: string): Promise<PublicSessionView> {
    return this.view(this.pool, sessionId, userId);
  }

  async command(sessionId: string, userId: string, expectedSeq: number, command: LearnerCommand, now: Date): Promise<PublicSessionView> {
    return withTransaction(this.pool, async (db) => {
      const session = await maybeOne<SessionRow>(
        db,
        "SELECT id, user_id, scenario_version_id, status, last_seq, started_at FROM scenario_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
        [sessionId, userId],
      );
      if (!session) throw notFound("Session");
      if (session.last_seq !== expectedSeq) {
        throw conflict("This session has changed since it was loaded. Reload to continue.", { lastSeq: session.last_seq });
      }
      const version = await this.catalog.getVersion(session.scenario_version_id, db);
      const context = this.catalog.engineContext(version.definition);
      const current = replay(context, await loadEvents(db, sessionId));
      const domainCommand: SessionCommand = command.type === "abandon" ? { type: "abandon", reason: "learner_exit" } : command;
      const events = decide(context, current, domainCommand, now);
      if (events.length === 0) return buildPublicView(version.definition, current);

      await appendEvents(db, { id: sessionId, userId, scenarioVersionId: version.id }, events);
      const next = events.reduce((s, e) => applyEvent(context, s, e), current);
      await updateSessionProjection(db, sessionId, next);
      if (next.status === "completed" || next.status === "abandoned") {
        await this.projector.projectFinishedSession(db, sessionId, await this.catalog.activeConfig(db));
      }
      return buildPublicView(version.definition, next);
    });
  }

  async debrief(sessionId: string, userId: string) {
    const session = await maybeOne<SessionRow>(
      this.pool,
      "SELECT id, user_id, scenario_version_id, status, last_seq, started_at FROM scenario_sessions WHERE id = $1 AND user_id = $2",
      [sessionId, userId],
    );
    if (!session) throw notFound("Session");
    if (session.status !== "completed") throw badRequest("The debrief is available once the scenario is completed.");
    const version = await this.catalog.getVersion(session.scenario_version_id);
    const state = replay(this.catalog.engineContext(version.definition), await loadEvents(this.pool, sessionId));
    const debrief = buildDebrief(version.definition, state);
    const touchedSkills = [...new Set(debrief.decisions.flatMap((d) => d.skillEffects.map((e) => e.skill)))];
    const skillStates = await many<{ skill_id: string; level: string; trend: string; evidence_count: number }>(
      this.pool,
      "SELECT skill_id, level, trend, evidence_count FROM user_skill_states WHERE user_id = $1 AND skill_id = ANY($2)",
      [userId, touchedSkills],
    );
    return {
      sessionId,
      scenario: { key: version.key, version: version.version, title: version.definition.title, domain: version.definition.domain },
      ...debrief,
      skillsExercised: touchedSkills.map((skillId) => {
        const effects = debrief.decisions.flatMap((d) => d.skillEffects.filter((e) => e.skill === skillId));
        const state = skillStates.find((s) => s.skill_id === skillId);
        return {
          skillId,
          name: this.catalog.skillName(skillId),
          direction: effects.reduce((sum, e) => sum + e.delta, 0) >= 0 ? "reinforced" : "needs_practice",
          currentLevel: state?.level ?? "insufficient_evidence",
          trend: state?.trend ?? "insufficient_evidence",
        };
      }),
      cueNames: Object.fromEntries(version.definition.cues.map((c) => [c, this.catalog.cueName(c)])),
      trainingModules: debrief.remediationTrainingModuleIds
        .map((id) => this.catalog.trainingModules.get(id))
        .filter((m) => m !== undefined)
        .map((m) => ({ id: m.id, title: m.title, summary: m.summary, durationMinutes: m.durationMinutes })),
    };
  }

  /** Lazily marks sessions with no activity for `abandon_after_hours` as abandoned (with an event). */
  async abandonInactiveSessions(userId: string, now: Date): Promise<number> {
    const stale = await many<{ id: string; last_seq: number }>(
      this.pool,
      `SELECT s.id, s.last_seq FROM scenario_sessions s, org_settings o
        WHERE s.user_id = $1 AND s.status = 'in_progress'
          AND (SELECT max(occurred_at) FROM session_events e WHERE e.session_id = s.id) < $2::timestamptz - make_interval(hours => o.abandon_after_hours)`,
      [userId, now.toISOString()],
    );
    for (const s of stale) {
      await withTransaction(this.pool, async (db) => {
        const session = await maybeOne<SessionRow>(db, "SELECT id, user_id, scenario_version_id, status, last_seq, started_at FROM scenario_sessions WHERE id = $1 FOR UPDATE", [s.id]);
        if (!session || session.status !== "in_progress") return;
        const version = await this.catalog.getVersion(session.scenario_version_id, db);
        const context = this.catalog.engineContext(version.definition);
        const state = replay(context, await loadEvents(db, s.id));
        const events = decide(context, state, { type: "abandon", reason: "inactivity" }, now);
        await appendEvents(db, { id: s.id, userId, scenarioVersionId: version.id }, events);
        const next = events.reduce((st, e) => applyEvent(context, st, e), state);
        await updateSessionProjection(db, s.id, next);
        await this.projector.projectFinishedSession(db, s.id, await this.catalog.activeConfig(db));
      });
    }
    return stale.length;
  }

  private async view(db: Queryable, sessionId: string, userId: string): Promise<PublicSessionView> {
    const session = await maybeOne<SessionRow>(db, "SELECT id, user_id, scenario_version_id, status, last_seq, started_at FROM scenario_sessions WHERE id = $1 AND user_id = $2", [sessionId, userId]);
    if (!session) throw notFound("Session");
    const version = await this.catalog.getVersion(session.scenario_version_id, db);
    return buildPublicView(version.definition, replay(this.catalog.engineContext(version.definition), await loadEvents(db, sessionId)));
  }
}
