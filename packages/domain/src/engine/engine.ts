import { isDecisionNode, nodeMap } from "../scenario/graph.js";
import type { DecisionNode, Option, ScenarioDefinition, ScenarioNode } from "../scenario/schema.js";
import { evaluateCondition, resolveNext, type ConditionFacts } from "./conditions.js";
import type { NewSessionEvent, SessionCommand, SessionEvent, SessionEventType } from "./events.js";

/**
 * Domain-independent Scenario Engine.
 *
 * - `decide` validates a command against the current state and returns the events it produces.
 * - `applyEvent` folds one event into state; `replay` folds a full event history.
 * The engine is pure and deterministic: the same definition + events always produce the same state.
 * It knows nothing about phishing, MFA or BEC — those differences live entirely in scenario data.
 */

export type BehaviorSignal = "report" | "verification" | "concealment" | "none";

export interface EngineContext {
  definition: ScenarioDefinition;
  /** Behavior id → standard signal, from the taxonomy (drives report/verification events). */
  behaviorSignals: ReadonlyMap<string, BehaviorSignal>;
}

export type SessionStatus = "not_started" | "in_progress" | "completed" | "abandoned";

export interface DecisionRecord {
  seq: number;
  nodeId: string;
  optionId: string;
  occurredAt: string;
  decisionMs: number | null;
  /** Inspectable ids the learner had opened on this node before deciding. */
  inspectedBefore: string[];
}

