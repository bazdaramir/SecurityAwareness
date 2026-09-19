import {
  type BehaviorSignal,
  indexTaxonomy,
  parseScenarioDefinition,
  parseScoringConfig,
  TaxonomySchema,
  TrainingModuleSchema,
  type ScenarioDefinition,
  type ScoringConfig,
  type Taxonomy,
  type TaxonomyIndex,
  type TrainingModule,
} from "@awareness/domain";
import bec001 from "../scenarios/bec-001-urgent-finance-request.json" with { type: "json" };
import bec002 from "../scenarios/bec-002-vendor-bank-details-change.json" with { type: "json" };
import bec003 from "../scenarios/bec-003-gift-cards-for-client-event.json" with { type: "json" };
import data001 from "../scenarios/data-001-weekend-customer-list.json" with { type: "json" };
import ir001 from "../scenarios/ir-001-i-think-i-clicked.json" with { type: "json" };
import mal001 from "../scenarios/mal-001-invoice-archive.json" with { type: "json" };
import mfa001 from "../scenarios/mfa-001-late-night-prompts.json" with { type: "json" };
import phish001 from "../scenarios/phish-001-mailbox-almost-full.json" with { type: "json" };
import phish002 from "../scenarios/phish-002-shared-quarterly-plan.json" with { type: "json" };
import phish003 from "../scenarios/phish-003-payroll-update-deadline.json" with { type: "json" };
import phish004 from "../scenarios/phish-004-board-review-portal.json" with { type: "json" };
import pwd001 from "../scenarios/pwd-001-borrow-your-login.json" with { type: "json" };
import se001 from "../scenarios/se-001-contractor-remote-access.json" with { type: "json" };
import smish001 from "../scenarios/smish-001-parcel-redelivery-fee.json" with { type: "json" };
import vish001 from "../scenarios/vish-001-service-desk-call.json" with { type: "json" };
import scoringV2 from "../config/scoring.v2.json" with { type: "json" };
import taxonomyJson from "../taxonomy.json" with { type: "json" };
import trainingModulesJson from "../training/modules.json" with { type: "json" };

/**
 * Shipped content library. Scenarios are data: adding one means adding a JSON file here —
 * no engine or UI code changes. Content is validated by packages/content/test.
 */

const { $comment: _comment, ...taxonomyData } = taxonomyJson as Taxonomy & { $comment?: string };

export const taxonomy: Taxonomy = TaxonomySchema.parse(taxonomyData);
export const taxonomyIndex: TaxonomyIndex = indexTaxonomy(taxonomy);
export const defaultScoringConfig: ScoringConfig = parseScoringConfig(scoringV2);
export const trainingModules: TrainingModule[] = (trainingModulesJson as unknown[]).map((m) => TrainingModuleSchema.parse(m));

/** Raw scenario documents exactly as authored (used for seeding and validation tests). */
export const scenarioDocuments: unknown[] = [bec001, bec002, bec003, data001, ir001, mal001, mfa001, phish001, phish002, phish003, phish004, pwd001, se001, smish001, vish001];

export const scenarios: ScenarioDefinition[] = scenarioDocuments.map((doc) => parseScenarioDefinition(doc));

export function behaviorSignals(index: TaxonomyIndex = taxonomyIndex): Map<string, BehaviorSignal> {
  return new Map([...index.behaviors.values()].map((b) => [b.id, b.signal]));
}
