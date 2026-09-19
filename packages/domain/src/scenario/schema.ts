import { z } from "zod";

/**
 * Scenario definition schema (schemaVersion 1).
 * PRODUCT DECISION / ENGINEERING — neither NIST SP 800-50r1 nor SANS defines a scenario schema.
 * Safety: no artifact accepts free-text input; links are inert data (docs/ARCHITECTURE.md §D).
 */

const id = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, "ids must be lowercase letters, digits, '-' or '_'");
const snake = z.string().regex(/^[a-z][a-z0-9_]*$/, "must be snake_case");
const text = z.string().trim().min(1);
const paragraphs = z.array(text).min(1);

export const ScenarioKeySchema = z.string().regex(/^[A-Z]{2,6}-\d{3}$/, "key must look like 'BEC-001'");

export const LinkSchema = z.object({
  id,
  text,
  displayedUrl: text,
  actualUrl: text,
});

export const AttachmentSchema = z.object({
  id,
  filename: text,
  sizeKb: z.number().int().positive(),
  fileType: text,
});

const Party = z.object({ name: text, address: text });

export const ArtifactSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("email"),
    from: Party,
    replyTo: z.string().optional(),
    to: text,
    cc: z.string().optional(),
    subject: text,
    receivedAt: text,
    body: paragraphs,
    links: z.array(LinkSchema).default([]),
    attachments: z.array(AttachmentSchema).default([]),
    banner: z.string().optional(),
  }),
  z.object({
    type: z.literal("sms"),
    sender: text,
    messages: z.array(z.object({ text, at: text })).min(1),
    links: z.array(LinkSchema).default([]),
  }),
  z.object({
    type: z.literal("call"),
    caller: z.object({ name: text, number: text, claimedRole: text }),
    transcript: z.array(z.object({ speaker: z.enum(["caller", "you"]), text })).min(1),
  }),
  z.object({
    type: z.literal("chat"),
    platform: text,
    channel: z.string().optional(),
    messages: z.array(z.object({ author: text, text, at: text })).min(1),
    links: z.array(LinkSchema).default([]),
    attachments: z.array(AttachmentSchema).default([]),
  }),
  z.object({
    type: z.literal("mfa_prompt"),
    app: text,
    requestCount: z.number().int().positive(),
    location: text,
    device: text,
    at: text,
    note: z.string().optional(),
  }),
  z.object({
    type: z.literal("web_page"),
    url: text,
    title: text,
    description: paragraphs,
    /** Visual labels only. The player never renders input controls for these. */
    fieldLabels: z.array(text).default([]),
  }),
  z.object({
    type: z.literal("narrative"),
    title: text,
    text: paragraphs,
  }),
  z.object({
    type: z.literal("file_share"),
    resource: text,
    owner: text,
    sharedWith: z.array(text).min(1),
    sensitivity: text,
    details: paragraphs,
  }),
]);

export const InspectableKindSchema = z.enum(["sender", "link", "attachment", "header", "caller", "url", "request"]);

export const InspectableSchema = z.object({
  id,
  kind: InspectableKindSchema,
  /** Optional id of a link/attachment in the artifact this inspection relates to. */
  targetRef: id.optional(),
  label: text,
  reveals: text,
  cues: z.array(snake).default([]),
});

export type Condition =
  | { inspected: string }
  | { flag: string }
  | { selected: string }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ inspected: id }).strict(),
    z.object({ flag: snake }).strict(),
    z.object({ selected: id }).strict(),
    z.object({ all: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ any: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ not: ConditionSchema }).strict(),
  ]),
);

export const NextSchema = z.union([
  id,
  z.object({
    branches: z.array(z.object({ when: ConditionSchema, goto: id })).min(1),
    otherwise: id,
  }),
]);

export const ClassificationSchema = z.enum(["safe", "partially_safe", "unsafe", "neutral"]);

export const FeedbackSchema = z.object({
  whatHappened: text,
  why: text,
  signals: z.array(text).default([]),
  nextTime: text,
  reinforcedSkills: z.array(snake).default([]),
});

