import type { Queryable } from "../db/db.js";

export type AuditAction =
  | "auth.login_succeeded"
  | "auth.login_failed"
  | "auth.logout"
  | "user.created"
  | "user.updated"
  | "individual.skills_viewed"
  | "scenario.created"
  | "scenario.draft_saved"
  | "scenario.transitioned"
  | "campaign.created"
  | "campaign.status_changed"
  | "program.maturity_recorded"
  | "program.indicator_recorded"
  | "program.settings_changed"
  | "retention.applied"
  | "derived.rebuilt"
  | "skills.refreshed";

export interface AuditEntry {
  actorUserId: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  ip?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(db: Queryable, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor_user_id, action, target_type, target_id, ip, details) VALUES ($1, $2, $3, $4, $5, $6)`,
    [entry.actorUserId, entry.action, entry.targetType ?? null, entry.targetId ?? null, entry.ip ?? null, JSON.stringify(entry.details ?? {})],
  );
}
