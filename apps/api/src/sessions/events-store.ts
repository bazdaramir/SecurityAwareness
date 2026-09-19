import type { NewSessionEvent, SessionEvent, SessionState } from "@awareness/domain";
import { many, type Queryable } from "../db/db.js";

export interface StoredEvent extends SessionEvent {
  id: number;
}

interface EventRow {
  id: number;
  seq: number;
  event_type: SessionEvent["type"];
  node_id: string | null;
  option_id: string | null;
  target_id: string | null;
  occurred_at: Date;
  metadata: Record<string, unknown>;
}

export async function loadEvents(db: Queryable, sessionId: string): Promise<StoredEvent[]> {
  const rows = await many<EventRow>(
    db,
    "SELECT id, seq, event_type, node_id, option_id, target_id, occurred_at, metadata FROM session_events WHERE session_id = $1 ORDER BY seq",
    [sessionId],
  );
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq,
    type: r.event_type,
    nodeId: r.node_id,
    optionId: r.option_id,
    targetId: r.target_id,
    occurredAt: r.occurred_at.toISOString(),
    metadata: r.metadata,
  }));
}

/** Appends events. The (session_id, seq) unique constraint rejects concurrent writers. */
export async function appendEvents(
  db: Queryable,
  session: { id: string; userId: string; scenarioVersionId: string },
  events: readonly NewSessionEvent[],
): Promise<void> {
  for (const e of events) {
    await db.query(
      `INSERT INTO session_events (session_id, seq, user_id, scenario_version_id, event_type, node_id, option_id, target_id, occurred_at, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [session.id, e.seq, session.userId, session.scenarioVersionId, e.type, e.nodeId, e.optionId, e.targetId, e.occurredAt, JSON.stringify(e.metadata)],
    );
  }
}

/** Updates the rebuildable projection columns on scenario_sessions. */
export async function updateSessionProjection(db: Queryable, sessionId: string, state: SessionState): Promise<void> {
  await db.query(
    `UPDATE scenario_sessions SET status = $2, current_node_id = $3, last_seq = $4, completed_at = $5 WHERE id = $1`,
    [sessionId, state.status === "not_started" ? "in_progress" : state.status, state.currentNodeId, state.lastSeq, state.finishedAt],
  );
}
