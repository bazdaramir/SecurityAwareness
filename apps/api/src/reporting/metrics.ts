import { many, one, type Queryable } from "../db/db.js";
import { rate, suppress } from "./privacy.js";
import { scopedSessionsSql, type Scope } from "./scope.js";

/**
 * Metric layers (docs/ARCHITECTURE.md §I; reference §20). Each function documents its definition.
 * Behavioral metrics are SIMULATED behavior inside the platform — not observed workplace behavior
 * (TRACEABILITY.md T11). Opportunity-based denominators count only sessions where the behavior was possible.
 */

const CLICK_BEHAVIORS = ["link_clicked", "attachment_opened"];
const DISCLOSURE_BEHAVIORS = ["credentials_submitted", "credentials_shared", "mfa_code_shared", "mfa_prompt_approved"];
// Decision timing is wall-clock: a learner who leaves the tab open would otherwise skew timing
// metrics. Decisions slower than this are excluded from timing metrics only (not from any rate).
const DECISION_TIME_CAP_MS = 15 * 60 * 1000;
const LEVEL_RANK = `CASE level WHEN 'emerging' THEN 1 WHEN 'developing' THEN 2 WHEN 'proficient' THEN 3 WHEN 'strong' THEN 4 ELSE 0 END`;

export interface ProcessMetrics {
  activeLearners: number;
  participants: number;
  participationRate: number | null;
  sessionsStarted: number;
  sessionsCompleted: number;
  completionRate: number | null;
  abandonmentRate: number | null;
  trainingCompletions: number;
}

export async function processMetrics(db: Queryable, scope: Scope): Promise<ProcessMetrics> {
  const { cte, params } = scopedSessionsSql(scope);
  const userFilters: string[] = [];
  const userParams: unknown[] = [];
  if (scope.departmentIds) {
    userParams.push(scope.departmentIds);
    userFilters.push(`u.department_id = ANY($${userParams.length}::uuid[])`);
  }
  if (scope.jobRole) {
    userParams.push(scope.jobRole);
    userFilters.push(`u.job_role = $${userParams.length}`);
  }
  const learners = await one<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'learner'
      WHERE u.status = 'active' ${userFilters.length ? `AND ${userFilters.join(" AND ")}` : ""}`,
    userParams,
  );
  const sessions = await one<{ started: number; completed: number; abandoned: number; participants: number }>(
    db,
    `WITH ${cte}
     SELECT count(*)::int AS started, count(*) FILTER (WHERE status = 'completed')::int AS completed,
            count(*) FILTER (WHERE status = 'abandoned')::int AS abandoned, count(DISTINCT user_id)::int AS participants
       FROM scoped_sessions`,
    params,
  );
  const trainingParams: unknown[] = [scope.from.toISOString(), scope.to.toISOString(), ...userParams];
  const training = await one<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM learner_activity_events a JOIN users u ON u.id = a.user_id
      WHERE a.event_type = 'training_completed' AND a.occurred_at >= $1 AND a.occurred_at < $2
      ${userFilters.length ? `AND ${userFilters.map((f) => f.replace(/\$(\d+)/g, (_m, n) => `$${Number(n) + 2}`)).join(" AND ")}` : ""}`,
    trainingParams,
  );
  const finished = sessions.completed + sessions.abandoned;
  return {
    activeLearners: learners.n,
    participants: sessions.participants,
    participationRate: rate(sessions.participants, learners.n),
    sessionsStarted: sessions.started,
    sessionsCompleted: sessions.completed,
    completionRate: rate(sessions.completed, sessions.started),
    abandonmentRate: rate(sessions.abandoned, finished),
    trainingCompletions: training.n,
  };
}

export interface EngagementMetrics {
  feedbackViews: number;
  feedbackViewRate: number | null;
  recommendationExplanationViews: number;
  trainingViews: number;
  sessionsPerParticipant: number | null;
}

