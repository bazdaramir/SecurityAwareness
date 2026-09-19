import type { SessionState } from "../engine/engine.js";
import { isDecisionNode, nextTargets, nodeMap } from "../scenario/graph.js";
import type { Classification, EndOutcome, ScenarioDefinition } from "../scenario/schema.js";
import { decisionFacts, type DecisionFact } from "../scoring/score.js";
import type { TaxonomyIndex } from "../taxonomy/taxonomy.js";

/**
 * Decision path and recovery analysis (docs/STAGE3_DESIGN.md §5).
 * Signal → Verification → Decision → Consequence → Recovery, derived only from the recorded session
 * and the immutable scenario version. Behavior meaning comes from taxonomy signals, never from ids.
 * PRODUCT DECISION: the stage definitions and the recovery outcome categories.
 */

export interface BehaviorRoles {
  report: ReadonlySet<string>;
  independentVerification: ReadonlySet<string>;
  inBandVerification: ReadonlySet<string>;
  concealment: ReadonlySet<string>;
}

export function behaviorRoles(taxonomy: TaxonomyIndex): BehaviorRoles {
  const ids = (predicate: (b: { signal: string; polarity: string }) => boolean) =>
    new Set([...taxonomy.behaviors.values()].filter(predicate).map((b) => b.id));
  return {
    report: ids((b) => b.signal === "report"),
    independentVerification: ids((b) => b.signal === "verification" && b.polarity === "safe"),
    inBandVerification: ids((b) => b.signal === "verification" && b.polarity === "unsafe"),
    concealment: ids((b) => b.signal === "concealment"),
  };
}

export type Verification = "independent" | "in_band" | "none";
export type RecoveryOutcome = "no_mistake" | "no_opportunity" | "recovered" | "partially_recovered" | "not_recovered";

export interface RecoveryAnalysis {
  /** A choice was offered after the first unsafe decision. Only these sessions count in recovery rates. */
  opportunity: boolean;
  /** The first choice after the mistake was not unsafe. */
  detected: boolean | null;
  /** No further unsafe choice after the mistake. */
  stopped: boolean | null;
  reported: boolean | null;
  concealed: boolean | null;
  /** The session ended secure or contained. */
  contained: boolean | null;
  outcome: RecoveryOutcome;
}

export interface SessionPath {
  signalsAvailable: boolean;
  signalInspected: boolean;
  verification: Verification;
  firstDecision: Classification | null;
  consequence: EndOutcome | null;
  reported: boolean;
  mistakeNodeId: string | null;
  /** An unsafe choice was made after the learner had inspected a warning signal on the same step. */
  knowingDoingGap: boolean;
  recovery: RecoveryAnalysis;
}

export function analyzeSessionPath(definition: ScenarioDefinition, state: SessionState, roles: BehaviorRoles): SessionPath | null {
  if (state.status !== "completed") return null;
  const nodes = nodeMap(definition);
  const choices = decisionFacts(definition, state).filter((f) => f.isChoice);
  const first = choices[0] ?? null;
  const firstNode = first ? nodes.get(first.nodeId) : undefined;
  const has = (fact: DecisionFact, set: ReadonlySet<string>) => fact.behaviors.some((b) => set.has(b));
  const endNode = state.endNodeId ? nodes.get(state.endNodeId) : undefined;
  const consequence = endNode?.kind === "end" ? endNode.outcome : null;

  const mistakeIndex = choices.findIndex((f) => f.classification === "unsafe");
  const after = mistakeIndex >= 0 ? choices.slice(mistakeIndex + 1) : [];

  return {
    signalsAvailable: isDecisionNode(firstNode) && firstNode.inspectables.length > 0,
    signalInspected: first !== null && first.inspectedBefore.length > 0,
    verification: choices.some((f) => has(f, roles.independentVerification))
      ? "independent"
      : choices.some((f) => has(f, roles.inBandVerification))
        ? "in_band"
        : "none",
    firstDecision: first?.classification ?? null,
    consequence,
    reported: choices.some((f) => has(f, roles.report)),
    mistakeNodeId: mistakeIndex >= 0 ? choices[mistakeIndex]!.nodeId : null,
    knowingDoingGap: choices.some((f) => f.classification === "unsafe" && f.inspectedBefore.length > 0),
    recovery: recoveryAnalysis(mistakeIndex >= 0, after, consequence, roles),
  };
}

function recoveryAnalysis(mistake: boolean, after: DecisionFact[], consequence: EndOutcome | null, roles: BehaviorRoles): RecoveryAnalysis {
  if (!mistake) return { opportunity: false, detected: null, stopped: null, reported: null, concealed: null, contained: null, outcome: "no_mistake" };
  if (after.length === 0) return { opportunity: false, detected: null, stopped: null, reported: null, concealed: null, contained: null, outcome: "no_opportunity" };
  const detected = after[0]!.classification !== "unsafe";
  const stopped = after.every((f) => f.classification !== "unsafe");
  const reported = after.some((f) => f.behaviors.some((b) => roles.report.has(b)));
  const concealed = after.some((f) => f.behaviors.some((b) => roles.concealment.has(b)));
  const contained = consequence === "secure" || consequence === "contained";
  const outcome: RecoveryOutcome = stopped && reported ? "recovered" : detected || reported ? "partially_recovered" : "not_recovered";
  return { opportunity: true, detected, stopped, reported, concealed, contained, outcome };
}

/**
 * Share of possible first mistakes that are followed by a decision offering a report — i.e. how much of
 * the scenario can measure recovery at all. Only steps reachable without an earlier unsafe choice count:
 * the unsafe option on a recovery step is the failed recovery itself, not a new mistake.
 * Graph-derived, so it needs no session data.
 */
export function recoveryCoverage(definition: ScenarioDefinition, roles: BehaviorRoles): { unsafeOptions: number; withRecoveryStep: number; share: number | null } {
  const nodes = nodeMap(definition);
  const beforeMistake = new Set<string>();
  const stack = [definition.entryNodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = nodes.get(id);
    if (beforeMistake.has(id) || !isDecisionNode(node)) continue;
    beforeMistake.add(id);
    for (const option of node.options) if (option.classification !== "unsafe") stack.push(...nextTargets(option.next));
  }
  let unsafeOptions = 0;
  let withRecoveryStep = 0;
  for (const node of definition.nodes) {
    if (!isDecisionNode(node) || node.options.length < 2 || !beforeMistake.has(node.id)) continue;
    for (const option of node.options) {
      if (option.classification !== "unsafe") continue;
      unsafeOptions += 1;
      const offersReport = nextTargets(option.next).some((target) => {
        const next = nodes.get(target);
        return isDecisionNode(next) && next.options.some((o) => o.behaviors.some((b) => roles.report.has(b)));
      });
      if (offersReport) withRecoveryStep += 1;
    }
  }
  return { unsafeOptions, withRecoveryStep, share: unsafeOptions > 0 ? Math.round((withRecoveryStep / unsafeOptions) * 1000) / 1000 : null };
}

export const RECOVERY_OUTCOME_LABELS: Record<RecoveryOutcome, string> = {
  no_mistake: "No unsafe decision",
  no_opportunity: "No chance to recover in this scenario",
  recovered: "Stopped and reported",
  partially_recovered: "Partly recovered",
  not_recovered: "Did not recover",
};
