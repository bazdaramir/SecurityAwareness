import type { Condition, Next } from "../scenario/schema.js";

export interface ConditionFacts {
  inspected: ReadonlySet<string>;
  flags: ReadonlySet<string>;
  selected: ReadonlySet<string>;
}

export function evaluateCondition(condition: Condition, facts: ConditionFacts): boolean {
  if ("inspected" in condition) return facts.inspected.has(condition.inspected);
  if ("flag" in condition) return facts.flags.has(condition.flag);
  if ("selected" in condition) return facts.selected.has(condition.selected);
  if ("all" in condition) return condition.all.every((c) => evaluateCondition(c, facts));
  if ("any" in condition) return condition.any.some((c) => evaluateCondition(c, facts));
  return !evaluateCondition(condition.not, facts);
}

/** Branches are evaluated in authored order; the first match wins (deterministic). */
export function resolveNext(next: Next, facts: ConditionFacts): string {
  if (typeof next === "string") return next;
  for (const branch of next.branches) {
    if (evaluateCondition(branch.when, facts)) return branch.goto;
  }
  return next.otherwise;
}
