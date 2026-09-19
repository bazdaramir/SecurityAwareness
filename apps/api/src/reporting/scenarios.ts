import { isDecisionNode } from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, type Queryable } from "../db/db.js";
import { rate } from "./privacy.js";
import { scopedSessionsSql, type Scope } from "./scope.js";

/**
 * Scenario effectiveness (reference §22). Measures scenarios, not people. Calibration flags are
 * PRODUCT DECISIONS that prompt human review — they are not verdicts.
 */

const MIN_SESSIONS_FOR_CALIBRATION = 10;

export type CalibrationFlag =
  | "insufficient_data"
  | "possibly_too_easy"
  | "review_for_ambiguity_or_difficulty"
  | "review_length_or_clarity"
  | "difficulty_miscalibrated"
  | "within_expected_range";

export const CALIBRATION_LABELS: Record<CalibrationFlag, string> = {
  insufficient_data: `Fewer than ${MIN_SESSIONS_FOR_CALIBRATION} sessions — not enough data`,
  possibly_too_easy: "Almost everyone makes the safe first decision — may be too obvious",
  review_for_ambiguity_or_difficulty: "Most decisions are unsafe — review for ambiguity, realism or clarity",
  review_length_or_clarity: "High abandonment — review length and clarity",
  difficulty_miscalibrated: "Observed difficulty doesn't match the authored challenge level",
  within_expected_range: "Within expected range",
};

interface VersionStatsRow {
  version_id: string;
  key: string;
  version: number;
  title: string;
  status: string;
  domain_id: string;
  challenge_level: number;
  entry_node: string;
  started: number;
  completed: number;
  abandoned: number;
  learners: number;
  decisions: number;
  safe: number;
  unsafe: number;
  first_decisions: number;
  first_safe: number;
  median_decision_ms: number | null;
  report_opp: number;
  reports: number;
}

export function calibrationFlag(row: { started: number; completed: number; abandoned: number; decisions: number; unsafe: number; first_decisions: number; first_safe: number; challenge_level: number }): CalibrationFlag {
  if (row.started < MIN_SESSIONS_FOR_CALIBRATION) return "insufficient_data";
  const abandonment = rate(row.abandoned, row.completed + row.abandoned) ?? 0;
  const firstSafe = rate(row.first_safe, row.first_decisions) ?? 0;
  const unsafe = rate(row.unsafe, row.decisions) ?? 0;
  if (abandonment >= 0.3) return "review_length_or_clarity";
  if (unsafe >= 0.7) return "review_for_ambiguity_or_difficulty";
  if (firstSafe >= 0.9) return "possibly_too_easy";
  if ((row.challenge_level <= 2 && unsafe >= 0.5) || (row.challenge_level >= 4 && firstSafe >= 0.85)) return "difficulty_miscalibrated";
  return "within_expected_range";
}

export async function scenarioEffectiveness(db: Queryable, scope: Scope) {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<VersionStatsRow>(
    db,
    `WITH ${cte},
      flags AS (SELECT s.id, s.version_id, s.measurable_behaviors, bool_or('reported' = ANY(f.behaviors)) AS reported
                  FROM scoped_sessions s JOIN decision_facts f ON f.session_id = s.id AND f.is_choice GROUP BY s.id, s.version_id, s.measurable_behaviors)
     SELECT v.id AS version_id, sc.key, v.version, v.title, v.status, v.domain_id, v.challenge_level, v.definition->>'entryNodeId' AS entry_node,
            count(DISTINCT s.id)::int AS started,
            count(DISTINCT s.id) FILTER (WHERE s.status = 'completed')::int AS completed,
            count(DISTINCT s.id) FILTER (WHERE s.status = 'abandoned')::int AS abandoned,
            count(DISTINCT s.user_id)::int AS learners,
            count(f.*) FILTER (WHERE f.classification <> 'neutral')::int AS decisions,
            count(f.*) FILTER (WHERE f.classification = 'safe')::int AS safe,
            count(f.*) FILTER (WHERE f.classification = 'unsafe')::int AS unsafe,
            count(f.*) FILTER (WHERE f.node_id = v.definition->>'entryNodeId')::int AS first_decisions,
            count(f.*) FILTER (WHERE f.node_id = v.definition->>'entryNodeId' AND f.classification = 'safe')::int AS first_safe,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY f.decision_ms) FILTER (WHERE f.classification <> 'neutral') AS median_decision_ms,
            (SELECT count(*) FROM flags g WHERE g.version_id = v.id AND 'reported' = ANY(g.measurable_behaviors))::int AS report_opp,
            (SELECT count(*) FROM flags g WHERE g.version_id = v.id AND g.reported AND 'reported' = ANY(g.measurable_behaviors))::int AS reports
       FROM scoped_sessions s
       JOIN scenario_versions v ON v.id = s.version_id
       JOIN scenarios sc ON sc.id = v.scenario_id
       LEFT JOIN decision_facts f ON f.session_id = s.id AND f.is_choice
      GROUP BY v.id, sc.key
      ORDER BY sc.key, v.version`,
    params,
  );

  const impact = await skillImpact(db, scope);
  return rows.map((r) => {
    const flag = calibrationFlag(r);
    const i = impact.get(r.version_id);
    return {
      scenarioVersionId: r.version_id,
      key: r.key,
      version: r.version,
      title: r.title,
      status: r.status,
      domain: r.domain_id,
      challengeLevel: r.challenge_level,
      sessionsStarted: r.started,
      sessionsCompleted: r.completed,
      learners: r.learners,
      completionRate: rate(r.completed, r.started),
      abandonmentRate: rate(r.abandoned, r.completed + r.abandoned),
      safeDecisionRate: rate(r.safe, r.decisions),
      unsafeDecisionRate: rate(r.unsafe, r.decisions),
      firstDecisionSafeRate: rate(r.first_safe, r.first_decisions),
      medianDecisionSeconds: r.median_decision_ms === null ? null : Math.round(Number(r.median_decision_ms) / 1000),
      reportRate: rate(r.reports, r.report_opp),
      // Observational: what happened the next time the same learner faced the same skill elsewhere.
      subsequentSafeRateAfterUnsafe: i ? rate(i.nextSafeAfterUnsafe, i.afterUnsafe) : null,
      subsequentSamples: i?.afterUnsafe ?? 0,
      calibration: { flag, label: CALIBRATION_LABELS[flag] },
    };
  });
}

