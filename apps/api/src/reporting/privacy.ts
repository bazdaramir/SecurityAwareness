import { one, type Queryable } from "../db/db.js";

/**
 * Privacy thresholds for aggregate reporting (docs/ARCHITECTURE.md §L).
 * PRODUCT DECISION: any group with fewer distinct learners than `min_aggregate_group_size` is suppressed,
 * so aggregate views cannot be used to single out individuals (NIST SP 800-50r1 §2.7.2: no employee
 * should be "called out").
 */
export async function minGroupSize(db: Queryable): Promise<number> {
  return (await one<{ min_aggregate_group_size: number }>(db, "SELECT min_aggregate_group_size FROM org_settings WHERE id = 1")).min_aggregate_group_size;
}

export type Suppressible<T> = ({ suppressed: false } & T) | { suppressed: true; reason: string };

export function suppress<T extends object>(learners: number, threshold: number, value: T): Suppressible<T> {
  if (learners < threshold) {
    return { suppressed: true, reason: `Fewer than ${threshold} learners — hidden to protect individual privacy.` };
  }
  return { suppressed: false, ...value };
}

export function rate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 1000 : null;
}
