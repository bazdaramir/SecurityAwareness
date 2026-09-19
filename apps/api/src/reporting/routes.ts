import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "../auth/auth.js";
import { many, maybeOne } from "../db/db.js";
import { forbidden, parseInput } from "../http/errors.js";
import type { Services } from "../services.js";
import {
  behaviorMetrics,
  cueThemes,
  departmentBreakdown,
  domainPerformance,
  engagementMetrics,
  longitudinalChange,
  monthlyTrend,
  processMetrics,
  skillDistribution,
  type BehaviorMetrics,
} from "./metrics.js";
import { decisionPathSummary, humanRiskMap, INTERVENTION_CAVEATS, interventionEffectiveness, pressureContexts, scenarioIntelligenceReport } from "./behavior.js";
import { minGroupSize, rate, suppress } from "./privacy.js";
import { decisionDistribution, scenarioEffectiveness } from "./scenarios.js";
import { buildScope, previousPeriod, ReportQuerySchema, type Scope } from "./scope.js";

const SANS_STAGES: Record<number, string> = {
  1: "No Security Awareness",
  2: "Compliance Focused",
  3: "Promoting Awareness & Behavior Change",
  4: "Long-term Sustainment & Culture Change",
  5: "Metrics Framework",
};

export function registerReportingRoutes(app: FastifyInstance, services: Services): void {
  const { pool, catalog, clock } = services;
  const domainName = (id: string) => catalog.taxonomy.domains.get(id)?.name ?? id;
  const skillName = (id: string) => catalog.skillName(id);
  const cueName = (id: string) => catalog.cueName(id);

  const scopeMeta = async (scope: Scope) => ({
    period: { from: scope.from.toISOString(), to: scope.to.toISOString() },
    privacy: { minGroupSize: await minGroupSize(pool) },
    notes: [
      "Behavior metrics describe decisions made in simulated scenarios on this platform, not observed workplace behavior.",
      "No single metric proves that the organization is secure.",
    ],
  });

  // --- Program (program admin) ----------------------------------------------------------------
  app.get("/api/reports/program", async (request) => {
    requirePermission(request, "reports:program");
    const scope = buildScope(parseInput(ReportQuerySchema, request.query), clock());
    const k = await minGroupSize(pool);
    const config = await catalog.activeConfig();
    const [process, engagement, behavior, previousBehavior, trend, themes, domains, departments, skills, change, filters] = await Promise.all([
      processMetrics(pool, scope),
      engagementMetrics(pool, scope),
      behaviorMetrics(pool, scope),
      behaviorMetrics(pool, previousPeriod(scope)),
      monthlyTrend(pool, scope, k),
      cueThemes(pool, scope, k, cueName),
      domainPerformance(pool, scope, k, domainName),
      departmentBreakdown(pool, scope, k),
      skillDistribution(pool, scope, k, skillName),
      longitudinalChange(pool, scope, k, config.skillModel.staleAfterDays),
      filterOptions(),
    ]);
    return {
      ...(await scopeMeta(scope)),
      filters,
      process,
      engagement,
      behavior: suppress(behavior.learners, k, { ...behavior, previousPeriod: previousBehavior.learners >= k ? comparable(previousBehavior) : null }),
      skills: { distribution: skills.skills, freshness: skills.freshness, change },
      trend,
      themes,
      domains,
      departments,
    };
  });

  app.get("/api/reports/scenarios", async (request) => {
    requirePermission(request, "reports:program");
    const scope = buildScope(parseInput(ReportQuerySchema, request.query), clock());
    return { ...(await scopeMeta(scope)), scenarios: await scenarioEffectiveness(pool, scope) };
  });

  app.get("/api/reports/scenarios/:versionId", async (request) => {
    requirePermission(request, "reports:program");
    const { versionId } = parseInput(z.object({ versionId: z.string().uuid() }), request.params);
    const scope = buildScope(parseInput(ReportQuerySchema, request.query), clock());
    const summary = (await scenarioEffectiveness(pool, scope)).find((s) => s.scenarioVersionId === versionId) ?? null;
    const version = await catalog.getVersion(versionId);
    return {
      ...(await scopeMeta(scope)),
      scenario: { key: version.key, version: version.version, title: version.definition.title, status: version.status, difficulty: version.metadata.difficulty, challengeLevel: version.metadata.challengeLevel },
      summary,
      nodes: await decisionDistribution(pool, catalog, versionId, scope),
    };
  });

  // --- Stage 3: behavior intelligence -----------------------------------------------------------
  const behaviorScope = (request: Parameters<typeof requirePermission>[0], canFilter: boolean) =>
    buildScope(parseInput(canFilter ? ReportQuerySchema : ReportQuerySchema.pick({ from: true, to: true }), request.query), clock());

  app.get("/api/reports/behavior", async (request) => {
    const auth = requireAnyPermission(request, ["reports:program", "reports:leadership"]);
    const scope = behaviorScope(request, auth.permissions.includes("reports:program"));
    const k = await minGroupSize(pool);
    const [summary, contexts, interventions] = await Promise.all([
      decisionPathSummary(pool, scope),
      pressureContexts(pool, scope, k, cueName),
      interventionEffectiveness(pool, catalog, scope, k),
    ]);
    return {
      ...(await scopeMeta(scope)),
      ...suppress(summary.learners, k, { learners: summary.learners, path: summary.path, recovery: summary.recovery }),
      contexts,
      interventions,
      interventionCaveats: INTERVENTION_CAVEATS,
    };
  });

  app.get("/api/reports/scenario-intelligence", async (request) => {
    requirePermission(request, "reports:program");
    const scope = buildScope(parseInput(ReportQuerySchema, request.query), clock());
    return { ...(await scopeMeta(scope)), ...(await scenarioIntelligenceReport(pool, catalog, scope)) };
  });

  app.get("/api/reports/risk-map", async (request) => {
    const auth = requireAnyPermission(request, ["reports:program", "reports:leadership"]);
    const scope = behaviorScope(request, auth.permissions.includes("reports:program"));
    const k = await minGroupSize(pool);
    return {
      ...(await scopeMeta(scope)),
      notes: [
        "Groups, not people: nothing on this map identifies, scores or ranks an individual.",
        "Behavior metrics describe decisions made in simulated scenarios on this platform, not observed workplace behavior.",
        "A hotspot is a pressure under which a group's decisions were clearly less safe than the same group's other decisions.",
      ],
      ...(await humanRiskMap(pool, catalog, scope, k)),
    };
  });

  // --- Manager (own departments, aggregate only) ------------------------------------------------
  app.get("/api/reports/team", async (request) => {
    const auth = requirePermission(request, "reports:team");
    const departments = await many<{ id: string; name: string }>(
      pool,
      "SELECT d.id, d.name FROM manager_departments md JOIN departments d ON d.id = md.department_id WHERE md.user_id = $1 ORDER BY d.name",
      [auth.user.id],
    );
    if (departments.length === 0) throw forbidden("No departments are assigned to you as a manager.");
    const query = parseInput(ReportQuerySchema.pick({ from: true, to: true, departmentId: true, domain: true }), request.query);
    if (query.departmentId && !departments.some((d) => d.id === query.departmentId)) throw forbidden();
    const scope = buildScope(query, clock(), departments.map((d) => d.id));
    const k = await minGroupSize(pool);
    const [process, behavior, trend, themes, skills] = await Promise.all([
      processMetrics(pool, scope),
      behaviorMetrics(pool, scope),
      monthlyTrend(pool, scope, k),
      cueThemes(pool, scope, k, cueName),
      skillDistribution(pool, scope, k, skillName),
    ]);
    return {
      ...(await scopeMeta(scope)),
      departments,
      participation: suppress(process.activeLearners, k, { activeLearners: process.activeLearners, participationRate: process.participationRate, completionRate: process.completionRate }),
      behavior: suppress(behavior.learners, k, comparable(behavior)),
      trend,
      themes,
      skills: skills.skills,
      skillStateFreshness: skills.freshness,
    };
  });

  // --- Security leadership ------------------------------------------------------------------------
  app.get("/api/reports/leadership", async (request) => {
    requirePermission(request, "reports:leadership");
    const scope = buildScope(parseInput(ReportQuerySchema.pick({ from: true, to: true }), request.query), clock());
    const k = await minGroupSize(pool);
    const config = await catalog.activeConfig();
    const [behavior, previous, process, trend, themes, skills, change, indicators, maturity, remediation, paths] = await Promise.all([
      behaviorMetrics(pool, scope),
      behaviorMetrics(pool, previousPeriod(scope)),
      processMetrics(pool, scope),
      monthlyTrend(pool, scope, k),
      cueThemes(pool, scope, k, cueName),
      skillDistribution(pool, scope, k, skillName),
      longitudinalChange(pool, scope, k, config.skillModel.staleAfterDays),
      many<{ period_month: Date; indicator: string; value: number; source: string; notes: string }>(
        pool,
        "SELECT period_month, indicator, value, source, notes FROM outcome_indicators WHERE period_month >= date_trunc('month', $1::timestamptz) - interval '12 months' ORDER BY period_month, indicator",
        [scope.to.toISOString()],
      ),
      latestMaturity(),
      remediationEffectiveness(scope),
      decisionPathSummary(pool, scope),
    ]);
    const skillGaps = skills.skills
      .filter((s): s is typeof s & { suppressed: false; gapShare: number | null } => !s.suppressed)
      .sort((a, b) => (b.gapShare ?? 0) - (a.gapShare ?? 0))
      .slice(0, 5);
    return {
      ...(await scopeMeta(scope)),
      indicators: suppress(behavior.learners, k, { current: comparable(behavior), previous: previous.learners >= k ? comparable(previous) : null }),
      participation: { participationRate: process.participationRate, completionRate: process.completionRate, participants: process.participants, activeLearners: process.activeLearners },
      themes: themes.slice(0, 6),
      skillGaps,
      skillStateFreshness: skills.freshness,
      change,
      remediation: suppress(remediation.learners, k, remediation),
      recovery: suppress(paths.learners, k, paths.recovery),
      trend,
      outcomeIndicators: indicators.map((i) => ({ month: i.period_month.toISOString().slice(0, 7), indicator: i.indicator, value: i.value, source: i.source, notes: i.notes })),
      maturity,
    };
  });

  // --- Executive ------------------------------------------------------------------------------------
  app.get("/api/reports/executive", async (request) => {
    requireAnyPermission(request, ["reports:executive"]);
    const scope = buildScope(parseInput(ReportQuerySchema.pick({ from: true, to: true }), request.query), clock());
    const k = await minGroupSize(pool);
    const config = await catalog.activeConfig();
    const [behavior, previous, process, themes, change, maturity] = await Promise.all([
      behaviorMetrics(pool, scope),
      behaviorMetrics(pool, previousPeriod(scope)),
      processMetrics(pool, scope),
      cueThemes(pool, scope, k, cueName),
      longitudinalChange(pool, scope, k, config.skillModel.staleAfterDays),
      latestMaturity(),
    ]);
    const enough = behavior.learners >= k;
    const prev = previous.learners >= k ? previous : null;
    const kpis = enough
      ? [
          kpi("Safe decisions", behavior.safeDecisionRate, prev?.safeDecisionRate ?? null, "higher_is_better"),
          kpi("Reporting when possible", behavior.reportRate.rate, prev?.reportRate.rate ?? null, "higher_is_better"),
          kpi("Clicked a risky link or attachment", behavior.clickRate.rate, prev?.clickRate.rate ?? null, "lower_is_better"),
          kpi("Participation", process.participationRate, null, "higher_is_better"),
        ]
      : [];
    const topThemes = themes.filter((t) => !t.suppressed).slice(0, 3);
    return {
      ...(await scopeMeta(scope)),
      suppressed: !enough,
      kpis,
      themes: topThemes.map((t) => ({ name: t.name, unsafeRate: (t as { unsafeRate: number | null }).unsafeRate })),
      impact: change,
      actions: enough ? suggestedActions(behavior, topThemes.map((t) => t.name), process.participationRate) : [],
      maturity,
    };
  });

  async function filterOptions() {
    const [departments, roles, campaigns] = await Promise.all([
      many<{ id: string; name: string }>(pool, "SELECT id, name FROM departments ORDER BY name"),
      many<{ job_role: string }>(pool, "SELECT DISTINCT job_role FROM users ORDER BY job_role"),
      many<{ id: string; name: string }>(pool, "SELECT id, name FROM campaigns ORDER BY created_at DESC"),
    ]);
    const scenarios = await catalog.publishedVersions();
    return {
      departments,
      jobRoles: roles.map((r) => r.job_role),
      campaigns,
      domains: catalog.taxonomy.taxonomy.domains.map((d) => ({ id: d.id, name: d.name })),
      scenarios: scenarios.map((s) => ({ key: s.key, title: s.definition.title })),
    };
  }

  async function latestMaturity() {
    const row = await maybeOne<{ sans_stage: number; notes: string; assessed_at: Date; assessed_by: string }>(
      pool,
      "SELECT m.sans_stage, m.notes, m.assessed_at, u.display_name AS assessed_by FROM maturity_assessments m JOIN users u ON u.id = m.assessed_by ORDER BY assessed_at DESC LIMIT 1",
    );
    return row ? { stage: row.sans_stage, stageName: SANS_STAGES[row.sans_stage], notes: row.notes, assessedAt: row.assessed_at, assessedBy: row.assessed_by } : null;
  }

  /** How learners did on the reassessment that followed a remediation recommendation (R1). */
  async function remediationEffectiveness(scope: Scope) {
    const row = await maybeOne<{ learners: number; sessions: number; secure: number }>(
      pool,
      `SELECT count(DISTINCT ss.user_id)::int AS learners, count(*)::int AS sessions,
              count(*) FILTER (WHERE r.outcome = 'secure_handling')::int AS secure
         FROM scenario_sessions ss
         JOIN recommendations rec ON rec.id = ss.recommendation_id AND rec.primary_rule = 'R1_REMEDIATION_REASSESSMENT'
         JOIN session_results r ON r.session_id = ss.id
        WHERE ss.started_at >= $1 AND ss.started_at < $2`,
      [scope.from.toISOString(), scope.to.toISOString()],
    );
    return { learners: row?.learners ?? 0, reassessments: row?.sessions ?? 0, secureHandlingRate: rate(row?.secure ?? 0, row?.sessions ?? 0) };
  }

  app.get("/api/meta/taxonomy", async (request) => {
    requireAnyPermission(request, ["practice:self", "authoring:view", "reports:program", "reports:team", "reports:leadership", "reports:executive"]);
    return catalog.taxonomy.taxonomy;
  });
}