async function skillImpact(db: Queryable, scope: Scope): Promise<Map<string, { afterUnsafe: number; nextSafeAfterUnsafe: number }>> {
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ version_id: string; after_unsafe: number; next_safe: number }>(
    db,
    `WITH ${cte}
     SELECT e1.scenario_version_id AS version_id, count(*)::int AS after_unsafe, count(*) FILTER (WHERE nxt.delta > 0)::int AS next_safe
       FROM skill_evidence e1
       JOIN scoped_sessions s ON s.id = e1.session_id
       JOIN LATERAL (
         SELECT e2.delta FROM skill_evidence e2
          WHERE e2.user_id = e1.user_id AND e2.skill_id = e1.skill_id AND e2.occurred_at > e1.occurred_at AND e2.session_id <> e1.session_id
          ORDER BY e2.occurred_at LIMIT 1) nxt ON true
      WHERE e1.delta < 0
      GROUP BY e1.scenario_version_id`,
    params,
  );
  return new Map(rows.map((r) => [r.version_id, { afterUnsafe: r.after_unsafe, nextSafeAfterUnsafe: r.next_safe }]));
}

/** Per-node decision distribution for one scenario version (option labels from the immutable definition). */
export async function decisionDistribution(db: Queryable, catalog: Catalog, versionId: string, scope: Scope) {
  const version = await catalog.getVersion(versionId, db);
  const { cte, params } = scopedSessionsSql(scope);
  const rows = await many<{ node_id: string; option_id: string; n: number; median_ms: number | null; inspected: number }>(
    db,
    `WITH ${cte}
     SELECT f.node_id, f.option_id, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY f.decision_ms) AS median_ms,
            count(*) FILTER (WHERE f.inspected_before)::int AS inspected
       FROM decision_facts f JOIN scoped_sessions s ON s.id = f.session_id
      WHERE f.scenario_version_id = $${params.length + 1}
      GROUP BY f.node_id, f.option_id`,
    [...params, versionId],
  );
  return version.definition.nodes.filter(isDecisionNode).map((node) => {
    const nodeRows = rows.filter((r) => r.node_id === node.id);
    const total = nodeRows.reduce((sum, r) => sum + r.n, 0);
    return {
      nodeId: node.id,
      prompt: node.prompt,
      artifactType: node.artifact.type,
      cues: node.cues.map((c) => ({ id: c, name: catalog.cueName(c) })),
      responses: total,
      options: node.options.map((o) => {
        const r = nodeRows.find((x) => x.option_id === o.id);
        return {
          optionId: o.id,
          label: o.label,
          classification: o.classification,
          count: r?.n ?? 0,
          share: rate(r?.n ?? 0, total),
          medianDecisionSeconds: r?.median_ms == null ? null : Math.round(Number(r.median_ms) / 1000),
          inspectedBeforeShare: rate(r?.inspected ?? 0, r?.n ?? 0),
        };
      }),
    };
  });
}
