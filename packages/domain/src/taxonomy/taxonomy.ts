import { z } from "zod";

/**
 * The taxonomy is DATA supplied by @awareness/content. The domain package never hard-codes
 * skill, cue or behavior identifiers; it only validates references against a taxonomy instance.
 * The specific entries are a PRODUCT MODEL (see docs/ARCHITECTURE.md §F), not a NIST/SANS definition.
 */

const identifier = z.string().regex(/^[a-z][a-z0-9_]*$/, "must be snake_case");

export const DomainDefinitionSchema = z.object({
  id: identifier,
  name: z.string().min(1),
  description: z.string().min(1),
});

export const SkillCategorySchema = z.enum([
  "recognition",
  "verification",
  "manipulation_resistance",
  "credentials_and_access",
  "data_and_response",
]);

export const SkillDefinitionSchema = z.object({
  id: identifier,
  name: z.string().min(1),
  category: SkillCategorySchema,
  description: z.string().min(1),
  /** Short, learner-facing description of the safe behavior this skill represents. */
  safeBehavior: z.string().min(1),
  /** Core skills are prioritized by the baseline-coverage rule (R4), in list order. */
  core: z.boolean(),
});

export const CueDefinitionSchema = z.object({
  id: identifier,
  name: z.string().min(1),
  description: z.string().min(1),
});

/**
 * Behaviors are observable actions attached to options. `signal` lets the engine emit the
 * standard `report_attempted` / `verification_attempted` events without domain-specific code.
 */
export const BehaviorDefinitionSchema = z.object({
  id: identifier,
  name: z.string().min(1),
  polarity: z.enum(["safe", "unsafe", "neutral"]),
  signal: z.enum(["report", "verification", "concealment", "none"]),
  description: z.string().min(1),
});

export const AudienceSegmentDefinitionSchema = z.object({
  id: identifier,
  name: z.string().min(1),
  description: z.string().min(1),
});

export const TaxonomySchema = z.object({
  domains: z.array(DomainDefinitionSchema).min(1),
  skills: z.array(SkillDefinitionSchema).min(1),
  cues: z.array(CueDefinitionSchema).min(1),
  behaviors: z.array(BehaviorDefinitionSchema).min(1),
  audienceSegments: z.array(AudienceSegmentDefinitionSchema).min(1),
});

export type DomainDefinition = z.infer<typeof DomainDefinitionSchema>;
export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;
export type CueDefinition = z.infer<typeof CueDefinitionSchema>;
export type BehaviorDefinition = z.infer<typeof BehaviorDefinitionSchema>;
export type AudienceSegmentDefinition = z.infer<typeof AudienceSegmentDefinitionSchema>;
export type Taxonomy = z.infer<typeof TaxonomySchema>;

export interface TaxonomyIndex {
  readonly taxonomy: Taxonomy;
  readonly domains: ReadonlyMap<string, DomainDefinition>;
  readonly skills: ReadonlyMap<string, SkillDefinition>;
  readonly cues: ReadonlyMap<string, CueDefinition>;
  readonly behaviors: ReadonlyMap<string, BehaviorDefinition>;
  readonly audienceSegments: ReadonlyMap<string, AudienceSegmentDefinition>;
}

export function indexTaxonomy(input: Taxonomy): TaxonomyIndex {
  const taxonomy = TaxonomySchema.parse(input);
  const byId = <T extends { id: string }>(kind: string, items: T[]): Map<string, T> => {
    const map = new Map<string, T>();
    for (const item of items) {
      if (map.has(item.id)) throw new Error(`Duplicate ${kind} id in taxonomy: ${item.id}`);
      map.set(item.id, item);
    }
    return map;
  };
  return {
    taxonomy,
    domains: byId("domain", taxonomy.domains),
    skills: byId("skill", taxonomy.skills),
    cues: byId("cue", taxonomy.cues),
    behaviors: byId("behavior", taxonomy.behaviors),
    audienceSegments: byId("audience segment", taxonomy.audienceSegments),
  };
}
