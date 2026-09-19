import {
  assessSkillEvidence,
  computeSkillStates,
  selectNextScenario,
  type EvidenceAssessment,
  type RecoveryAnalysis,
  type CompletedSessionSummary,
  type Recommendation,
  type SkillState,
} from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, maybeOne, withTransaction, type Pool, type Queryable } from "../db/db.js";
import type { Projector } from "../projection/projector.js";

export interface StoredRecommendation extends Recommendation {
  id: string;
  createdAt: string;
  status: string;
  scoringConfigVersion: number;
}

interface RecommendationRow {
  id: string;
  scenario_version_id: string;
  training_module_id: string | null;
  primary_rule: Recommendation["primaryRule"];
  reason_codes: string[];
  explanation: string;
  reasons: string[];
  rule_trace: Recommendation["ruleTrace"];
  candidate_scores: Recommendation["candidateScores"];
  focus_skills: string[];
  focus_cues: string[];
  target_challenge: number;
  scoring_config_version: number;
  status: string;
  created_at: Date;
  key: string;
  title: string;
  version_status: string;
}

/**
 * Recommendation Service: gathers evidence, history and candidates, asks the rule-based Adaptive
 * Selector for the next scenario, and persists the recommendation with its explanation and trace.
 */
export class RecommendationService {
  constructor(
    private readonly pool: Pool,
    private readonly catalog: Catalog,
    private readonly projector: Projector,
  ) {}

  async current(userId: string, audienceSegments: string[], now: Date): Promise<StoredRecommendation | null> {
    const existing = await this.findOffered(this.pool, userId);
    if (existing) return existing;
    return this.generate(userId, audienceSegments, now);
  }

