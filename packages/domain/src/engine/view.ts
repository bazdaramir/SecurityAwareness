import { isDecisionNode, longestDecisionPath, nodeMap } from "../scenario/graph.js";
import type { Artifact, Classification, EndOutcome, Feedback, InspectableKind, ScenarioDefinition } from "../scenario/schema.js";
import { availableOptions, type SessionState, type SessionStatus } from "./engine.js";

/**
 * The learner-facing projection of a session. It intentionally omits option classifications,
 * skill effects, score deltas, unrevealed inspection results and real link targets, so the
 * browser never receives "the answer" before a decision is made.
 */

export type PublicArtifact = Artifact extends infer A
  ? A extends { links: Array<infer L> }
    ? Omit<A, "links"> & { links: Array<Omit<L, "actualUrl">> }
    : A
  : never;

export interface PublicInspectable {
  id: string;
  kind: InspectableKind;
  label: string;
  targetRef: string | null;
  revealed: boolean;
  reveals: string | null;
}

export interface PublicSessionView {
  status: SessionStatus;
  seq: number;
  scenario: {
    key: string;
    title: string;
    summary: string;
    domain: string;
    estimatedMinutes: number;
    context: ScenarioDefinition["context"];
  };
  step: {
    nodeId: string;
    artifact: PublicArtifact;
    prompt: string;
    inspectables: PublicInspectable[];
    options: Array<{ id: string; label: string }>;
  } | null;
  feedback: {
    nodeId: string;
    optionId: string;
    optionLabel: string;
    classification: Classification;
    content: Feedback;
  } | null;
  end: { outcome: EndOutcome; title: string; summary: string } | null;
  progress: { decisionsMade: number; maxDecisionPoints: number };
}

export function toPublicArtifact(artifact: Artifact): PublicArtifact {
  if ("links" in artifact) {
    return { ...artifact, links: artifact.links.map(({ actualUrl: _hidden, ...link }) => link) } as PublicArtifact;
  }
  return artifact as PublicArtifact;
}

export function buildPublicView(definition: ScenarioDefinition, state: SessionState): PublicSessionView {
  const nodes = nodeMap(definition);
  const scenario = {
    key: definition.key,
    title: definition.title,
    summary: definition.summary,
    domain: definition.domain,
    estimatedMinutes: definition.estimatedMinutes,
    context: definition.context,
  };
  const progress = {
    decisionsMade: state.decisions.filter((d) => {
      const node = nodes.get(d.nodeId);
      return isDecisionNode(node) && node.options.length > 1;
    }).length,
    maxDecisionPoints: longestDecisionPath(definition),
  };

  const current = state.currentNodeId ? nodes.get(state.currentNodeId) : undefined;
  let step: PublicSessionView["step"] = null;
  let feedback: PublicSessionView["feedback"] = null;
  let end: PublicSessionView["end"] = null;

  if (isDecisionNode(current)) {
    const inspected = new Set(state.inspected);
    step = {
      nodeId: current.id,
      artifact: toPublicArtifact(current.artifact),
      prompt: current.prompt,
      inspectables: current.inspectables.map((i) => ({
        id: i.id,
        kind: i.kind,
        label: i.label,
        targetRef: i.targetRef ?? null,
        revealed: inspected.has(i.id),
        reveals: inspected.has(i.id) ? i.reveals : null,
      })),
      options: state.status === "in_progress" && !state.awaitingContinue ? availableOptions(current, state).map((o) => ({ id: o.id, label: o.label })) : [],
    };
    if (state.awaitingContinue) {
      const option = current.options.find((o) => o.id === state.awaitingContinue!.optionId);
      if (option?.feedback) {
        feedback = { nodeId: current.id, optionId: option.id, optionLabel: option.label, classification: option.classification, content: option.feedback };
      }
    }
  } else if (current?.kind === "end") {
    end = { outcome: current.outcome, title: current.title, summary: current.summary };
  }

  return { status: state.status, seq: state.lastSeq, scenario, step, feedback, end, progress };
}