export async function engagementMetrics(db: Queryable, scope: Scope): Promise<EngagementMetrics> {
  const { cte, params } = scopedSessionsSql(scope);
  const row = await one<{ feedback_views: number; feedback_opportunities: number; sessions: number; participants: number; explanation_views: number; training_views: number }>(
    db,
    `WITH ${cte}
     SELECT (SELECT count(*) FROM session_events e JOIN scoped_sessions s ON s.id = e.session_id WHERE e.event_type = 'feedback_viewed')::int AS feedback_views,
            (SELECT count(*) FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id WHERE f.classification <> 'neutral')::int AS feedback_opportunities,
            (SELECT count(*) FROM scoped_sessions)::int AS sessions,
            (SELECT count(DISTINCT user_id) FROM scoped_sessions)::int AS participants,
            (SELECT count(*) FROM learner_activity_events a WHERE a.event_type = 'recommendation_explanation_viewed' AND a.occurred_at >= $1 AND a.occurred_at < $2
               AND a.user_id IN (SELECT user_id FROM scoped_sessions))::int AS explanation_views,
            (SELECT count(*) FROM learner_activity_events a WHERE a.event_type = 'training_viewed' AND a.occurred_at >= $1 AND a.occurred_at < $2
               AND a.user_id IN (SELECT user_id FROM scoped_sessions))::int AS training_views`,
    params,
  );
  return {
    feedbackViews: row.feedback_views,
    feedbackViewRate: rate(row.feedback_views, row.feedback_opportunities),
    recommendationExplanationViews: row.explanation_views,
    trainingViews: row.training_views,
    sessionsPerParticipant: row.participants > 0 ? Math.round((row.sessions / row.participants) * 10) / 10 : null,
  };
}

export interface BehaviorMetrics {
  learners: number;
  decisions: number;
  safeDecisionRate: number | null;
  partiallySafeDecisionRate: number | null;
  unsafeDecisionRate: number | null;
  inspectedBeforeDecidingRate: number | null;
  clickRate: { rate: number | null; sessions: number; opportunities: number };
  disclosureRate: { rate: number | null; sessions: number; opportunities: number };
  reportRate: { rate: number | null; sessions: number; opportunities: number };
  verificationRate: { rate: number | null; sessions: number; opportunities: number };
  medianSecondsToReportDecision: number | null;
  learnersWithRepeatedErrorPattern: number;
}

export async function behaviorMetrics(db: Queryable, scope: Scope): Promise<BehaviorMetrics> {
  const { cte, params } = scopedSessionsSql(scope);
  const base = `WITH ${cte},
    facts AS (SELECT f.* FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id WHERE f.is_choice),
    session_flags AS (
      SELECT s.id, s.user_id, s.measurable_behaviors,
             bool_or(f.behaviors && $${params.length + 1}::text[]) AS clicked,
             bool_or(f.behaviors && $${params.length + 2}::text[]) AS disclosed,
             bool_or('reported' = ANY(f.behaviors)) AS reported,
             bool_or('verified_independent_channel' = ANY(f.behaviors)) AS verified
        FROM scoped_sessions s JOIN facts f ON f.session_id = s.id
       GROUP BY s.id, s.user_id, s.measurable_behaviors)`;
  const allParams = [...params, CLICK_BEHAVIORS, DISCLOSURE_BEHAVIORS, DECISION_TIME_CAP_MS];
  const row = await one<Record<string, number | null>>(
    db,
    `${base}
     SELECT
       (SELECT count(DISTINCT user_id) FROM facts)::int AS learners,
       (SELECT count(*) FROM facts WHERE classification <> 'neutral')::int AS decisions,
       (SELECT count(*) FROM facts WHERE classification = 'safe')::int AS safe,
       (SELECT count(*) FROM facts WHERE classification = 'partially_safe')::int AS partially_safe,
       (SELECT count(*) FROM facts WHERE classification = 'unsafe')::int AS unsafe,
       (SELECT count(*) FROM facts WHERE classification <> 'neutral' AND inspected_before)::int AS inspected,
       (SELECT count(*) FROM session_flags WHERE measurable_behaviors && $${params.length + 1}::text[])::int AS click_opp,
       (SELECT count(*) FROM session_flags WHERE clicked AND measurable_behaviors && $${params.length + 1}::text[])::int AS clicks,
       (SELECT count(*) FROM session_flags WHERE measurable_behaviors && $${params.length + 2}::text[])::int AS disclosure_opp,
       (SELECT count(*) FROM session_flags WHERE disclosed AND measurable_behaviors && $${params.length + 2}::text[])::int AS disclosures,
       (SELECT count(*) FROM session_flags WHERE 'reported' = ANY(measurable_behaviors))::int AS report_opp,
       (SELECT count(*) FROM session_flags WHERE reported AND 'reported' = ANY(measurable_behaviors))::int AS reports,
       (SELECT count(*) FROM session_flags WHERE 'verified_independent_channel' = ANY(measurable_behaviors))::int AS verify_opp,
       (SELECT count(*) FROM session_flags WHERE verified AND 'verified_independent_channel' = ANY(measurable_behaviors))::int AS verifications,
       (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY decision_ms) FROM facts
         WHERE 'reported' = ANY(behaviors) AND decision_ms IS NOT NULL AND decision_ms <= $${params.length + 3}) AS median_report_ms,
       (SELECT count(DISTINCT user_id) FROM (
          SELECT f.user_id, cue FROM facts f, unnest(f.cues) AS cue WHERE f.classification = 'unsafe' GROUP BY f.user_id, cue HAVING count(*) >= 2
        ) repeated)::int AS repeated`,
    allParams,
  );
  const n = (k: string) => Number(row[k] ?? 0);
  return {
    learners: n("learners"),
    decisions: n("decisions"),
    safeDecisionRate: rate(n("safe"), n("decisions")),
    partiallySafeDecisionRate: rate(n("partially_safe"), n("decisions")),
    unsafeDecisionRate: rate(n("unsafe"), n("decisions")),
    inspectedBeforeDecidingRate: rate(n("inspected"), n("decisions")),
    clickRate: { rate: rate(n("clicks"), n("click_opp")), sessions: n("clicks"), opportunities: n("click_opp") },
    disclosureRate: { rate: rate(n("disclosures"), n("disclosure_opp")), sessions: n("disclosures"), opportunities: n("disclosure_opp") },
    reportRate: { rate: rate(n("reports"), n("report_opp")), sessions: n("reports"), opportunities: n("report_opp") },
    verificationRate: { rate: rate(n("verifications"), n("verify_opp")), sessions: n("verifications"), opportunities: n("verify_opp") },
    medianSecondsToReportDecision: row.median_report_ms === null ? null : Math.round(Number(row.median_report_ms) / 1000),
    learnersWithRepeatedErrorPattern: n("repeated"),
  };
}

