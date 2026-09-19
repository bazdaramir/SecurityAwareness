import { replay } from "@awareness/domain";
import { audit } from "../audit/audit.js";
import { many, withTransaction } from "../db/db.js";
import type { Services } from "../services.js";
import { loadEvents, updateSessionProjection } from "../sessions/events-store.js";

/** Recomputes all derived data from evidence. Deterministic: running it twice yields identical tables. */
export async function rebuildDerived(services: Services, log: (m: string) => void = () => undefined): Promise<{ sessions: number; users: number }> {
  const { pool, catalog, projector, clock } = services;
  const config = await catalog.activeConfig();

  return withTransaction(pool, async (db) => {
    await db.query("TRUNCATE session_paths, skill_state_snapshots, user_skill_states, skill_evidence, decision_facts, session_results");
    const sessions = await many<{ id: string; scenario_version_id: string }>(
      db,
      `SELECT ss.id, ss.scenario_version_id FROM scenario_sessions ss
        ORDER BY (SELECT max(occurred_at) FROM session_events e WHERE e.session_id = ss.id), ss.id`,
    );
    let finished = 0;
    for (const session of sessions) {
      const version = await catalog.getVersion(session.scenario_version_id, db);
      const state = replay(catalog.engineContext(version.definition), await loadEvents(db, session.id));
      await updateSessionProjection(db, session.id, state);
      if (state.status === "completed" || state.status === "abandoned") {
        await projector.projectFinishedSession(db, session.id, config);
        finished += 1;
      }
    }
    // Recommendations are not rebuilt: they are historical records of what was offered and why.
    await db.query("UPDATE recommendations SET status = 'superseded' WHERE status = 'offered'");
    const users = await many<{ user_id: string }>(db, "SELECT DISTINCT user_id FROM skill_evidence");
    const now = clock();
    for (const { user_id } of users) await projector.refreshUserSkillStates(db, user_id, config, now);
    await audit(db, { actorUserId: null, action: "derived.rebuilt", details: { sessions: finished, users: users.length, scoringConfigVersion: config.version } });
    log(`projected ${finished} finished sessions with scoring config v${config.version}`);
    return { sessions: finished, users: users.length };
  });
}