export const SkillEffectSchema = z.object({
  skill: snake,
  delta: z.number().int().refine((d) => d !== 0, "delta must be non-zero"),
});

export const OptionSchema = z.object({
  id,
  label: text,
  availableWhen: ConditionSchema.optional(),
  classification: ClassificationSchema,
  behaviors: z.array(snake).default([]),
  scoreDelta: z.number().int().default(0),
  skillEffects: z.array(SkillEffectSchema).default([]),
  setFlags: z.array(snake).default([]),
  next: NextSchema,
  feedback: FeedbackSchema.optional(),
});

export const DecisionNodeSchema = z.object({
  id,
  kind: z.literal("decision"),
  artifact: ArtifactSchema,
  prompt: text,
  cues: z.array(snake).default([]),
  inspectables: z.array(InspectableSchema).default([]),
  options: z.array(OptionSchema).min(1),
});

export const EndOutcomeSchema = z.enum(["secure", "contained", "compromised", "neutral"]);

export const EndNodeSchema = z.object({
  id,
  kind: z.literal("end"),
  outcome: EndOutcomeSchema,
  title: text,
  summary: text,
});

export const NodeSchema = z.discriminatedUnion("kind", [DecisionNodeSchema, EndNodeSchema]);

const level = z.number().int().min(1).max(5);

export const DifficultyProfileSchema = z.object({
  cueSubtlety: level,
  contextRealism: level,
  ambiguity: level,
  urgencyPressure: level,
  authorityPressure: level,
  socialPressure: level,
  technicalComplexity: level,
});

export const LearningObjectiveSchema = z.object({
  id,
  goal: text,
  objective: text,
  expectedOutcome: text,
});

export const ScenarioDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  key: ScenarioKeySchema,
  title: text,
  summary: text,
  domain: snake,
  audience: z.array(snake).min(1),
  estimatedMinutes: z.number().int().min(1).max(30),
  learningObjectives: z.array(LearningObjectiveSchema).min(1),
  targetSkills: z.array(snake).min(1),
  cues: z.array(snake).default([]),
  riskTags: z.array(snake).default([]),
  difficulty: DifficultyProfileSchema,
  context: z.object({ role: z.string().optional(), setting: text }),
  entryNodeId: id,
  nodes: z.array(NodeSchema).min(2),
  remediation: z.object({ trainingModuleIds: z.array(snake).default([]) }).default({ trainingModuleIds: [] }),
});

export type Link = z.infer<typeof LinkSchema>;
export type Attachment = z.infer<typeof AttachmentSchema>;
export type Artifact = z.infer<typeof ArtifactSchema>;
export type Inspectable = z.infer<typeof InspectableSchema>;
export type InspectableKind = z.infer<typeof InspectableKindSchema>;
export type Next = z.infer<typeof NextSchema>;
export type Classification = z.infer<typeof ClassificationSchema>;
export type Feedback = z.infer<typeof FeedbackSchema>;
export type SkillEffect = z.infer<typeof SkillEffectSchema>;
export type Option = z.infer<typeof OptionSchema>;
export type DecisionNode = z.infer<typeof DecisionNodeSchema>;
export type EndNode = z.infer<typeof EndNodeSchema>;
export type EndOutcome = z.infer<typeof EndOutcomeSchema>;
export type ScenarioNode = z.infer<typeof NodeSchema>;
export type DifficultyProfile = z.infer<typeof DifficultyProfileSchema>;
export type LearningObjective = z.infer<typeof LearningObjectiveSchema>;
export type ScenarioDefinition = z.infer<typeof ScenarioDefinitionSchema>;
/** Input shape (before Zod defaults are applied) — what authors write. */
export type ScenarioDefinitionInput = z.input<typeof ScenarioDefinitionSchema>;

export function parseScenarioDefinition(input: unknown): ScenarioDefinition {
  return ScenarioDefinitionSchema.parse(input);
}
