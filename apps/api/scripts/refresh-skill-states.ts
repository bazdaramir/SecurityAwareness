import { audit } from "../src/audit/audit.js";
import { loadConfig } from "../src/config.js";
import { createPool, many, withTransaction } from "../src/db/db.js";
import { createServices } from "../src/services.js";

/**
 * Recomputes every learner's cached skill state as of now. Levels use recency-weighted evidence and a
 * staleness flag, so the cache drifts as time passes even when no new evidence arrives. Run on a schedule
 * (for example nightly) to keep aggregate reporting current; snapshots and raw events are untouched.
 */
const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const services = createServices(config, pool);
  const scoring = await services.catalog.activeConfig();
  const now = services.clock();
  const users = await many<{ user_id: string }>(pool, "SELECT DISTINCT user_id FROM skill_evidence");
  await withTransaction(pool, async (db) => {
    for (const { user_id } of users) await services.projector.refreshUserSkillStates(db, user_id, scoring, now);
    await audit(db, { actorUserId: null, action: "skills.refreshed", details: { users: users.length, scoringConfigVersion: scoring.version, asOf: now.toISOString() } });
  });
  console.log(`Refreshed skill state for ${users.length} learner(s) as of ${now.toISOString()}.`);
} finally {
  await pool.end();
}
