import type { Condition, DecisionNode, Next, Option, ScenarioDefinition, ScenarioNode } from "./schema.js";

export function nodeMap(definition: ScenarioDefinition): Map<string, ScenarioNode> {
  return new Map(definition.nodes.map((node) => [node.id, node]));
}

export function isDecisionNode(node: ScenarioNode | undefined): node is DecisionNode {
  return node?.kind === "decision";
}

/** Every node id an option may lead to, across all conditional branches. */
export function nextTargets(next: Next): string[] {
  if (typeof next === "string") return [next];
  return [...next.branches.map((branch) => branch.goto), next.otherwise];
}

export interface ConditionRefs {
  inspected: string[];
  flags: string[];
  selected: string[];
}

export function conditionRefs(condition: Condition, acc: ConditionRefs = { inspected: [], flags: [], selected: [] }): ConditionRefs {
  if ("inspected" in condition) acc.inspected.push(condition.inspected);
  else if ("flag" in condition) acc.flags.push(condition.flag);
  else if ("selected" in condition) acc.selected.push(condition.selected);
  else if ("all" in condition) condition.all.forEach((c) => conditionRefs(c, acc));
  else if ("any" in condition) condition.any.forEach((c) => conditionRefs(c, acc));
  else conditionRefs(condition.not, acc);
  return acc;
}

export function optionConditions(option: Option): Condition[] {
  const conditions: Condition[] = [];
  if (option.availableWhen) conditions.push(option.availableWhen);
  if (typeof option.next !== "string") conditions.push(...option.next.branches.map((b) => b.when));
  return conditions;
}

export function reachableNodeIds(definition: ScenarioDefinition): Set<string> {
  const nodes = nodeMap(definition);
  const seen = new Set<string>();
  const stack = [definition.entryNodeId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    const node = nodes.get(current);
    if (!node) continue;
    seen.add(current);
    if (node.kind === "decision") {
      for (const option of node.options) stack.push(...nextTargets(option.next));
    }
  }
  return seen;
}

/** Returns one cycle path (node ids) if the graph has a cycle reachable from the entry node. */
export function findCycle(definition: ScenarioDefinition): string[] | null {
  const nodes = nodeMap(definition);
  const state = new Map<string, "visiting" | "done">();
  const path: string[] = [];

  const visit = (nodeId: string): string[] | null => {
    const node = nodes.get(nodeId);
    if (!node) return null;
    const status = state.get(nodeId);
    if (status === "done") return null;
    if (status === "visiting") return [...path.slice(path.indexOf(nodeId)), nodeId];
    state.set(nodeId, "visiting");
    path.push(nodeId);
    if (node.kind === "decision") {
      for (const option of node.options) {
        for (const target of nextTargets(option.next)) {
          const cycle = visit(target);
          if (cycle) return cycle;
        }
      }
    }
    path.pop();
    state.set(nodeId, "done");
    return null;
  };

  return visit(definition.entryNodeId);
}

/** Number of decision nodes on the longest path from the entry (graph must be acyclic). */
export function longestDecisionPath(definition: ScenarioDefinition): number {
  const nodes = nodeMap(definition);
  const memo = new Map<string, number>();
  const depth = (nodeId: string, guard: Set<string>): number => {
    const cached = memo.get(nodeId);
    if (cached !== undefined) return cached;
    const node = nodes.get(nodeId);
    if (!node || node.kind === "end" || guard.has(nodeId)) return 0;
    guard.add(nodeId);
    let best = 0;
    for (const option of node.options) {
      for (const target of nextTargets(option.next)) best = Math.max(best, depth(target, guard));
    }
    guard.delete(nodeId);
    // Single-option "Continue" nodes are narrative steps, not decision points.
    const own = node.options.length > 1 ? 1 : 0;
    memo.set(nodeId, own + best);
    return own + best;
  };
  return depth(definition.entryNodeId, new Set());
}

export function allOptions(definition: ScenarioDefinition): Array<{ node: DecisionNode; option: Option }> {
  return definition.nodes.flatMap((node) =>
    node.kind === "decision" ? node.options.map((option) => ({ node, option })) : [],
  );
}
