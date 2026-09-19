import { z } from "zod";
import { badRequest } from "../http/errors.js";

export const ReportQuerySchema = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  departmentId: z.string().uuid().optional(),
  jobRole: z.string().max(100).optional(),
  domain: z.string().regex(/^[a-z_]+$/).optional(),
  scenarioKey: z.string().regex(/^[A-Z]{2,6}-\d{3}$/).optional(),
  campaignId: z.string().uuid().optional(),
});
export type ReportQuery = z.infer<typeof ReportQuerySchema>;

export interface Scope {
  from: Date;
  to: Date;
  departmentIds: string[] | null;
  jobRole: string | null;
  domain: string | null;
  scenarioKey: string | null;
  campaignId: string | null;
}

const DAY_MS = 86_400_000;

export function buildScope(query: ReportQuery, now: Date, restrictToDepartments: string[] | null = null): Scope {
  const to = query.to ? new Date(`${query.to}T23:59:59.999Z`) : now;
  const from = query.from ? new Date(`${query.from}T00:00:00.000Z`) : new Date(to.getTime() - 90 * DAY_MS);
  if (from >= to) throw badRequest("'from' must be before 'to'.");
  if (to.getTime() - from.getTime() > 3 * 366 * DAY_MS) throw badRequest("The reporting period can be at most three years.");
  let departmentIds: string[] | null = query.departmentId ? [query.departmentId] : null;
  if (restrictToDepartments) {
    departmentIds = departmentIds ? departmentIds.filter((d) => restrictToDepartments.includes(d)) : restrictToDepartments;
  }
  return {
    from,
    to,
    departmentIds,
    jobRole: query.jobRole ?? null,
    domain: query.domain ?? null,
    scenarioKey: query.scenarioKey ?? null,
    campaignId: query.campaignId ?? null,
  };
}

export function previousPeriod(scope: Scope): Scope {
  const length = scope.to.getTime() - scope.from.getTime();
  return { ...scope, from: new Date(scope.from.getTime() - length), to: new Date(scope.from.getTime()) };
}

/**
 * SQL for the sessions in scope. Returns a CTE body selecting session columns, and its parameters.
 * All filters are parameterized.
 */
export function scopedSessionsSql(scope: Scope, alias = "scoped_sessions"): { cte: string; params: unknown[] } {
  const params: unknown[] = [scope.from.toISOString(), scope.to.toISOString()];
  const where = ["ss.started_at >= $1", "ss.started_at < $2", "ss.origin <> 'preview'"];
  const add = (sql: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(sql(params.length));
  };
  if (scope.departmentIds) add((n) => `ss.department_id = ANY($${n}::uuid[])`, scope.departmentIds);
  if (scope.jobRole) add((n) => `ss.job_role = $${n}`, scope.jobRole);
  if (scope.domain) add((n) => `v.domain_id = $${n}`, scope.domain);
  if (scope.scenarioKey) add((n) => `s.key = $${n}`, scope.scenarioKey);
  if (scope.campaignId) add((n) => `ss.campaign_id = $${n}`, scope.campaignId);
  return {
    cte: `${alias} AS (
      SELECT ss.id, ss.user_id, ss.status, ss.started_at, ss.completed_at, ss.department_id, ss.job_role, ss.origin,
             v.id AS version_id, v.domain_id, v.measurable_behaviors, v.challenge_level, s.id AS scenario_id, s.key
        FROM scenario_sessions ss
        JOIN scenario_versions v ON v.id = ss.scenario_version_id
        JOIN scenarios s ON s.id = v.scenario_id
       WHERE ${where.join(" AND ")})`,
    params,
  };
}