  async generate(userId: string, audienceSegments: string[], now: Date): Promise<StoredRecommendation | null> {
    const config = await this.catalog.activeConfig();
    const [skillStates, history, candidates, interventions, skillEvidence] = await Promise.all([
      this.skillStates(userId, now),
      this.history(this.pool, userId),
      this.catalog.candidates(),
      this.interventions(userId, now),
      this.skillEvidence(userId, now),
    ]);
    const recommendation = selectNextScenario({
      asOf: now,
      config: config.adaptive,
      taxonomy: this.catalog.taxonomy,
      audienceSegments,
      skillStates,
      history,
      candidates,
      trainingModules: [...this.catalog.trainingModules.values()].map((m) => ({ id: m.id, title: m.title, skills: m.skills, cues: m.cues })),
      interventions,
      skillEvidence,
      contextPolicy: config.context,
    });
    if (!recommendation) return null;

    return withTransaction(this.pool, async (db) => {
      await db.query("UPDATE recommendations SET status = 'superseded' WHERE user_id = $1 AND status = 'offered'", [userId]);
      const row = await maybeOne<{ id: string }>(
        db,
        `INSERT INTO recommendations (user_id, scenario_version_id, training_module_id, primary_rule, reason_codes, explanation, reasons, rule_trace,
           candidate_scores, focus_skills, focus_cues, target_challenge, scoring_config_version, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [
          userId,
          recommendation.scenarioVersionId,
          recommendation.trainingModuleId,
          recommendation.primaryRule,
          recommendation.reasonCodes,
          recommendation.explanation,
          JSON.stringify(recommendation.reasons),
          JSON.stringify(recommendation.ruleTrace),
          JSON.stringify(recommendation.candidateScores),
          recommendation.focusSkills,
          recommendation.focusCues,
          recommendation.targetChallenge,
          config.version,
          now.toISOString(),
        ],
      );
      return (await this.byId(db, row!.id, userId))!;
    });
  }

  async byId(db: Queryable, id: string, userId: string): Promise<StoredRecommendation | null> {
    const row = await maybeOne<RecommendationRow>(db, `${SELECT_RECOMMENDATION} WHERE r.id = $1 AND r.user_id = $2`, [id, userId]);
    return row ? toRecommendation(row) : null;
  }

  /** Skill state computed fresh from evidence as of `now`, so staleness and decay are current. */
  async skillStates(userId: string, now: Date): Promise<SkillState[]> {
    const config = await this.catalog.activeConfig();
    const evidence = await this.projector.loadEvidence(this.pool, userId);
    const skillIds = [...this.catalog.taxonomy.skills.keys()];
    return computeSkillStates(skillIds, evidence, now, config.skillModel).filter((s) => s.evidenceCount > 0);
  }

  async skillEvidence(userId: string, now: Date): Promise<Map<string, EvidenceAssessment>> {
    const config = await this.catalog.activeConfig();
    const evidence = await this.projector.loadEvidence(this.pool, userId);
    const skillIds = [...new Set(evidence.map((e) => e.skillId))].sort();
    return new Map(skillIds.map((id) => [id, assessSkillEvidence(id, evidence, now, config.skillModel, config.evidence)]));
  }

  async interventions(userId: string, now: Date): Promise<Array<{ moduleId: string; completedAt: string }>> {
    const rows = await many<{ ref_id: string; occurred_at: Date }>(
      this.pool,
      "SELECT ref_id, occurred_at FROM learner_activity_events WHERE user_id = $1 AND event_type = 'training_completed' AND occurred_at <= $2 ORDER BY occurred_at",
      [userId, now.toISOString()],
    );
    return rows.map((r) => ({ moduleId: r.ref_id, completedAt: r.occurred_at.toISOString() }));
  }

  async history(db: Queryable, userId: string): Promise<CompletedSessionSummary[]> {
    const sessions = await many<{ id: string; scenario_version_id: string; completed_at: Date }>(
      db,
      "SELECT id, scenario_version_id, completed_at FROM scenario_sessions WHERE user_id = $1 AND status = 'completed' ORDER BY completed_at",
      [userId],
    );
    const facts = await many<{ session_id: string; session_event_id: number; classification: CompletedSessionSummary["decisions"][number]["classification"]; cues: string[]; occurred_at: Date }>(
      db,
      "SELECT session_id, session_event_id, classification, cues, occurred_at FROM decision_facts WHERE user_id = $1 AND is_choice ORDER BY occurred_at",
      [userId],
    );
    const effects = await many<{ session_event_id: number; skill_id: string; delta: number }>(
      db,
      "SELECT session_event_id, skill_id, delta FROM skill_evidence WHERE user_id = $1",
      [userId],
    );
    const paths = await many<{
      session_id: string; recovery_opportunity: boolean; recovery_detected: boolean | null; recovery_stopped: boolean | null; recovery_reported: boolean | null;
      recovery_concealed: boolean | null; recovery_contained: boolean | null; recovery_outcome: RecoveryAnalysis["outcome"];
    }>(
      db,
      `SELECT session_id, recovery_opportunity, recovery_detected, recovery_stopped, recovery_reported, recovery_concealed, recovery_contained, recovery_outcome
         FROM session_paths WHERE user_id = $1`,
      [userId],
    );
    const recoveryBySession = new Map(
      paths.map((p): [string, RecoveryAnalysis] => [
        p.session_id,
        { opportunity: p.recovery_opportunity, detected: p.recovery_detected, stopped: p.recovery_stopped, reported: p.recovery_reported, concealed: p.recovery_concealed, contained: p.recovery_contained, outcome: p.recovery_outcome },
      ]),
    );
    const effectsByEvent = new Map<number, Array<{ skill: string; delta: number }>>();
    for (const e of effects) effectsByEvent.set(e.session_event_id, [...(effectsByEvent.get(e.session_event_id) ?? []), { skill: e.skill_id, delta: e.delta }]);

    const summaries: CompletedSessionSummary[] = [];
    for (const s of sessions) {
      const version = await this.catalog.getVersion(s.scenario_version_id, db);
      summaries.push({
        sessionId: s.id,
        scenarioKey: version.key,
        scenarioTitle: version.definition.title,
        completedAt: s.completed_at.toISOString(),
        remediationTrainingModuleIds: version.definition.remediation.trainingModuleIds,
        recovery: recoveryBySession.get(s.id),
        decisions: facts
          .filter((f) => f.session_id === s.id)
          .map((f) => ({ classification: f.classification, cues: f.cues, skillEffects: effectsByEvent.get(f.session_event_id) ?? [], occurredAt: f.occurred_at.toISOString() })),
      });
    }
    return summaries;
  }

  private async findOffered(db: Queryable, userId: string): Promise<StoredRecommendation | null> {
    const row = await maybeOne<RecommendationRow>(db, `${SELECT_RECOMMENDATION} WHERE r.user_id = $1 AND r.status = 'offered'`, [userId]);
    if (!row) return null;
    if (row.version_status !== "published") {
      await db.query("UPDATE recommendations SET status = 'superseded' WHERE id = $1", [row.id]);
      return null;
    }
    return toRecommendation(row);
  }
}

const SELECT_RECOMMENDATION = `
  SELECT r.id, r.scenario_version_id, r.training_module_id, r.primary_rule, r.reason_codes, r.explanation, r.reasons, r.rule_trace,
         r.candidate_scores, r.focus_skills, r.focus_cues, r.target_challenge, r.scoring_config_version, r.status, r.created_at,
         s.key, v.title, v.status AS version_status
    FROM recommendations r
    JOIN scenario_versions v ON v.id = r.scenario_version_id
    JOIN scenarios s ON s.id = v.scenario_id`;

function toRecommendation(row: RecommendationRow): StoredRecommendation {
  return {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    status: row.status,
    scoringConfigVersion: row.scoring_config_version,
    scenarioVersionId: row.scenario_version_id,
    scenarioKey: row.key,
    scenarioTitle: row.title,
    primaryRule: row.primary_rule,
    reasonCodes: row.reason_codes,
    focusSkills: row.focus_skills,
    focusCues: row.focus_cues,
    targetChallenge: row.target_challenge,
    trainingModuleId: row.training_module_id,
    explanation: row.explanation,
    reasons: row.reasons,
    ruleTrace: row.rule_trace,
    candidateScores: row.candidate_scores,
  };
}
