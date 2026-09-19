import { describeSkillState, LEVEL_LABELS, TREND_LABELS, type SkillState } from "@awareness/domain";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requirePermission } from "../auth/auth.js";
import type { Services } from "../services.js";
import { many } from "../db/db.js";
import { notFound, parseInput, uuidParam } from "../http/errors.js";
import { learnerBehavior } from "./behavior.js";

export function registerLearnerRoutes(app: FastifyInstance, services: Services): void {
  const { pool, catalog, sessions, recommendations, clock } = services;

  const recommendationDto = async (rec: Awaited<ReturnType<typeof recommendations.current>>) => {
    if (!rec) return null;
    const version = await catalog.getVersion(rec.scenarioVersionId);
    const module = rec.trainingModuleId ? catalog.trainingModules.get(rec.trainingModuleId) : undefined;
    return {
      id: rec.id,
      createdAt: rec.createdAt,
      primaryRule: rec.primaryRule,
      explanation: rec.explanation,
      reasons: rec.reasons,
      focusSkills: rec.focusSkills.map((id) => ({ id, name: catalog.skillName(id) })),
      focusCues: rec.focusCues.map((id) => ({ id, name: catalog.cueName(id) })),
      scenario: {
        key: version.key,
        title: version.definition.title,
        summary: version.definition.summary,
        domain: version.definition.domain,
        domainName: catalog.taxonomy.domains.get(version.definition.domain)?.name ?? version.definition.domain,
        estimatedMinutes: version.definition.estimatedMinutes,
        challengeLevel: version.metadata.challengeLevel,
      },
      trainingModule: module ? { id: module.id, title: module.title, durationMinutes: module.durationMinutes } : null,
    };
  };

  app.get("/api/learner/home", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const now = clock();
    await sessions.abandonInactiveSessions(auth.user.id, now);
    const rec = await recommendations.current(auth.user.id, auth.user.audienceSegments, now);
    const [inProgress, recent, assignments, states] = await Promise.all([
      many<{ id: string; key: string; title: string; started_at: Date }>(
        pool,
        `SELECT ss.id, s.key, v.title, ss.started_at FROM scenario_sessions ss
           JOIN scenario_versions v ON v.id = ss.scenario_version_id JOIN scenarios s ON s.id = v.scenario_id
          WHERE ss.user_id = $1 AND ss.status = 'in_progress' ORDER BY ss.started_at DESC`,
        [auth.user.id],
      ),
      many<{ id: string; key: string; title: string; completed_at: Date; outcome: string; domain_id: string }>(
        pool,
        `SELECT ss.id, s.key, v.title, ss.completed_at, r.outcome, v.domain_id FROM scenario_sessions ss
           JOIN session_results r ON r.session_id = ss.id
           JOIN scenario_versions v ON v.id = ss.scenario_version_id JOIN scenarios s ON s.id = v.scenario_id
          WHERE ss.user_id = $1 ORDER BY ss.completed_at DESC LIMIT 5`,
        [auth.user.id],
      ),
      many<{ campaign_id: string; campaign_name: string; ends_at: Date | null; key: string; title: string; completed: boolean }>(
        pool,
        `SELECT c.id AS campaign_id, c.name AS campaign_name, c.ends_at, s.key, v.title,
                EXISTS (SELECT 1 FROM scenario_sessions ss WHERE ss.user_id = $1 AND ss.campaign_id = c.id AND ss.scenario_version_id IN
                          (SELECT id FROM scenario_versions WHERE scenario_id = s.id) AND ss.status = 'completed') AS completed
           FROM campaigns c
           JOIN campaign_participants p ON p.campaign_id = c.id AND p.user_id = $1
           JOIN campaign_scenarios cs ON cs.campaign_id = c.id
           JOIN scenarios s ON s.id = cs.scenario_id
           JOIN scenario_versions v ON v.scenario_id = s.id AND v.status = 'published'
          WHERE c.status = 'active' AND (c.starts_at IS NULL OR c.starts_at <= $2) AND (c.ends_at IS NULL OR c.ends_at > $2)
          ORDER BY c.ends_at NULLS LAST, s.key`,
        [auth.user.id, now.toISOString()],
      ),
      recommendations.skillStates(auth.user.id, now),
    ]);
    const evidenced = states.filter((s) => s.level !== "insufficient_evidence");
    return {
      user: { displayName: auth.user.displayName },
      recommendation: await recommendationDto(rec),
      inProgress: inProgress.map((s) => ({ sessionId: s.id, key: s.key, title: s.title, startedAt: s.started_at })),
      assignments,
      recent: recent.map((r) => ({ sessionId: r.id, key: r.key, title: r.title, completedAt: r.completed_at, outcome: r.outcome, domain: r.domain_id })),
      skillSnapshot: {
        strengths: evidenced.filter((s) => s.level === "strong" || s.level === "proficient").sort(byEstimateDesc).slice(0, 3).map((s) => skillSummary(s)),
        developmentAreas: evidenced.filter((s) => s.level === "emerging" || s.level === "developing").sort(byEstimateAsc).slice(0, 3).map((s) => skillSummary(s)),
        improving: states.filter((s) => s.trend === "improving").map((s) => skillSummary(s)),
        assessedSkills: states.length,
        totalSkills: catalog.taxonomy.skills.size,
      },
    };

    function skillSummary(s: SkillState) {
      return { id: s.skillId, name: catalog.skillName(s.skillId), level: s.level, levelLabel: LEVEL_LABELS[s.level], trend: s.trend };
    }
  });

  app.post("/api/learner/recommendations/next", async (request) => {
    const auth = requirePermission(request, "practice:self");
    return { recommendation: await recommendationDto(await recommendations.generate(auth.user.id, auth.user.audienceSegments, clock())) };
  });

  app.get("/api/learner/recommendations/:id", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { id } = parseInput(uuidParam, request.params);
    const rec = await recommendations.byId(pool, id, auth.user.id);
    if (!rec) throw notFound("Recommendation");
    await pool.query(
      "INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id) VALUES ($1, 'recommendation_explanation_viewed', 'recommendation', $2)",
      [auth.user.id, id],
    );
    return {
      ...(await recommendationDto(rec)),
      ruleTrace: rec.ruleTrace,
      candidateScores: rec.candidateScores.slice(0, 5),
      targetChallenge: rec.targetChallenge,
      scoringConfigVersion: rec.scoringConfigVersion,
    };
  });

  app.get("/api/learner/profile", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const now = clock();
    const states = new Map((await recommendations.skillStates(auth.user.id, now)).map((s) => [s.skillId, s]));
    const snapshots = await many<{ skill_id: string; level: string; estimate: number | null; captured_at: Date }>(
      pool,
      "SELECT skill_id, level, estimate, captured_at FROM skill_state_snapshots WHERE user_id = $1 ORDER BY captured_at",
      [auth.user.id],
    );
    const cuePatterns = await many<{ cue: string; decisions: number; unsafe: number }>(
      pool,
      `SELECT cue, count(*)::int AS decisions, count(*) FILTER (WHERE classification = 'unsafe')::int AS unsafe
         FROM decision_facts, unnest(cues) AS cue
        WHERE user_id = $1 AND is_choice AND classification <> 'neutral'
        GROUP BY cue ORDER BY cue`,
      [auth.user.id],
    );
    const domains = await many<{ domain_id: string; decisions: number; safe: number; unsafe: number }>(
      pool,
      `SELECT domain_id, count(*)::int AS decisions, count(*) FILTER (WHERE classification = 'safe')::int AS safe,
              count(*) FILTER (WHERE classification = 'unsafe')::int AS unsafe
         FROM decision_facts WHERE user_id = $1 AND is_choice AND classification <> 'neutral' GROUP BY domain_id ORDER BY domain_id`,
      [auth.user.id],
    );
    const names = { cue: (id: string) => catalog.cueName(id) };

    return {
      asOf: now.toISOString(),
      skills: catalog.taxonomy.taxonomy.skills.map((skill) => {
        const state = states.get(skill.id);
        return {
          id: skill.id,
          name: skill.name,
          category: skill.category,
          safeBehavior: skill.safeBehavior,
          level: state?.level ?? "insufficient_evidence",
          levelLabel: LEVEL_LABELS[state?.level ?? "insufficient_evidence"],
          trend: state?.trend ?? "insufficient_evidence",
          trendLabel: TREND_LABELS[state?.trend ?? "insufficient_evidence"],
          confidence: state?.confidence ?? "low",
          evidenceCount: state?.evidenceCount ?? 0,
          lastAssessedAt: state?.lastAssessedAt ?? null,
          stale: state?.stale ?? false,
          explanation: state
            ? describeSkillState(state, { skill: skill.name, ...names }, now)
            : `No scenarios have exercised ${skill.name.toLowerCase()} yet.`,
          history: snapshots.filter((s) => s.skill_id === skill.id).map((s) => ({ level: s.level, at: s.captured_at })),
        };
      }),
      categories: [...new Set(catalog.taxonomy.taxonomy.skills.map((s) => s.category))],
      // Scenario-performance patterns — not a psychological assessment.
      cuePatterns: cuePatterns.map((c) => ({ cue: c.cue, name: catalog.cueName(c.cue), decisions: c.decisions, unsafe: c.unsafe })),
      domains: domains.map((d) => ({
        domain: d.domain_id,
        name: catalog.taxonomy.domains.get(d.domain_id)?.name ?? d.domain_id,
        decisions: d.decisions,
        safe: d.safe,
        unsafe: d.unsafe,
      })),
    };
  });

  app.get("/api/learner/behavior", async (request) => {
    const auth = requirePermission(request, "practice:self");
    return learnerBehavior(pool, catalog, services.projector, auth.user.id, clock());
  });

  app.get("/api/learner/history", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const rows = await many<{
      id: string; key: string; version: number; title: string; domain_id: string; status: string; origin: string;
      started_at: Date; completed_at: Date | null; outcome: string | null; safe_count: number | null; unsafe_count: number | null; partially_safe_count: number | null;
    }>(
      pool,
      `SELECT ss.id, s.key, v.version, v.title, v.domain_id, ss.status, ss.origin, ss.started_at, ss.completed_at,
              r.outcome, r.safe_count, r.unsafe_count, r.partially_safe_count
         FROM scenario_sessions ss
         JOIN scenario_versions v ON v.id = ss.scenario_version_id JOIN scenarios s ON s.id = v.scenario_id
         LEFT JOIN session_results r ON r.session_id = ss.id
        WHERE ss.user_id = $1 ORDER BY ss.started_at DESC LIMIT 200`,
      [auth.user.id],
    );
    return {
      sessions: rows.map((r) => ({
        sessionId: r.id,
        key: r.key,
        version: r.version,
        title: r.title,
        domain: r.domain_id,
        domainName: catalog.taxonomy.domains.get(r.domain_id)?.name ?? r.domain_id,
        status: r.status,
        origin: r.origin,
        startedAt: r.started_at,
        completedAt: r.completed_at,
        outcome: r.outcome,
        counts: r.safe_count === null ? null : { safe: r.safe_count, partiallySafe: r.partially_safe_count, unsafe: r.unsafe_count },
      })),
    };
  });

  app.get("/api/learner/library", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const completions = await many<{ key: string; completions: number; last_completed_at: Date }>(
      pool,
      `SELECT s.key, count(*)::int AS completions, max(ss.completed_at) AS last_completed_at
         FROM scenario_sessions ss JOIN scenario_versions v ON v.id = ss.scenario_version_id JOIN scenarios s ON s.id = v.scenario_id
        WHERE ss.user_id = $1 AND ss.status = 'completed' GROUP BY s.key`,
      [auth.user.id],
    );
    const byKey = new Map(completions.map((c) => [c.key, c]));
    const versions = await catalog.publishedVersions();
    return {
      scenarios: versions
        .filter((v) => v.metadata.audience.some((a) => auth.user.audienceSegments.includes(a)))
        .map((v) => ({
          key: v.key,
          title: v.definition.title,
          summary: v.definition.summary,
          domain: v.definition.domain,
          domainName: catalog.taxonomy.domains.get(v.definition.domain)?.name ?? v.definition.domain,
          estimatedMinutes: v.definition.estimatedMinutes,
          challengeLevel: v.metadata.challengeLevel,
          skills: v.metadata.targetSkills.map((id) => ({ id, name: catalog.skillName(id) })),
          completions: byKey.get(v.key)?.completions ?? 0,
          lastCompletedAt: byKey.get(v.key)?.last_completed_at ?? null,
        })),
    };
  });

  app.get("/api/training/:moduleId", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { moduleId } = parseInput(z.object({ moduleId: z.string().regex(/^[a-z_]+$/) }), request.params);
    const module = catalog.trainingModules.get(moduleId);
    if (!module) throw notFound("Training module");
    await pool.query("INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id) VALUES ($1, 'training_viewed', 'training_module', $2)", [auth.user.id, moduleId]);
    return { ...module, skills: module.skills.map((id) => ({ id, name: catalog.skillName(id) })) };
  });

  app.post("/api/training/:moduleId/complete", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { moduleId } = parseInput(z.object({ moduleId: z.string().regex(/^[a-z_]+$/) }), request.params);
    if (!catalog.trainingModules.has(moduleId)) throw notFound("Training module");
    await pool.query("INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id) VALUES ($1, 'training_completed', 'training_module', $2)", [auth.user.id, moduleId]);
    return { ok: true };
  });
}

const byEstimateDesc = (a: SkillState, b: SkillState) => (b.estimate ?? 0) - (a.estimate ?? 0);
const byEstimateAsc = (a: SkillState, b: SkillState) => (a.estimate ?? 0) - (b.estimate ?? 0);
