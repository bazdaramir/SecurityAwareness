import type { SessionState } from "../engine/engine.js";
import { nodeMap } from "../scenario/graph.js";
import type { Classification, DecisionNode, EndOutcome, Feedback, ScenarioDefinition, SkillEffect } from "../scenario/schema.js";

/**
 * Scoring Engine (docs/ARCHITECTURE.md §G.1). Turns an observed session into:
 * - decision facts (behavioral metrics),
 * - skill evidence (inputs to the skill model),
 * - a session result (explainable counts, never a percentage grade).
 * All scoring values come from the immutable scenario version, so results are reproducible.
 */

export interface DecisionFact {
  seq: number;
  nodeId: string;
  optionId: string;
  optionLabel: string;
  classification: Classification;
  behaviors: string[];
  cues: string[];
  scoreDelta: number;
  skillEffects: SkillEffect[];
  decisionMs: number | null;
  inspectedBefore: string[];
  occurredAt: string;
  /** Whether this node offered a real choice (excludes single "Continue" steps). */
  isChoice: boolean;
}

export interface SkillEvidence {
  skillId: string;
  delta: number;
  cues: string[];
  occurredAt: string;
  seq: number;
  nodeId: string;
  optionId: string;
}

export type SessionOutcome = "secure_handling" | "partially_safe" | "unsafe_action" | "no_decisions";

export interface SessionResult {
  safeCount: number;
  partiallySafeCount: number;
  unsafeCount: number;
  neutralCount: number;
  scoreTotal: number;
  outcome: SessionOutcome;
  endOutcome: EndOutcome | null;
}

export function decisionFacts(definition: ScenarioDefinition, state: SessionState): DecisionFact[] {
  const nodes = nodeMap(definition);
  return state.decisions.map((decision) => {
    const node = nodes.get(decision.nodeId) as DecisionNode;
    const option = node.options.find((o) => o.id === decision.optionId)!;
    return {
      seq: decision.seq,
      nodeId: node.id,
      optionId: option.id,
      optionLabel: option.label,
      classification: option.classification,
      behaviors: [...option.behaviors],
      cues: [...node.cues],
      scoreDelta: option.scoreDelta,
      skillEffects: option.skillEffects.map((e) => ({ ...e })),
      decisionMs: decision.decisionMs,
      inspectedBefore: [...decision.inspectedBefore],
      occurredAt: decision.occurredAt,
      isChoice: node.options.length > 1,
    };
  });
}

export function skillEvidence(facts: readonly DecisionFact[]): SkillEvidence[] {
  return facts.flatMap((fact) =>
    fact.skillEffects.map((effect) => ({
      skillId: effect.skill,
      delta: effect.delta,
      cues: fact.cues,
      occurredAt: fact.occurredAt,
      seq: fact.seq,
      nodeId: fact.nodeId,
      optionId: fact.optionId,
    })),
  );
}

export function sessionResult(definition: ScenarioDefinition, state: SessionState, facts: readonly DecisionFact[]): SessionResult {
  const count = (c: Classification) => facts.filter((f) => f.classification === c).length;
  const safeCount = count("safe");
  const partiallySafeCount = count("partially_safe");
  const unsafeCount = count("unsafe");
  const neutralCount = count("neutral");
  const classified = safeCount + partiallySafeCount + unsafeCount;
  const outcome: SessionOutcome =
    classified === 0 ? "no_decisions" : unsafeCount > 0 ? "unsafe_action" : partiallySafeCount > 0 ? "partially_safe" : "secure_handling";
  const endNode = state.endNodeId ? nodeMap(definition).get(state.endNodeId) : undefined;
  return {
    safeCount,
    partiallySafeCount,
    unsafeCount,
    neutralCount,
    scoreTotal: facts.reduce((sum, f) => sum + f.scoreDelta, 0),
    outcome,
    endOutcome: endNode?.kind === "end" ? endNode.outcome : null,
  };
}

export interface DebriefDecision {
  nodeId: string;
  optionId: string;
  optionLabel: string;
  classification: Classification;
  feedback: Feedback | null;
  cues: string[];
  skillEffects: SkillEffect[];
  inspectedBefore: string[];
  safestAlternative: { optionId: string; label: string } | null;
}

export interface Debrief {
  result: SessionResult;
  decisions: DebriefDecision[];
  learningObjectives: ScenarioDefinition["learningObjectives"];
  end: { outcome: EndOutcome; title: string; summary: string } | null;
  remediationTrainingModuleIds: string[];
}

/** Post-session learning summary. Only available once the session has finished. */
export function buildDebrief(definition: ScenarioDefinition, state: SessionState): Debrief {
  const nodes = nodeMap(definition);
  const facts = decisionFacts(definition, state);
  const result = sessionResult(definition, state, facts);
  const decisions = facts
    .filter((f) => f.isChoice)
    .map((fact): DebriefDecision => {
      const node = nodes.get(fact.nodeId) as DecisionNode;
      const option = node.options.find((o) => o.id === fact.optionId)!;
      const safest = fact.classification === "safe" ? null : node.options.find((o) => o.classification === "safe");
      return {
        nodeId: fact.nodeId,
        optionId: fact.optionId,
        optionLabel: fact.optionLabel,
        classification: fact.classification,
        feedback: option.feedback ?? null,
        cues: fact.cues,
        skillEffects: fact.skillEffects,
        inspectedBefore: fact.inspectedBefore,
        safestAlternative: safest ? { optionId: safest.id, label: safest.label } : null,
      };
    });
  const endNode = state.endNodeId ? nodes.get(state.endNodeId) : undefined;
  return {
    result,
    decisions,
    learningObjectives: definition.learningObjectives,
    end: endNode?.kind === "end" ? { outcome: endNode.outcome, title: endNode.title, summary: endNode.summary } : null,
    remediationTrainingModuleIds: result.unsafeCount + result.partiallySafeCount > 0 ? [...definition.remediation.trainingModuleIds] : [],
  };
}
