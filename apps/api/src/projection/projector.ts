import { analyzeSessionPath, computeSkillStates, decisionFacts, replay, sessionResult, skillEvidence, type EvidenceItem, type ScoringConfig } from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, one, type Queryable } from "../db/db.js";
import { loadEvents } from "../sessions/events-store.js";

/**
 * Projection Service: derives decision facts, skill evidence, session results and skill state
 * from raw session events (docs/ARCHITECTURE.md §A.3). Everything written here is rebuildable.
 */
export class Projector {
  constructor(private readonly catalog: Catalog) {}

  /** Projects a finished (completed or abandoned) session. Idempotent per session. */
  async projectFinishedSession(db: Queryable, sessionId: string, config: ScoringConfig): Promise<void> {
    const session = await one<{ user_id: string; scenario_version_id: string; department_id: string | null; job_role: string | null }>(
      db,
      "SELECT user_id, scenario_version_id, department_id, job_role FROM scenario_sessions WHERE id = $1",
      [sessionId],
    );
    const version = await this.catalog.getVersion(session.scenario_version_id, db);
    const events = await loadEvents(db, sessionId);
    const state = replay(this.catalog.engineContext(version.definition), events);
    if (state.status !== "completed" && state.status !== "abandoned") return;

    await db.query("DELETE FROM session_paths WHERE session_id = $1", [sessionId]);
    await db.query("DELETE FROM skill_state_snapshots WHERE session_id = $1", [sessionId]);
    await db.query("DELETE FROM skill_evidence WHERE session_id = $1", [sessionId]);
    await db.query("DELETE FROM decision_facts WHERE session_id = $1", [sessionId]);
    await db.query("DELETE FROM session_results WHERE session_id = $1", [sessionId]);

    const eventIdBySeq = new Map(events.map((e) => [e.seq, e.id]));
    const facts = decisionFacts(version.definition, state);
    for (const fact of facts) {
      await db.query(
        `INSERT INTO decision_facts (session_event_id, session_id, user_id, scenario_id, scenario_version_id, domain_id, node_id, option_id,
           is_choice, classification, behaviors, cues, score_delta, decision_ms, inspected_before, department_id, job_role, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          eventIdBySeq.get(fact.seq),
          sessionId,
          session.user_id,
          version.scenarioId,
          version.id,
          version.definition.domain,
          fact.nodeId,
          fact.optionId,
          fact.isChoice,
          fact.classification,
          fact.behaviors,
          fact.cues,
          fact.scoreDelta,
          fact.decisionMs,
          fact.inspectedBefore.length > 0,
          session.department_id,
          session.job_role,
          fact.occurredAt,
        ],
      );
    }
    for (const evidence of skillEvidence(facts)) {
      await db.query(
        `INSERT INTO skill_evidence (user_id, skill_id, session_id, session_event_id, scenario_version_id, delta, cues, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [session.user_id, evidence.skillId, sessionId, eventIdBySeq.get(evidence.seq), version.id, evidence.delta, evidence.cues, evidence.occurredAt],
      );
    }

    if (state.status === "completed") {
      const result = sessionResult(version.definition, state, facts);
      await db.query(
        `INSERT INTO session_results (session_id, safe_count, partially_safe_count, unsafe_count, neutral_count, score_total, outcome, end_outcome, reported, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          sessionId,
          result.safeCount,
          result.partiallySafeCount,
          result.unsafeCount,
          result.neutralCount,
          result.scoreTotal,
          result.outcome,
          result.endOutcome,
          facts.some((f) => f.behaviors.includes("reported")),
          state.finishedAt,
        ],
      );
      const path = analyzeSessionPath(version.definition, state, this.catalog.roles);
      if (path) {
        const r = path.recovery;
        await db.query(
          `INSERT INTO session_paths (session_id, user_id, scenario_version_id, department_id, job_role, signals_available, signal_inspected, verification,
             first_decision, consequence, reported, knowing_doing_gap, mistake_node_id, recovery_opportunity, recovery_detected, recovery_stopped,
             recovery_reported, recovery_concealed, recovery_contained, recovery_outcome, completed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
          [
            sessionId,
            session.user_id,
            version.id,
            session.department_id,
            session.job_role,
            path.signalsAvailable,
            path.signalInspected,
            path.verification,
            path.firstDecision,
            path.consequence,
            path.reported,
            path.knowingDoingGap,
            path.mistakeNodeId,
            r.opportunity,
            r.detected,
            r.stopped,
            r.reported,
            r.concealed,
            r.contained,
            r.outcome,
            state.finishedAt,
          ],
        );
      }
    }

    const asOf = new Date(state.finishedAt!);
    const touched = [...new Set(skillEvidence(facts).map((e) => e.skillId))];
    await this.refreshUserSkillStates(db, session.user_id, config, asOf, { snapshotSessionId: sessionId, snapshotSkills: touched });
    await db.query("UPDATE recommendations SET status = 'superseded' WHERE user_id = $1 AND status = 'offered'", [session.user_id]);
  }

  async loadEvidence(db: Queryable, userId: string): Promise<EvidenceItem[]> {
    const rows = await many<{ skill_id: string; delta: number; cues: string[]; occurred_at: Date; id: number }>(
      db,
      "SELECT id, skill_id, delta, cues, occurred_at FROM skill_evidence WHERE user_id = $1 ORDER BY occurred_at, id",
      [userId],
    );
    return rows.map((r) => ({ skillId: r.skill_id, delta: r.delta, cues: r.cues, occurredAt: r.occurred_at.toISOString(), order: r.id }));
  }

  /** Recomputes cached skill state for a user as of `asOf`; optionally writes history snapshots. */
  async refreshUserSkillStates(
    db: Queryable,
    userId: string,
    config: ScoringConfig,
    asOf: Date,
    snapshot?: { snapshotSessionId: string; snapshotSkills: string[] },
  ): Promise<void> {
    const evidence = await this.loadEvidence(db, userId);
    const skillIds = [...new Set(evidence.map((e) => e.skillId))];
    const states = computeSkillStates(skillIds, evidence, asOf, config.skillModel);
    for (const s of states) {
      await db.query(
        `INSERT INTO user_skill_states (user_id, skill_id, level, estimate, confidence, evidence_count, weighted_evidence, recent_success_rate,
           recent_failure_rate, last_assessed_at, trend, stale, explanation, scoring_config_version, computed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (user_id, skill_id) DO UPDATE SET level = EXCLUDED.level, estimate = EXCLUDED.estimate, confidence = EXCLUDED.confidence,
           evidence_count = EXCLUDED.evidence_count, weighted_evidence = EXCLUDED.weighted_evidence, recent_success_rate = EXCLUDED.recent_success_rate,
           recent_failure_rate = EXCLUDED.recent_failure_rate, last_assessed_at = EXCLUDED.last_assessed_at, trend = EXCLUDED.trend, stale = EXCLUDED.stale,
           explanation = EXCLUDED.explanation, scoring_config_version = EXCLUDED.scoring_config_version, computed_at = EXCLUDED.computed_at`,
        [
          userId,
          s.skillId,
          s.level,
          s.estimate,
          s.confidence,
          s.evidenceCount,
          s.weightedEvidence,
          s.recentSuccessRate,
          s.recentFailureRate,
          s.lastAssessedAt,
          s.trend,
          s.stale,
          JSON.stringify(s.explanation),
          config.version,
          asOf.toISOString(),
        ],
      );
      if (snapshot && snapshot.snapshotSkills.includes(s.skillId)) {
        await db.query(
          `INSERT INTO skill_state_snapshots (user_id, skill_id, session_id, level, estimate, evidence_count, scoring_config_version, captured_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [userId, s.skillId, snapshot.snapshotSessionId, s.level, s.estimate, s.evidenceCount, config.version, asOf.toISOString()],
        );
      }
    }
  }
}
