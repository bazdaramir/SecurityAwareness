import type { SessionState } from "../engine/engine.js";
import type { ScenarioDefinition } from "../scenario/schema.js";
import { decisionFacts } from "../scoring/score.js";
import type { CompletedSessionSummary } from "./selector.js";

/** Builds the selector's view of a completed session from the same facts the scoring engine uses. */
export function summarizeCompletedSession(sessionId: string, definition: ScenarioDefinition, state: SessionState): CompletedSessionSummary {
  if (state.status !== "completed" || !state.finishedAt) {
    throw new Error(`Session ${sessionId} is not completed.`);
  }
  return {
    sessionId,
    scenarioKey: definition.key,
    scenarioTitle: definition.title,
    completedAt: state.finishedAt,
    decisions: decisionFacts(definition, state)
      .filter((f) => f.isChoice)
      .map((f) => ({ classification: f.classification, cues: f.cues, skillEffects: f.skillEffects, occurredAt: f.occurredAt })),
    remediationTrainingModuleIds: [...definition.remediation.trainingModuleIds],
  };
}