export interface SessionState {
  status: SessionStatus;
  currentNodeId: string | null;
  nodeViewedAt: string | null;
  awaitingContinue: { nodeId: string; optionId: string; nextNodeId: string } | null;
  inspected: string[];
  selectedOptionIds: string[];
  flags: string[];
  decisions: DecisionRecord[];
  lastSeq: number;
  endNodeId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export class EngineError extends Error {
  constructor(
    readonly code:
      | "not_started"
      | "already_started"
      | "session_closed"
      | "unknown_inspectable"
      | "unknown_option"
      | "option_unavailable"
      | "awaiting_continue"
      | "nothing_to_continue"
      | "invalid_event",
    message: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

export function initialState(): SessionState {
  return {
    status: "not_started",
    currentNodeId: null,
    nodeViewedAt: null,
    awaitingContinue: null,
    inspected: [],
    selectedOptionIds: [],
    flags: [],
    decisions: [],
    lastSeq: 0,
    endNodeId: null,
    startedAt: null,
    finishedAt: null,
  };
}

function facts(state: SessionState): ConditionFacts {
  return {
    inspected: new Set(state.inspected),
    flags: new Set(state.flags),
    selected: new Set(state.selectedOptionIds),
  };
}

function requireNode(definition: ScenarioDefinition, nodeId: string | null): ScenarioNode {
  const node = nodeId ? nodeMap(definition).get(nodeId) : undefined;
  if (!node) throw new EngineError("invalid_event", `Node '${nodeId}' does not exist in scenario ${definition.key}.`);
  return node;
}

function currentDecisionNode(definition: ScenarioDefinition, state: SessionState): DecisionNode {
  const node = requireNode(definition, state.currentNodeId);
  if (!isDecisionNode(node)) throw new EngineError("session_closed", "The current node does not accept decisions.");
  return node;
}

export function availableOptions(node: DecisionNode, state: SessionState): Option[] {
  const f = facts(state);
  return node.options.filter((option) => !option.availableWhen || evaluateCondition(option.availableWhen, f));
}

const INSPECTION_EVENT: Record<string, SessionEventType> = {
  sender: "sender_inspected",
  link: "link_inspected",
  attachment: "attachment_inspected",
  header: "header_inspected",
  caller: "caller_inspected",
  url: "url_inspected",
  request: "request_inspected",
};

export function decide(context: EngineContext, state: SessionState, command: SessionCommand, now: Date): NewSessionEvent[] {
  const { definition } = context;
  const at = now.toISOString();
  let seq = state.lastSeq;
  const event = (type: SessionEventType, fields: Partial<Omit<NewSessionEvent, "seq" | "type" | "occurredAt">> = {}): NewSessionEvent => ({
    seq: ++seq,
    type,
    nodeId: fields.nodeId ?? null,
    optionId: fields.optionId ?? null,
    targetId: fields.targetId ?? null,
    occurredAt: at,
    metadata: fields.metadata ?? {},
  });

  if (command.type === "start") {
    if (state.status !== "not_started") throw new EngineError("already_started", "The session has already started.");
    return [
      event("scenario_started", {
        metadata: { origin: command.origin, recommendationId: command.recommendationId ?? null, campaignId: command.campaignId ?? null },
      }),
      event("node_viewed", { nodeId: definition.entryNodeId }),
    ];
  }

  if (state.status === "not_started") throw new EngineError("not_started", "The session has not started.");
  if (state.status !== "in_progress") throw new EngineError("session_closed", `The session is ${state.status}.`);

  const advanceTo = (nextNodeId: string): NewSessionEvent[] => {
    const next = requireNode(definition, nextNodeId);
    const events = [event("node_viewed", { nodeId: next.id })];
    if (next.kind === "end") events.push(event("scenario_completed", { nodeId: next.id, metadata: { outcome: next.outcome } }));
    return events;
  };

  switch (command.type) {
    case "abandon":
      return [event("scenario_abandoned", { nodeId: state.currentNodeId, metadata: { reason: command.reason } })];

    case "inspect": {
      if (state.awaitingContinue) throw new EngineError("awaiting_continue", "Continue past the feedback first.");
      const node = currentDecisionNode(definition, state);
      const inspectable = node.inspectables.find((i) => i.id === command.inspectableId);
      if (!inspectable) throw new EngineError("unknown_inspectable", `Nothing named '${command.inspectableId}' can be inspected here.`);
      if (state.inspected.includes(inspectable.id)) return []; // idempotent: one piece of evidence per inspection
      return [
        event(INSPECTION_EVENT[inspectable.kind]!, {
          nodeId: node.id,
          targetId: inspectable.id,
          metadata: { kind: inspectable.kind, targetRef: inspectable.targetRef ?? null },
        }),
      ];
    }

    case "select_option": {
      if (state.awaitingContinue) throw new EngineError("awaiting_continue", "A decision was already made on this step.");
      const node = currentDecisionNode(definition, state);
      const option = node.options.find((o) => o.id === command.optionId);
      if (!option) throw new EngineError("unknown_option", `Option '${command.optionId}' does not exist on this step.`);
      if (!availableOptions(node, state).includes(option)) {
        throw new EngineError("option_unavailable", `Option '${command.optionId}' is not available right now.`);
      }
      const decisionMs = state.nodeViewedAt ? Math.max(0, now.getTime() - Date.parse(state.nodeViewedAt)) : null;
      const nextNodeId = nextNodeAfter(option, state);
      const events = [event("option_selected", { nodeId: node.id, optionId: option.id, metadata: { decisionMs, nextNodeId } })];
      const signals = new Set(option.behaviors.map((b) => context.behaviorSignals.get(b) ?? "none"));
      if (signals.has("verification")) events.push(event("verification_attempted", { nodeId: node.id, optionId: option.id }));
      if (signals.has("report")) events.push(event("report_attempted", { nodeId: node.id, optionId: option.id }));
      if (!option.feedback) events.push(...advanceTo(nextNodeId));
      return events;
    }

    case "continue": {
      if (!state.awaitingContinue) throw new EngineError("nothing_to_continue", "There is no feedback to continue from.");
      const { nodeId, optionId, nextNodeId } = state.awaitingContinue;
      return [event("feedback_viewed", { nodeId, optionId }), ...advanceTo(nextNodeId)];
    }
  }
}

function nextNodeAfter(option: Option, state: SessionState): string {
  return resolveNext(option.next, {
    inspected: new Set(state.inspected),
    flags: new Set([...state.flags, ...option.setFlags]),
    selected: new Set([...state.selectedOptionIds, option.id]),
  });
}

export function applyEvent(context: EngineContext, state: SessionState, event: SessionEvent): SessionState {
  const { definition } = context;
  if (event.seq !== state.lastSeq + 1) {
    throw new EngineError("invalid_event", `Expected event seq ${state.lastSeq + 1} but received ${event.seq}.`);
  }
  const next: SessionState = { ...state, lastSeq: event.seq };

  switch (event.type) {
    case "scenario_started":
      return { ...next, status: "in_progress", startedAt: event.occurredAt };

    case "node_viewed": {
      const node = requireNode(definition, event.nodeId);
      return { ...next, currentNodeId: node.id, nodeViewedAt: event.occurredAt, awaitingContinue: null };
    }

    case "option_selected": {
      const node = currentDecisionNode(definition, state);
      const option = node.options.find((o) => o.id === event.optionId);
      if (!option || node.id !== event.nodeId) throw new EngineError("invalid_event", `Option '${event.optionId}' is not on node '${node.id}'.`);
      const inspectableIds = new Set(node.inspectables.map((i) => i.id));
      const decision: DecisionRecord = {
        seq: event.seq,
        nodeId: node.id,
        optionId: option.id,
        occurredAt: event.occurredAt,
        decisionMs: typeof event.metadata.decisionMs === "number" ? event.metadata.decisionMs : null,
        inspectedBefore: state.inspected.filter((id) => inspectableIds.has(id)),
      };
      return {
        ...next,
        selectedOptionIds: [...state.selectedOptionIds, option.id],
        flags: [...new Set([...state.flags, ...option.setFlags])],
        decisions: [...state.decisions, decision],
        awaitingContinue: option.feedback ? { nodeId: node.id, optionId: option.id, nextNodeId: nextNodeAfter(option, state) } : null,
      };
    }

    case "feedback_viewed":
      return next;

    case "scenario_completed": {
      const node = requireNode(definition, event.nodeId);
      return { ...next, status: "completed", endNodeId: node.id, finishedAt: event.occurredAt, awaitingContinue: null };
    }

    case "scenario_abandoned":
      return { ...next, status: "abandoned", finishedAt: event.occurredAt, awaitingContinue: null };

    case "verification_attempted":
    case "report_attempted":
      return next;

    default: {
      // Inspection events.
      if (!event.targetId) throw new EngineError("invalid_event", `${event.type} requires a target.`);
      return state.inspected.includes(event.targetId) ? next : { ...next, inspected: [...state.inspected, event.targetId] };
    }
  }
}

export function replay(context: EngineContext, events: readonly SessionEvent[]): SessionState {
  return events.reduce((state, event) => applyEvent(context, state, event), initialState());
}

/** Convenience: decide + apply in one step (used by previews, tests and seed simulation). */
export function execute(context: EngineContext, state: SessionState, command: SessionCommand, now: Date): { state: SessionState; events: NewSessionEvent[] } {
  const events = decide(context, state, command, now);
  return { state: events.reduce((s, e) => applyEvent(context, s, e), state), events };
}