export async function monthlyTrend(db: Queryable, scope: Scope, k: number) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ month: Date; learners: number; completed: number; decisions: number; safe: number; unsafe: number; click_opp: number; clicks: number; report_opp: number; reports: number }>(
    db,
    `WITH ${cte},
      facts AS (SELECT f.*, date_trunc('month', s.started_at) AS month FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id WHERE f.is_choice),
      flags AS (
        SELECT s.id, date_trunc('month', s.started_at) AS month, s.measurable_behaviors,
               bool_or(f.behaviors && $${params.length + 1}::text[]) AS clicked, bool_or('reported' = ANY(f.behaviors)) AS reported
          FROM scoped_sessions s JOIN facts f ON f.session_id = s.id GROUP BY s.id, s.started_at, s.measurable_behaviors)
     SELECT m.month,
            (SELECT count(DISTINCT user_id) FROM scoped_sessions s WHERE date_trunc('month', s.started_at) = m.month)::int AS learners,
            (SELECT count(*) FROM scoped_sessions s WHERE date_trunc('month', s.started_at) = m.month AND s.status = 'completed')::int AS completed,
            (SELECT count(*) FROM facts f WHERE f.month = m.month AND f.classification <> 'neutral')::int AS decisions,
            (SELECT count(*) FROM facts f WHERE f.month = m.month AND f.classification = 'safe')::int AS safe,
            (SELECT count(*) FROM facts f WHERE f.month = m.month AND f.classification = 'unsafe')::int AS unsafe,
            (SELECT count(*) FROM flags g WHERE g.month = m.month AND g.measurable_behaviors && $${params.length + 1}::text[])::int AS click_opp,
            (SELECT count(*) FROM flags g WHERE g.month = m.month AND g.clicked AND g.measurable_behaviors && $${params.length + 1}::text[])::int AS clicks,
            (SELECT count(*) FROM flags g WHERE g.month = m.month AND 'reported' = ANY(g.measurable_behaviors))::int AS report_opp,
            (SELECT count(*) FROM flags g WHERE g.month = m.month AND g.reported AND 'reported' = ANY(g.measurable_behaviors))::int AS reports
       FROM (SELECT DISTINCT date_trunc('month', started_at) AS month FROM scoped_sessions) m
      ORDER BY m.month`,
    [...params, CLICK_BEHAVIORS],
  );
  return rows.map((r) => ({
    month: r.month.toISOString().slice(0, 7),
    ...suppress(r.learners, k, {
      learners: r.learners,
      completedSessions: r.completed,
      safeDecisionRate: rate(r.safe, r.decisions),
      unsafeDecisionRate: rate(r.unsafe, r.decisions),
      clickRate: rate(r.clicks, r.click_opp),
      reportRate: rate(r.reports, r.report_opp),
    }),
  }));
}

