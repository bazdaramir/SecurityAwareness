import {
  HIGH_AMBIGUITY_CONTEXT,
  HIGH_AMBIGUITY_THRESHOLD,
  INTELLIGENCE_FLAG_LABELS,
  isDecisionNode,
  pressureCoverage,
  recoveryCoverage,
  scenarioIntelligence,
  type DecisionNode,
} from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, one, type Queryable } from "../db/db.js";
import { rate, suppress } from "./privacy.js";
import { scopedSessionsSql, type Scope } from "./scope.js";

/**
 * Stage 3 behavioral analytics (docs/STAGE3_DESIGN.md §5–§9). All figures describe decisions made in
 * simulated scenarios on this platform. Every group-level figure is suppressed below the organization's
 * minimum group size, and nothing here identifies or ranks individuals.
 */

const DAY_MS = 86_400_000;
// PRODUCT DECISIONS (docs/STAGE3_DESIGN.md §10).
const GROUP_CONTEXT_MIN_DECISIONS = 10;
const GROUP_CONTEXT_MIN_GAP = 0.15;
const SKILL_GAP_MIN_EVIDENCE = 10;
const INTERVENTION_BEFORE_DAYS = 90;
const INTERVENTION_AFTER_DAYS = 60;
const INTERVENTION_RETENTION_DAYS = 180;
const INTERVENTION_AFTER_ITEMS = 3;
const INTERVENTION_NON_COMPLETION_DAYS = 7;
const INTERVENTION_MIN_SAMPLE = 10;
const INTERVENTION_MEANINGFUL_DIFFERENCE = 0.15;

const contextSql = (factAlias: string, versionAlias: string) =>
  `unnest(${factAlias}.cues || CASE WHEN (${versionAlias}.difficulty->>'ambiguity')::int >= ${HIGH_AMBIGUITY_THRESHOLD} THEN ARRAY['${HIGH_AMBIGUITY_CONTEXT}'] ELSE ARRAY[]::text[] END)`;

// --- Decision path and recovery ----------------------------------------------------------------

