import { audit } from "../src/audit/audit.js";
import { loadConfig } from "../src/config.js";
import { createPool, many, one, withTransaction } from "../src/db/db.js";
import { createServices } from "../src/services.js";

/**
 * Applies the organization's configured event retention period. Deletes raw events and all derived
 * data for sessions older than `event_retention_days`, then recomputes affected skill states.
 * The retention period itself is an organizational decision — no legal period is assumed.
 * Usage: npm run retention:apply -- --confirm
 */
const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const { event_retention_days: days } = await one<{ event_retention_days: number | null }>(pool, "SELECT event_retention_days FROM org_settings WHERE id = 1");
  if (days === null) {
    console.log("No retention period is configured (org_settings.event_retention_days is NULL). Nothing to do.");
  } else {
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    const candidates = await many<{ id: string; user_id: string }>(pool, "SELECT id, user_id FROM scenario_sessions WHERE started_at < $1 AND status <> 'in_progress'", [cutoff]);
    console.log(`${candidates.length} session(s) started before ${cutoff} are past the ${days}-day retention period.`);
    if (!process.argv.includes("--confirm")) {
      console.log("Dry run. Re-run with --confirm to delete.");
    } else if (candidates.length > 0) {
      const services = createServices(config, pool);
      const scoring = await services.catalog.activeConfig();
      const ids = candidates.map((c) => c.id);
      await withTransaction(pool, async (db) => {
        await db.query("SET LOCAL app.allow_purge = 'on'");
        for (const table of ["session_paths", "skill_state_snapshots", "skill_evidence", "decision_facts", "session_results"]) {
          await db.query(`DELETE FROM ${table} WHERE session_id = ANY($1::uuid[])`, [ids]);
        }
        await db.query("DELETE FROM session_events WHERE session_id = ANY($1::uuid[])", [ids]);
        await db.query("DELETE FROM scenario_sessions WHERE id = ANY($1::uuid[])", [ids]);
        await db.query("DELETE FROM user_skill_states WHERE user_id = ANY($1::uuid[])", [[...new Set(candidates.map((c) => c.user_id))]]);
        for (const userId of new Set(candidates.map((c) => c.user_id))) {
          await services.projector.refreshUserSkillStates(db, userId, scoring, new Date());
        }
        await audit(db, { actorUserId: null, action: "retention.applied", details: { sessionsDeleted: ids.length, retentionDays: days, cutoff } });
      });
      console.log(`Deleted ${ids.length} session(s) and their derived data.`);
    }
  }
} finally {
  await pool.end();
}