/** Cue-level performance patterns across learners — "human-risk themes", not diagnoses. */
export async function cueThemes(db: Queryable, scope: Scope, k: number, cueName: (id: string) => string) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ cue: string; decisions: number; unsafe: number; learners: number }>(
    db,
    `WITH ${cte}
     SELECT cue, count(*)::int AS decisions, count(*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe, count(DISTINCT f.user_id)::int AS learners
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id, unnest(f.cues) AS cue
      WHERE f.is_choice AND f.classification <> 'neutral'
      GROUP BY cue`,
    params,
  );
  return rows
    .map((r) => ({ cue: r.cue, name: cueName(r.cue), ...suppress(r.learners, k, { decisions: r.decisions, unsafeRate: rate(r.unsafe, r.decisions), learners: r.learners }) }))
    .sort((a, b) => (b.suppressed ? -1 : (b as { unsafeRate: number }).unsafeRate ?? 0) - (a.suppressed ? -1 : (a as { unsafeRate: number }).unsafeRate ?? 0));
}

export async function domainPerformance(db: Queryable, scope: Scope, k: number, domainName: (id: string) => string) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ domain_id: string; decisions: number; safe: number; unsafe: number; learners: number; sessions: number }>(
    db,
    `WITH ${cte}
     SELECT s.domain_id, count(f.*) FILTER (WHERE f.classification <> 'neutral')::int AS decisions,
            count(f.*) FILTER (WHERE f.classification = 'safe')::int AS safe, count(f.*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe,
            count(DISTINCT s.user_id)::int AS learners, count(DISTINCT s.id)::int AS sessions
       FROM scoped_sessions s LEFT JOIN decision_facts f ON f.session_id = s.id AND f.is_choice
      GROUP BY s.domain_id ORDER BY s.domain_id`,
    params,
  );
  return rows.map((r) => ({
    domain: r.domain_id,
    name: domainName(r.domain_id),
    ...suppress(r.learners, k, { sessions: r.sessions, learners: r.learners, safeDecisionRate: rate(r.safe, r.decisions), unsafeDecisionRate: rate(r.unsafe, r.decisions) }),
  }));
}

export async function departmentBreakdown(db: Queryable, scope: Scope, k: number) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ department_id: string | null; name: string | null; learners: number; decisions: number; safe: number; report_opp: number; reports: number }>(
    db,
    `WITH ${cte},
      flags AS (SELECT s.id, s.department_id, s.measurable_behaviors, bool_or('reported' = ANY(f.behaviors)) AS reported
                  FROM scoped_sessions s JOIN decision_facts f ON f.session_id = s.id AND f.is_choice GROUP BY s.id, s.department_id, s.measurable_behaviors)
     SELECT s.department_id, d.name, count(DISTINCT s.user_id)::int AS learners,
            (SELECT count(*) FROM decision_facts f JOIN scoped_sessions s2 ON s2.id = f.session_id WHERE f.is_choice AND f.classification <> 'neutral' AND s2.department_id IS NOT DISTINCT FROM s.department_id)::int AS decisions,
            (SELECT count(*) FROM decision_facts f JOIN scoped_sessions s2 ON s2.id = f.session_id WHERE f.is_choice AND f.classification = 'safe' AND s2.department_id IS NOT DISTINCT FROM s.department_id)::int AS safe,
            (SELECT count(*) FROM flags g WHERE g.department_id IS NOT DISTINCT FROM s.department_id AND 'reported' = ANY(g.measurable_behaviors))::int AS report_opp,
            (SELECT count(*) FROM flags g WHERE g.department_id IS NOT DISTINCT FROM s.department_id AND g.reported AND 'reported' = ANY(g.measurable_behaviors))::int AS reports
       FROM scoped_sessions s LEFT JOIN departments d ON d.id = s.department_id
      GROUP BY s.department_id, d.name ORDER BY d.name NULLS LAST`,
    params,
  );
  return rows.map((r) => ({
    departmentId: r.department_id,
    name: r.name ?? "No department",
    ...suppress(r.learners, k, { learners: r.learners, safeDecisionRate: rate(r.safe, r.decisions), reportRate: rate(r.reports, r.report_opp) }),
  }));
}