function comparable(b: BehaviorMetrics) {
  return {
    decisions: b.decisions,
    safeDecisionRate: b.safeDecisionRate,
    unsafeDecisionRate: b.unsafeDecisionRate,
    clickRate: b.clickRate.rate,
    disclosureRate: b.disclosureRate.rate,
    reportRate: b.reportRate.rate,
    verificationRate: b.verificationRate.rate,
    inspectedBeforeDecidingRate: b.inspectedBeforeDecidingRate,
  };
}

function kpi(label: string, current: number | null, previous: number | null, direction: "higher_is_better" | "lower_is_better") {
  const delta = current !== null && previous !== null ? Math.round((current - previous) * 1000) / 1000 : null;
  const improving = delta === null || Math.abs(delta) < 0.02 ? null : direction === "higher_is_better" ? delta > 0 : delta < 0;
  return { label, current, previous, delta, direction, assessment: improving === null ? "stable_or_unknown" : improving ? "improving" : "worsening" };
}

/** Deterministic, rule-based suggestions (PRODUCT DECISION thresholds). Suggestions, not conclusions. */
function suggestedActions(b: BehaviorMetrics, themes: string[], participation: number | null): string[] {
  const actions: string[] = [];
  if (b.reportRate.rate !== null && b.reportRate.rate < 0.6) actions.push("Promote the Report button and reinforce that reporting mistakes is welcomed, not punished.");
  if (b.clickRate.rate !== null && b.clickRate.rate > 0.2) actions.push("Prioritize link- and attachment-verification practice for groups with the highest click rates.");
  if (b.disclosureRate.rate !== null && b.disclosureRate.rate > 0.1) actions.push("Reinforce that credentials and MFA codes are never shared, including with \"IT\".");
  if (themes.length > 0) actions.push(`Focus upcoming campaigns on scenarios involving ${themes.slice(0, 2).join(" and ").toLowerCase()}.`);
  if (participation !== null && participation < 0.6) actions.push("Raise participation: ask managers to encourage regular short practice sessions.");
  if (actions.length === 0) actions.push("Maintain current cadence; introduce higher-challenge scenarios to avoid complacency.");
  return actions;
}