export async function decisionPathSummary(db: Queryable, scope: Scope) {
  const { cte, params } = scopedSessionsSql(scope);
  const r = await one<Record<string, number>>(
    db,
    `WITH ${cte}
     SELECT count(DISTINCT p.user_id)::int AS learners,
            count(*)::int AS sessions,
            count(*) FILTER (WHERE p.signals_available)::int AS signals_available,
            count(*) FILTER (WHERE p.signals_available AND p.signal_inspected)::int AS signal_inspected,
            count(*) FILTER (WHERE p.verification = 'independent')::int AS verified_independent,
            count(*) FILTER (WHERE p.verification = 'in_band')::int AS verified_in_band,
            count(*) FILTER (WHERE p.first_decision = 'safe')::int AS first_safe,
            count(*) FILTER (WHERE p.first_decision = 'partially_safe')::int AS first_partial,
            count(*) FILTER (WHERE p.first_decision = 'unsafe')::int AS first_unsafe,
            count(*) FILTER (WHERE p.consequence = 'secure')::int AS secure,
            count(*) FILTER (WHERE p.consequence = 'contained')::int AS contained,
            count(*) FILTER (WHERE p.consequence = 'compromised')::int AS compromised,
            count(*) FILTER (WHERE p.mistake_node_id IS NOT NULL)::int AS mistakes,
            count(*) FILTER (WHERE p.mistake_node_id IS NOT NULL AND p.knowing_doing_gap)::int AS knowing_doing,
            count(*) FILTER (WHERE p.recovery_opportunity)::int AS rec_opp,
            count(*) FILTER (WHERE p.recovery_opportunity AND p.recovery_detected)::int AS rec_detected,
            count(*) FILTER (WHERE p.recovery_opportunity AND p.recovery_stopped)::int AS rec_stopped,
            count(*) FILTER (WHERE p.recovery_opportunity AND p.recovery_reported)::int AS rec_reported,
            count(*) FILTER (WHERE p.recovery_opportunity AND p.recovery_concealed)::int AS rec_concealed,
            count(*) FILTER (WHERE p.recovery_opportunity AND p.recovery_contained)::int AS rec_contained,
            count(*) FILTER (WHERE p.recovery_outcome = 'recovered')::int AS recovered,
            count(*) FILTER (WHERE p.recovery_outcome = 'partially_recovered')::int AS partially_recovered,
            count(*) FILTER (WHERE p.recovery_outcome = 'not_recovered')::int AS not_recovered,
            count(*) FILTER (WHERE p.recovery_outcome = 'no_opportunity')::int AS no_opportunity
       FROM session_paths p JOIN scoped_sessions s ON s.id = p.session_id`,
    params,
  );
  return {
    learners: r.learners!,
    path: {
      sessions: r.sessions!,
      signal: { opportunities: r.signals_available!, inspectedRate: rate(r.signal_inspected!, r.signals_available!) },
      verification: { independentRate: rate(r.verified_independent!, r.sessions!), inBandRate: rate(r.verified_in_band!, r.sessions!) },
      firstDecision: { safeRate: rate(r.first_safe!, r.sessions!), partiallySafeRate: rate(r.first_partial!, r.sessions!), unsafeRate: rate(r.first_unsafe!, r.sessions!) },
      consequence: { secureRate: rate(r.secure!, r.sessions!), containedRate: rate(r.contained!, r.sessions!), compromisedRate: rate(r.compromised!, r.sessions!) },
      knowingDoingGap: { sessionsWithUnsafeDecision: r.mistakes!, rate: rate(r.knowing_doing!, r.mistakes!) },
    },
    recovery: {
      mistakes: r.mistakes!,
      opportunities: r.rec_opp!,
      withoutOpportunity: r.no_opportunity!,
      detectedRate: rate(r.rec_detected!, r.rec_opp!),
      stoppedRate: rate(r.rec_stopped!, r.rec_opp!),
      reportedRate: rate(r.rec_reported!, r.rec_opp!),
      concealedRate: rate(r.rec_concealed!, r.rec_opp!),
      containedRate: rate(r.rec_contained!, r.rec_opp!),
      outcomes: { recovered: r.recovered!, partiallyRecovered: r.partially_recovered!, notRecovered: r.not_recovered! },
    },
  };
}

// --- Organization-level pressure context -------------------------------------------------------