/** Current skill-level distribution (from the cached skill state) for learners in scope. */
export async function skillDistribution(db: Queryable, scope: Scope, k: number, skillName: (id: string) => string) {
  const filters: string[] = [];
  const params: unknown[] = [];
  if (scope.departmentIds) {
    params.push(scope.departmentIds);
    filters.push(`u.department_id = ANY($${params.length}::uuid[])`);
  }
  if (scope.jobRole) {
    params.push(scope.jobRole);
    filters.push(`u.job_role = $${params.length}`);
  }
  const rows = await many<{ skill_id: string; level: string; learners: number; oldest_computed_at: Date | null }>(
    db,
    `SELECT st.skill_id, st.level, count(*)::int AS learners, min(st.computed_at) AS oldest_computed_at
       FROM user_skill_states st JOIN users u ON u.id = st.user_id
      WHERE u.status = 'active' ${filters.length ? `AND ${filters.join(" AND ")}` : ""}
      GROUP BY st.skill_id, st.level`,
    params,
  );
  const bySkill = new Map<string, Record<string, number>>();
  for (const r of rows) bySkill.set(r.skill_id, { ...(bySkill.get(r.skill_id) ?? {}), [r.level]: r.learners });
  const computedAtValues = rows.map((r) => r.oldest_computed_at).filter((d): d is Date => d !== null);
  const skills = [...bySkill.entries()]
    .map(([skillId, levels]) => {
      const total = Object.values(levels).reduce((a, b) => a + b, 0);
      const evidenced = total - (levels.insufficient_evidence ?? 0);
      return {
        skillId,
        name: skillName(skillId),
        ...suppress(evidenced, k, {
          assessedLearners: evidenced,
          levels: { emerging: levels.emerging ?? 0, developing: levels.developing ?? 0, proficient: levels.proficient ?? 0, strong: levels.strong ?? 0 },
          gapShare: rate((levels.emerging ?? 0) + (levels.developing ?? 0), evidenced),
        }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    skills,
    // Cached levels decay with time, so reports state how fresh the cache is (npm run skills:refresh).
    freshness: {
      oldestComputedAt: computedAtValues.length ? new Date(Math.min(...computedAtValues.map((d) => d.getTime()))).toISOString() : null,
      newestComputedAt: computedAtValues.length ? new Date(Math.max(...computedAtValues.map((d) => d.getTime()))).toISOString() : null,
    },
  };
}

/**
 * Longitudinal change: first evidenced level vs latest level per learner-skill, and retention
 * (proficient+ levels that remain proficient+ when reassessed after the staleness period).
 */
export async function longitudinalChange(db: Queryable, scope: Scope, k: number, staleAfterDays: number) {
  const filters: string[] = ["sn.captured_at < $1"];
  const params: unknown[] = [scope.to.toISOString(), staleAfterDays];
  if (scope.departmentIds) {
    params.push(scope.departmentIds);
    filters.push(`u.department_id = ANY($${params.length}::uuid[])`);
  }
  if (scope.jobRole) {
    params.push(scope.jobRole);
    filters.push(`u.job_role = $${params.length}`);
  }
  const row = await one<{ learners: number; pairs: number; improved: number; same: number; declined: number; retention_checks: number; retained: number }>(
    db,
    `WITH snaps AS (
        SELECT sn.user_id, sn.skill_id, sn.captured_at, ${LEVEL_RANK} AS rank
          FROM skill_state_snapshots sn JOIN users u ON u.id = sn.user_id
         WHERE ${filters.join(" AND ")} AND sn.level <> 'insufficient_evidence'),
      ends AS (
        SELECT user_id, skill_id,
               (array_agg(rank ORDER BY captured_at))[1] AS first_rank,
               (array_agg(rank ORDER BY captured_at DESC))[1] AS last_rank, count(*) AS n
          FROM snaps GROUP BY user_id, skill_id HAVING count(*) >= 2),
      retention AS (
        SELECT rank, lead(rank) OVER w AS next_rank, lead(captured_at) OVER w - captured_at AS gap
          FROM snaps WINDOW w AS (PARTITION BY user_id, skill_id ORDER BY captured_at))
     SELECT (SELECT count(DISTINCT user_id) FROM ends)::int AS learners,
            (SELECT count(*) FROM ends)::int AS pairs,
            (SELECT count(*) FROM ends WHERE last_rank > first_rank)::int AS improved,
            (SELECT count(*) FROM ends WHERE last_rank = first_rank)::int AS same,
            (SELECT count(*) FROM ends WHERE last_rank < first_rank)::int AS declined,
            (SELECT count(*) FROM retention WHERE rank >= 3 AND next_rank IS NOT NULL AND gap >= make_interval(days => $2))::int AS retention_checks,
            (SELECT count(*) FROM retention WHERE rank >= 3 AND next_rank >= 3 AND gap >= make_interval(days => $2))::int AS retained`,
    params,
  );
  return suppress(row.learners, k, {
    learners: row.learners,
    learnerSkillPairs: row.pairs,
    improvedShare: rate(row.improved, row.pairs),
    unchangedShare: rate(row.same, row.pairs),
    declinedShare: rate(row.declined, row.pairs),
    retention: { checks: row.retention_checks, retainedShare: rate(row.retained, row.retention_checks) },
  });
}
