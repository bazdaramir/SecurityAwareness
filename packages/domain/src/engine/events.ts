/**
 * Session event model (docs/ARCHITECTURE.md §E). Events are the behavioral evidence; everything
 * else (session status, decisions, skill state) is derived from them.
 */

export const SESSION_EVENT_TYPES = [
  "scenario_started",
  "node_viewed",
  "sender_inspected",
  "link_inspected",
  "attachment_inspected",
  "header_inspected",
  "caller_inspected",
  "url_inspected",
  "request_inspected",
  "option_selected",
  "verification_attempted",
  "report_attempted",
  "feedback_viewed",
  "scenario_completed",
  "scenario_abandoned",
] as const;

export type SessionEventType = (typeof SESSION_EVENT_TYPES)[number];

export const INSPECTION_EVENT_TYPES = new Set<SessionEventType>([
  "sender_inspected",
  "link_inspected",
  "attachment_inspected",
  "header_inspected",
  "caller_inspected",
  "url_inspected",
  "request_inspected",
]);

/** An event produced by the engine, before persistence assigns ids. */
export interface NewSessionEvent {
  seq: number;
  type: SessionEventType;
  nodeId: string | null;
  optionId: string | null;
  targetId: string | null;
  occurredAt: string;
  metadata: Record<string, unknown>;
}

/** A persisted event (same shape; the store may add identifiers around it). */
export type SessionEvent = NewSessionEvent;

export type SessionOrigin = "recommended" | "campaign" | "library" | "preview";

export type SessionCommand =
  | { type: "start"; origin: SessionOrigin; recommendationId?: string | null; campaignId?: string | null }
  | { type: "inspect"; inspectableId: string }
  | { type: "select_option"; optionId: string }
  | { type: "continue" }
  | { type: "abandon"; reason: "learner_exit" | "inactivity" };