export async function pressureContexts(db: Queryable, scope: Scope, k: number, name: (id: string) => string) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ ctx: string; n: number; unsafe: number; learners: number }>(
    db,
    `WITH ${cte}
     SELECT ctx, count(*)::int AS n, count(*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe, count(DISTINCT f.user_id)::int AS learners
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id JOIN scenario_versions v ON v.id = f.scenario_version_id,
            ${contextSql("f", "v")} AS ctx
      WHERE f.is_choice AND f.classification <> 'neutral'
      GROUP BY ctx`,
    params,
  );
  const total = await one<{ n: number; unsafe: number }>(
    db,
    `WITH ${cte}
     SELECT count(*)::int AS n, count(*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id WHERE f.is_choice AND f.classification <> 'neutral'`,
    params,
  );
  return rows
    .map((r) => {
      const unsafeRate = rate(r.unsafe, r.n);
      const withoutRate = rate(total.unsafe - r.unsafe, total.n - r.n);
      return {
        id: r.ctx,
        name: name(r.ctx),
        ...suppress(r.learners, k, {
          learners: r.learners,
          decisions: r.n,
          unsafeRate,
          withoutUnsafeRate: withoutRate,
          gap: unsafeRate !== null && withoutRate !== null ? Math.round((unsafeRate - withoutRate) * 1000) / 1000 : null,
        }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// --- Intervention effectiveness ----------------------------------------------------------------

interface InterventionGroup {
  learners: number;
  beforeSafeRate: number | null;
  afterSafeRate: number | null;
  change: number | null;
  retention: { learners: number; safeRate: number | null };
}

export type InterventionAssessment = "insufficient_data" | "appears_helpful" | "no_observable_difference" | "appears_worse";

/**
 * Before → Intervention → After → Retention per micro-training, compared with learners who were offered
 * the same refresher after a mistake but did not complete it. Observational: completers self-select, and
 * both groups were selected after a failure (so both regress toward their mean). The comparison controls
 * for the second effect, not the first. Never presented as causal.
 */
export async function interventionEffectiveness(db: Queryable, catalog: Catalog, scope: Scope, k: number) {
  const params: unknown[] = [scope.from.toISOString(), scope.to.toISOString()];
  const userFilter: string[] = [];
  if (scope.departmentIds) {
    params.push(scope.departmentIds);
    userFilter.push(`u.department_id = ANY($${params.length}::uuid[])`);
  }
  if (scope.jobRole) {
    params.push(scope.jobRole);
    userFilter.push(`u.job_role = $${params.length}`);
  }
  const where = userFilter.length ? `AND ${userFilter.join(" AND ")}` : "";
  const completions = await many<{ user_id: string; module_id: string; at: Date }>(
    db,
    `SELECT a.user_id, a.ref_id AS module_id, min(a.occurred_at) AS at
       FROM learner_activity_events a JOIN users u ON u.id = a.user_id
      WHERE a.event_type = 'training_completed' AND a.occurred_at >= $1 AND a.occurred_at < $2 ${where}
      GROUP BY a.user_id, a.ref_id`,
    params,
  );
  const offers = await many<{ user_id: string; module_id: string; at: Date }>(
    db,
    `SELECT r.user_id, r.training_module_id AS module_id, min(r.created_at) AS at
       FROM recommendations r JOIN users u ON u.id = r.user_id
      WHERE r.training_module_id IS NOT NULL AND r.created_at >= $1 AND r.created_at < $2 ${where}
        AND NOT EXISTS (
          SELECT 1 FROM learner_activity_events a
           WHERE a.user_id = r.user_id AND a.event_type = 'training_completed' AND a.ref_id = r.training_module_id
             AND a.occurred_at >= r.created_at - interval '${INTERVENTION_NON_COMPLETION_DAYS} days'
             AND a.occurred_at <= r.created_at + interval '${INTERVENTION_NON_COMPLETION_DAYS} days')
      GROUP BY r.user_id, r.training_module_id`,
    params,
  );
  const completedPairs = new Set(completions.map((c) => `${c.user_id}|${c.module_id}`));
  const comparison = offers.filter((o) => !completedPairs.has(`${o.user_id}|${o.module_id}`));
  const users = [...new Set([...completions, ...comparison].map((x) => x.user_id))];
  const evidence = users.length
    ? await many<{ user_id: string; skill_id: string; delta: number; occurred_at: Date }>(
        db,
        "SELECT user_id, skill_id, delta, occurred_at FROM skill_evidence WHERE user_id = ANY($1::uuid[]) ORDER BY occurred_at, id",
        [users],
      )
    : [];
  const byUser = new Map<string, typeof evidence>();
  for (const e of evidence) byUser.set(e.user_id, [...(byUser.get(e.user_id) ?? []), e]);

  const measure = (list: Array<{ user_id: string; at: Date }>, skills: string[]): InterventionGroup => {
    const befores: number[] = [];
    const afters: number[] = [];
    const retained: number[] = [];
    for (const item of list) {
      const t = item.at.getTime();
      const items = (byUser.get(item.user_id) ?? []).filter((e) => skills.includes(e.skill_id));
      const before = items.filter((e) => e.occurred_at.getTime() < t && e.occurred_at.getTime() >= t - INTERVENTION_BEFORE_DAYS * DAY_MS);
      const after = items.filter((e) => e.occurred_at.getTime() > t && e.occurred_at.getTime() <= t + INTERVENTION_AFTER_DAYS * DAY_MS).slice(0, INTERVENTION_AFTER_ITEMS);
      const later = items.filter((e) => e.occurred_at.getTime() >= t + INTERVENTION_AFTER_DAYS * DAY_MS && e.occurred_at.getTime() <= t + INTERVENTION_RETENTION_DAYS * DAY_MS);
      if (before.length === 0 || after.length === 0) continue;
      befores.push(safeShare(before));
      afters.push(safeShare(after));
      if (later.length > 0) retained.push(safeShare(later));
    }
    const beforeSafeRate = mean(befores);
    const afterSafeRate = mean(afters);
    return {
      learners: befores.length,
      beforeSafeRate,
      afterSafeRate,
      change: beforeSafeRate !== null && afterSafeRate !== null ? round(afterSafeRate - beforeSafeRate) : null,
      retention: { learners: retained.length, safeRate: mean(retained) },
    };
  };

  const minSample = Math.max(k, INTERVENTION_MIN_SAMPLE);
  // The retention subgroup is smaller than the group it comes from, so it is suppressed on its own.
  const visible = (group: InterventionGroup) =>
    group.learners >= k
      ? { suppressed: false as const, ...group, retention: group.retention.learners >= k ? group.retention : { learners: null, safeRate: null } }
      : { suppressed: true as const, learners: null };
  return [...catalog.trainingModules.values()]
    .map((module) => {
      const completed = measure(completions.filter((c) => c.module_id === module.id), module.skills);
      const notCompleted = measure(comparison.filter((c) => c.module_id === module.id), module.skills);
      const enough = completed.learners >= minSample && notCompleted.learners >= minSample;
      const difference = enough && completed.change !== null && notCompleted.change !== null ? round(completed.change - notCompleted.change) : null;
      const assessment: InterventionAssessment =
        difference === null
          ? "insufficient_data"
          : difference >= INTERVENTION_MEANINGFUL_DIFFERENCE
            ? "appears_helpful"
            : difference <= -INTERVENTION_MEANINGFUL_DIFFERENCE
              ? "appears_worse"
              : "no_observable_difference";
      return {
        moduleId: module.id,
        title: module.title,
        skills: module.skills.map((id) => ({ id, name: catalog.skillName(id) })),
        completed: visible(completed),
        notCompleted: visible(notCompleted),
        differenceInChange: difference,
        assessment,
        minimumSample: minSample,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export const INTERVENTION_CAVEATS = [
  "Observational comparison, not an experiment: people who complete a refresher may differ from those who don't.",
  "Both groups were offered the refresher after a risky decision, so both tend to improve regardless (regression to the mean); the comparison group is there to account for that.",
  `Before = the ${INTERVENTION_BEFORE_DAYS} days before; after = the next ${INTERVENTION_AFTER_ITEMS} related decisions within ${INTERVENTION_AFTER_DAYS} days; retention = related decisions ${INTERVENTION_AFTER_DAYS}–${INTERVENTION_RETENTION_DAYS} days later.`,
];

// --- Scenario intelligence -----------------------------------------------------------------------

export async function scenarioIntelligenceReport(db: Queryable, catalog: Catalog, scope: Scope) {
  const { cte, params } = scopedSessionsSql(scope);
  const sessions = await many<{ version_id: string; user_id: string; first_decision: string | null }>(
    db,
    `WITH ${cte}
     SELECT s.version_id, s.user_id, p.first_decision FROM session_paths p JOIN scoped_sessions s ON s.id = p.session_id WHERE p.first_decision IS NOT NULL`,
    params,
  );
  const perUserVersion = await many<{ user_id: string; version_id: string; decisions: number; safe: number }>(
    db,
    `WITH ${cte}
     SELECT s.user_id, s.version_id, count(*)::int AS decisions, count(*) FILTER (WHERE f.classification = 'safe')::int AS safe
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id
      WHERE f.is_choice AND f.classification <> 'neutral'
      GROUP BY s.user_id, s.version_id`,
    params,
  );
  const unsafeChoices = await many<{ version_id: string; node_id: string; option_id: string; n: number }>(
    db,
    `WITH ${cte}
     SELECT s.version_id, f.node_id, f.option_id, count(*)::int AS n
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id
      WHERE f.is_choice AND f.classification = 'unsafe'
      GROUP BY s.version_id, f.node_id, f.option_id`,
    params,
  );

  const totals = new Map<string, { decisions: number; safe: number }>();
  for (const row of perUserVersion) {
    const t = totals.get(row.user_id) ?? { decisions: 0, safe: 0 };
    totals.set(row.user_id, { decisions: t.decisions + row.decisions, safe: t.safe + row.safe });
  }
  const own = new Map(perUserVersion.map((r) => [`${r.user_id}|${r.version_id}`, r]));
  // Rest score: the learner's safe share in every OTHER scenario version, so the item is not correlated with itself.
  const restScore = (userId: string, versionId: string) => {
    const total = totals.get(userId);
    const self = own.get(`${userId}|${versionId}`);
    if (!total) return null;
    const decisions = total.decisions - (self?.decisions ?? 0);
    return decisions > 0 ? (total.safe - (self?.safe ?? 0)) / decisions : null;
  };

  const published = await catalog.publishedVersions(db);
  const versionIds = [...new Set([...published.map((v) => v.id), ...sessions.map((s) => s.version_id)])];
  const versions = await Promise.all(versionIds.map((id) => catalog.getVersion(id, db)));
  const inputs = versions.map((version) => {
    const labels = new Map<string, string>();
    for (const node of version.definition.nodes) if (isDecisionNode(node)) (node as DecisionNode).options.forEach((o) => labels.set(`${node.id}|${o.id}`, o.label));
    return {
      key: `${version.key} v${version.version}`,
      title: version.definition.title,
      domain: version.metadata.domain,
      challengeLevel: version.metadata.challengeLevel,
      targetSkills: version.metadata.targetSkills,
      cues: version.metadata.cues,
      recoveryCoverage: recoveryCoverage(version.definition, catalog.roles).share,
      sessions: sessions
        .filter((s) => s.version_id === version.id)
        .map((s) => ({ firstDecisionSafe: s.first_decision === "safe", restScore: restScore(s.user_id, version.id) })),
      unsafeChoices: unsafeChoices
        .filter((c) => c.version_id === version.id)
        .map((c) => ({ optionId: `${c.node_id}/${c.option_id}`, label: labels.get(`${c.node_id}|${c.option_id}`) ?? c.option_id, count: c.n })),
      versionId: version.id,
      status: version.status,
    };
  });
  const intelligence = scenarioIntelligence(inputs);
  return {
    scenarios: intelligence
      .map((result, i) => ({
        ...result,
        scenarioVersionId: inputs[i]!.versionId,
        status: inputs[i]!.status,
        challengeLevel: inputs[i]!.challengeLevel,
        flags: result.flags.map((flag) => ({ flag, label: INTELLIGENCE_FLAG_LABELS[flag] })),
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    pressureCoverage: pressureCoverage(
      published.map((v) => ({ key: v.key, cues: v.metadata.cues })),
      [...catalog.taxonomy.cues.keys()],
    ).map((c) => ({ ...c, name: catalog.cueName(c.cue) })),
  };
}

// --- Human risk map ------------------------------------------------------------------------------

interface GroupRow {
  lvl: number;
  department_id: string | null;
  job_role: string | null;
  learners: number;
  decisions: number;
  safe: number;
  unsafe: number;
  report_opp: number;
  reports: number;
  rec_opp: number;
  rec_reported: number;
}

/**
 * Organization → Department → Role, each with behavior rates, the skills with the most unsafe evidence
 * and the pressures that are disproportionately hard for that group. Cells below the minimum group size
 * are suppressed; if a department would reveal a single suppressed role by subtraction, a second role is
 * suppressed as well (complementary suppression).
 */
export async function humanRiskMap(db: Queryable, catalog: Catalog, scope: Scope, k: number) {
  const { cte, params } = scopedSessionsSql(scope);
  const groups = await many<GroupRow>(
    db,
    `WITH ${cte},
      per_session AS (
        SELECT s.id, s.user_id, s.department_id, s.job_role,
               count(*) FILTER (WHERE f.classification <> 'neutral') AS decisions,
               count(*) FILTER (WHERE f.classification = 'safe') AS safe,
               count(*) FILTER (WHERE f.classification = 'unsafe') AS unsafe,
               'reported' = ANY(s.measurable_behaviors) AS report_opp,
               bool_or('reported' = ANY(f.behaviors)) AS reported
          FROM scoped_sessions s JOIN decision_facts f ON f.session_id = s.id AND f.is_choice
         GROUP BY s.id, s.user_id, s.department_id, s.job_role, s.measurable_behaviors)
     SELECT GROUPING(ps.department_id, ps.job_role)::int AS lvl, ps.department_id, ps.job_role,
            count(DISTINCT ps.user_id)::int AS learners, sum(ps.decisions)::int AS decisions, sum(ps.safe)::int AS safe, sum(ps.unsafe)::int AS unsafe,
            count(*) FILTER (WHERE ps.report_opp)::int AS report_opp, count(*) FILTER (WHERE ps.report_opp AND ps.reported)::int AS reports,
            count(p.*) FILTER (WHERE p.recovery_opportunity)::int AS rec_opp,
            count(p.*) FILTER (WHERE p.recovery_opportunity AND p.recovery_reported)::int AS rec_reported
       FROM per_session ps LEFT JOIN session_paths p ON p.session_id = ps.id
      GROUP BY GROUPING SETS ((), (ps.department_id), (ps.department_id, ps.job_role))`,
    params,
  );
  const skills = await many<{ lvl: number; department_id: string | null; job_role: string | null; skill_id: string; n: number; neg: number; learners: number }>(
    db,
    `WITH ${cte}
     SELECT GROUPING(s.department_id, s.job_role)::int AS lvl, s.department_id, s.job_role, e.skill_id,
            count(*)::int AS n, count(*) FILTER (WHERE e.delta < 0)::int AS neg, count(DISTINCT e.user_id)::int AS learners
       FROM skill_evidence e JOIN scoped_sessions s ON s.id = e.session_id
      GROUP BY GROUPING SETS ((e.skill_id), (s.department_id, e.skill_id), (s.department_id, s.job_role, e.skill_id))`,
    params,
  );
  const contexts = await many<{ lvl: number; department_id: string | null; job_role: string | null; ctx: string; n: number; unsafe: number; learners: number }>(
    db,
    `WITH ${cte}
     SELECT GROUPING(s.department_id, s.job_role)::int AS lvl, s.department_id, s.job_role, ctx,
            count(*)::int AS n, count(*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe, count(DISTINCT f.user_id)::int AS learners
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id JOIN scenario_versions v ON v.id = f.scenario_version_id,
            ${contextSql("f", "v")} AS ctx
      WHERE f.is_choice AND f.classification <> 'neutral'
      GROUP BY GROUPING SETS ((ctx), (s.department_id, ctx), (s.department_id, s.job_role, ctx))`,
    params,
  );
  const departments = await many<{ id: string; name: string }>(db, "SELECT id, name FROM departments");
  const deptName = new Map(departments.map((d) => [d.id, d.name]));

  // GROUPING() bitmask: 3 = organization, 1 = department, 0 = department + role.
  const sameGroup = (lvl: number, dept: string | null, role: string | null) => (r: { lvl: number; department_id: string | null; job_role: string | null }) =>
    r.lvl === lvl && (lvl === 3 || r.department_id === dept) && (lvl !== 0 || r.job_role === role);

  const describe = (row: GroupRow) => {
    const match = sameGroup(row.lvl, row.department_id, row.job_role);
    const skillGaps = skills
      .filter(match)
      .filter((s) => s.n >= SKILL_GAP_MIN_EVIDENCE && s.learners >= k)
      .map((s) => ({ skillId: s.skill_id, name: catalog.skillName(s.skill_id), unsafeEvidenceShare: rate(s.neg, s.n)!, observations: s.n }))
      .sort((a, b) => b.unsafeEvidenceShare - a.unsafeEvidenceShare || a.name.localeCompare(b.name))
      .slice(0, 3);
    const pressureHotspots = contexts
      .filter(match)
      .filter((c) => c.n >= GROUP_CONTEXT_MIN_DECISIONS && c.learners >= k && row.decisions - c.n > 0)
      .map((c) => {
        const under = c.unsafe / c.n;
        const without = (row.unsafe - c.unsafe) / (row.decisions - c.n);
        return { id: c.ctx, name: catalog.cueName(c.ctx), unsafeRate: round(under), withoutUnsafeRate: round(without), gap: round(under - without), decisions: c.n };
      })
      .filter((c) => c.gap >= GROUP_CONTEXT_MIN_GAP)
      .sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name))
      .slice(0, 3);
    return {
      learners: row.learners,
      safeDecisionRate: rate(row.safe, row.decisions),
      reportRate: rate(row.reports, row.report_opp),
      reportedAfterMistakeRate: rate(row.rec_reported, row.rec_opp),
      recoveryOpportunities: row.rec_opp,
      skillGaps,
      pressureHotspots,
    };
  };

  const org = groups.find((g) => g.lvl === 3);
  const departmentRows = groups.filter((g) => g.lvl === 1);
  const hiddenDepartments = new Set(departmentRows.filter((d) => d.learners < k).map((d) => d.department_id));
  if (org && org.learners >= k && hiddenDepartments.size === 1) {
    const next = departmentRows
      .filter((d) => !hiddenDepartments.has(d.department_id))
      .sort((a, b) => a.learners - b.learners || (a.department_id ?? "").localeCompare(b.department_id ?? ""))[0];
    if (next) hiddenDepartments.add(next.department_id);
  }
  const result = departmentRows
    .map((dept) => {
      const name = dept.department_id ? (deptName.get(dept.department_id) ?? "Unknown department") : "No department";
      if (hiddenDepartments.has(dept.department_id)) {
        return {
          departmentId: dept.department_id,
          name,
          suppressed: true as const,
          reason: dept.learners < k ? `Fewer than ${k} learners — hidden to protect individual privacy.` : "Hidden so a smaller department cannot be worked out by subtraction.",
        };
      }
      const roleRows = groups.filter((g) => g.lvl === 0 && g.department_id === dept.department_id);
      const hidden = new Set(roleRows.filter((r) => r.learners < k).map((r) => r.job_role));
      if (dept.learners >= k && hidden.size === 1) {
        const next = roleRows.filter((r) => !hidden.has(r.job_role)).sort((a, b) => a.learners - b.learners || (a.job_role ?? "").localeCompare(b.job_role ?? ""))[0];
        if (next) hidden.add(next.job_role);
      }
      const roles = roleRows
        .map((r) => ({
          jobRole: r.job_role ?? "Unspecified",
          ...(hidden.has(r.job_role)
            ? {
                suppressed: true as const,
                reason:
                  r.learners < k
                    ? `Fewer than ${k} learners — hidden to protect individual privacy.`
                    : "Hidden so a smaller group in this department cannot be worked out by subtraction.",
              }
            : { suppressed: false as const, ...describe(r) }),
        }))
        .sort((a, b) => a.jobRole.localeCompare(b.jobRole));
      return { departmentId: dept.department_id, name, suppressed: false as const, ...describe(dept), roles };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    organization: org ? suppress(org.learners, k, describe(org)) : { suppressed: true as const, reason: "No completed decisions in this period." },
    departments: result,
  };
}

function safeShare(items: ReadonlyArray<{ delta: number }>): number {
  return items.filter((e) => e.delta > 0).length / items.length;
}

function mean(values: number[]): number | null {
  return values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
