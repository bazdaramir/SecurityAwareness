import {
  assessEvidence,
  assessSkillEvidence,
  CONTEXT_PATTERN_LABELS,
  contextProfile,
  decisionContexts,
  EVIDENCE_STATUS_LABELS,
  RECOVERY_OUTCOME_LABELS,
  type ContextEntry,
  type EvidenceAssessment,
  type RecoveryOutcome,
} from "@awareness/domain";
import type { Catalog } from "../catalog/catalog.js";
import { many, type Queryable } from "../db/db.js";
import type { Projector } from "../projection/projector.js";

/**
 * A learner's own behavioral profile (docs/STAGE3_DESIGN.md §4–§6): how certain each skill claim is,
 * how decisions change under pressure, and what happened after mistakes. Only ever returned to the
 * learner it describes.
 */
export async function learnerBehavior(db: Queryable, catalog: Catalog, projector: Projector, userId: string, now: Date) {
  const config = await catalog.activeConfig(db);
  const evidence = await projector.loadEvidence(db, userId);
  const facts = await many<{ classification: "safe" | "partially_safe" | "unsafe" | "neutral"; cues: string[]; occurred_at: Date; ambiguity: number }>(
    db,
    `SELECT f.classification, f.cues, f.occurred_at, (v.difficulty->>'ambiguity')::int AS ambiguity
       FROM decision_facts f JOIN scenario_versions v ON v.id = f.scenario_version_id
      WHERE f.user_id = $1 AND f.is_choice ORDER BY f.occurred_at, f.session_event_id`,
    [userId],
  );
  const paths = await many<{
    completed_at: Date; key: string; title: string; signals_available: boolean; signal_inspected: boolean; verification: string;
    first_decision: string | null; knowing_doing_gap: boolean; recovery_opportunity: boolean; recovery_detected: boolean | null;
    recovery_stopped: boolean | null; recovery_reported: boolean | null; recovery_concealed: boolean | null; recovery_outcome: RecoveryOutcome;
  }>(
    db,
    `SELECT p.completed_at, s.key, v.title, p.signals_available, p.signal_inspected, p.verification, p.first_decision, p.knowing_doing_gap,
            p.recovery_opportunity, p.recovery_detected, p.recovery_stopped, p.recovery_reported, p.recovery_concealed, p.recovery_outcome
       FROM session_paths p JOIN scenario_versions v ON v.id = p.scenario_version_id JOIN scenarios s ON s.id = v.scenario_id
      WHERE p.user_id = $1 ORDER BY p.completed_at`,
    [userId],
  );

  const skills = catalog.taxonomy.taxonomy.skills.map((skill) => ({
    id: skill.id,
    name: skill.name,
    evidence: evidenceDto(assessSkillEvidence(skill.id, evidence, now, config.skillModel, config.evidence)),
  }));

  const profile = contextProfile(
    facts.map((f) => ({ classification: f.classification, contexts: decisionContexts(f.cues, f.ambiguity), occurredAt: f.occurred_at.toISOString() })),
    now,
    config.context,
    config.evidence,
  );
  const entry = (e: ContextEntry) => ({
    contexts: e.contexts.map((id) => ({ id, name: catalog.cueName(id) })),
    decisions: e.decisions,
    unsafe: e.unsafe,
    unsafeRate: e.unsafeRate,
    comparison: e.comparison,
    gap: e.gap,
    pattern: e.pattern,
    patternLabel: CONTEXT_PATTERN_LABELS[e.pattern],
    evidence: evidenceDto(e.evidence),
  });

  const withOpportunity = paths.filter((p) => p.recovery_opportunity);
  const recoveryEvidence = assessEvidence(
    withOpportunity.map((p) => ({ safe: p.recovery_reported === true, occurredAt: p.completed_at.toISOString() })),
    null,
    now,
    config.evidence,
  );
  const count = (predicate: (p: (typeof paths)[number]) => boolean) => paths.filter(predicate).length;

  return {
    asOf: now.toISOString(),
    skills,
    pressure: {
      lookbackDays: config.context.lookbackDays,
      baseline: profile.baseline,
      weaknesses: profile.weaknesses.map(entry),
      single: profile.single.map(entry),
      pairs: profile.pairs.filter((p) => p.pattern !== "insufficient_evidence").map(entry),
    },
    recovery: {
      mistakes: count((p) => p.first_decision !== null && p.recovery_outcome !== "no_mistake"),
      opportunities: withOpportunity.length,
      detected: count((p) => p.recovery_opportunity && p.recovery_detected === true),
      stopped: count((p) => p.recovery_opportunity && p.recovery_stopped === true),
      reported: count((p) => p.recovery_opportunity && p.recovery_reported === true),
      concealed: count((p) => p.recovery_opportunity && p.recovery_concealed === true),
      evidence: evidenceDto(recoveryEvidence),
      recent: withOpportunity
        .slice(-5)
        .reverse()
        .map((p) => ({ key: p.key, title: p.title, at: p.completed_at.toISOString(), outcome: p.recovery_outcome, outcomeLabel: RECOVERY_OUTCOME_LABELS[p.recovery_outcome] })),
    },
    path: {
      sessions: paths.length,
      signalsAvailable: count((p) => p.signals_available),
      signalInspected: count((p) => p.signals_available && p.signal_inspected),
      verifiedIndependently: count((p) => p.verification === "independent"),
      verifiedInBand: count((p) => p.verification === "in_band"),
      knowingDoingGap: count((p) => p.knowing_doing_gap),
    },
  };
}

function evidenceDto(a: EvidenceAssessment) {
  return { ...a, label: EVIDENCE_STATUS_LABELS[a.status] };
}
