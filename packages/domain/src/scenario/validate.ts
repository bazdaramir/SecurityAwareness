import type { TaxonomyIndex } from "../taxonomy/taxonomy.js";
import { conditionRefs, findCycle, nextTargets, nodeMap, optionConditions, reachableNodeIds } from "./graph.js";
import { ScenarioDefinitionSchema, type Artifact, type ScenarioDefinition } from "./schema.js";

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  severity: IssueSeverity;
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  definition: ScenarioDefinition | null;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface ValidationContext {
  taxonomy: TaxonomyIndex;
  /** Known micro-training module ids; when omitted, remediation references are not checked. */
  trainingModuleIds?: ReadonlySet<string>;
  maxAbsDelta: number;
}

const MAX_PARAGRAPH_CHARS = 700;

/**
 * Structural (Zod) + semantic validation. Errors block submission for review and publishing;
 * warnings are shown to authors and reviewers but do not block.
 */
export function validateScenario(input: unknown, context: ValidationContext): ValidationResult {
  const parsed = ScenarioDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      definition: null,
      errors: parsed.error.issues.map((issue) => ({
        severity: "error",
        code: "schema",
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
      warnings: [],
    };
  }

  const definition = parsed.data;
  const issues: ValidationIssue[] = [];
  const error = (code: string, path: string, message: string) => issues.push({ severity: "error", code, path, message });
  const warn = (code: string, path: string, message: string) => issues.push({ severity: "warning", code, path, message });
  const { taxonomy } = context;

  // --- taxonomy references -------------------------------------------------------------------
  if (!taxonomy.domains.has(definition.domain)) error("unknown_domain", "domain", `Unknown domain '${definition.domain}'.`);
  definition.audience.forEach((segment, i) => {
    if (!taxonomy.audienceSegments.has(segment)) error("unknown_audience", `audience.${i}`, `Unknown audience segment '${segment}'.`);
  });
  definition.targetSkills.forEach((skill, i) => {
    if (!taxonomy.skills.has(skill)) error("unknown_skill", `targetSkills.${i}`, `Unknown skill '${skill}'.`);
  });
  definition.cues.forEach((cue, i) => {
    if (!taxonomy.cues.has(cue)) error("unknown_cue", `cues.${i}`, `Unknown cue '${cue}'.`);
  });
  if (context.trainingModuleIds) {
    definition.remediation.trainingModuleIds.forEach((moduleId, i) => {
      if (!context.trainingModuleIds!.has(moduleId)) {
        error("unknown_training_module", `remediation.trainingModuleIds.${i}`, `Unknown training module '${moduleId}'.`);
      }
    });
  }
  checkUnique(definition.learningObjectives.map((o) => o.id), "learningObjectives", "learning objective", error);
  checkUnique(definition.targetSkills, "targetSkills", "target skill", error);

  // --- graph ---------------------------------------------------------------------------------
  const nodes = nodeMap(definition);
  checkUnique(definition.nodes.map((n) => n.id), "nodes", "node", error);
  const entry = nodes.get(definition.entryNodeId);
  if (!entry) error("missing_entry", "entryNodeId", `Entry node '${definition.entryNodeId}' does not exist.`);
  else if (entry.kind !== "decision") error("entry_not_decision", "entryNodeId", "The entry node must be a decision node.");

  if (!definition.nodes.some((n) => n.kind === "end")) error("no_end_node", "nodes", "A scenario needs at least one end node.");

  const declaredCues = new Set(definition.cues);
  const usedCues = new Set<string>();
  const affectedSkills = new Set<string>();
  const allOptionIds = new Set<string>();
  const settableFlags = new Set<string>();
  const allInspectableIds = new Set<string>();

  definition.nodes.forEach((node) => {
    if (node.kind !== "decision") return;
    node.inspectables.forEach((inspectable) => allInspectableIds.add(inspectable.id));
    node.options.forEach((option) => {
      allOptionIds.add(option.id);
      option.setFlags.forEach((flag) => settableFlags.add(flag));
    });
  });

  definition.nodes.forEach((node, nodeIndex) => {
    if (node.kind !== "decision") return;
    const base = `nodes.${nodeIndex}`;

    node.cues.forEach((cue, i) => {
      usedCues.add(cue);
      if (!declaredCues.has(cue)) error("undeclared_cue", `${base}.cues.${i}`, `Cue '${cue}' is used on node '${node.id}' but not declared in scenario cues.`);
    });

    checkUnique(node.options.map((o) => o.id), `${base}.options`, "option", error);
    checkUnique(node.inspectables.map((x) => x.id), `${base}.inspectables`, "inspectable", error);

    const artifactRefs = artifactReferenceIds(node.artifact);
    node.inspectables.forEach((inspectable, i) => {
      if (inspectable.targetRef && !artifactRefs.has(inspectable.targetRef)) {
        error("unknown_inspectable_target", `${base}.inspectables.${i}.targetRef`, `Inspectable '${inspectable.id}' refers to '${inspectable.targetRef}', which is not a link or attachment on this node.`);
      }
      inspectable.cues.forEach((cue) => {
        usedCues.add(cue);
        if (!declaredCues.has(cue)) error("undeclared_cue", `${base}.inspectables.${i}.cues`, `Cue '${cue}' is not declared in scenario cues.`);
      });
    });

    if (node.artifact.type === "email" || node.artifact.type === "narrative" || node.artifact.type === "web_page" || node.artifact.type === "file_share") {
      const body = node.artifact.type === "email" ? node.artifact.body : node.artifact.type === "narrative" ? node.artifact.text : node.artifact.type === "web_page" ? node.artifact.description : node.artifact.details;
      if (body.some((p) => p.length > MAX_PARAGRAPH_CHARS)) {
        warn("long_text", `${base}.artifact`, `A paragraph exceeds ${MAX_PARAGRAPH_CHARS} characters. Keep interactions concise.`);
      }
    }

    const nonNeutral = node.options.filter((o) => o.classification !== "neutral");
    if (node.options.length === 1 && node.options[0]!.classification !== "neutral") {
      error("single_option_must_be_neutral", `${base}.options`, `Node '${node.id}' has a single option, which must be a neutral 'continue' step.`);
    }
    if (nonNeutral.length > 0 && !nonNeutral.some((o) => o.classification === "safe")) {
      warn("no_safe_option", `${base}.options`, `Decision node '${node.id}' has no option classified as safe.`);
    }

    node.options.forEach((option, optionIndex) => {
      const path = `${base}.options.${optionIndex}`;
      for (const target of nextTargets(option.next)) {
        if (!nodes.has(target)) error("unknown_next_node", `${path}.next`, `Option '${option.id}' leads to unknown node '${target}'.`);
        if (target === node.id) error("self_loop", `${path}.next`, `Option '${option.id}' leads back to its own node.`);
      }
      option.behaviors.forEach((behavior, i) => {
        if (!taxonomy.behaviors.has(behavior)) error("unknown_behavior", `${path}.behaviors.${i}`, `Unknown behavior '${behavior}'.`);
      });
      option.skillEffects.forEach((effect, i) => {
        affectedSkills.add(effect.skill);
        if (!taxonomy.skills.has(effect.skill)) error("unknown_skill", `${path}.skillEffects.${i}.skill`, `Unknown skill '${effect.skill}'.`);
        else if (!definition.targetSkills.includes(effect.skill)) {
          error("skill_not_targeted", `${path}.skillEffects.${i}.skill`, `Skill '${effect.skill}' is affected but not listed in targetSkills.`);
        }
        if (Math.abs(effect.delta) > context.maxAbsDelta) {
          error("delta_out_of_range", `${path}.skillEffects.${i}.delta`, `Skill delta ${effect.delta} exceeds the configured maximum of ±${context.maxAbsDelta}.`);
        }
      });
      checkUnique(option.skillEffects.map((e) => e.skill), `${path}.skillEffects`, "skill effect", error);
      if (option.classification !== "neutral" && !option.feedback) {
        error("missing_feedback", `${path}.feedback`, `Option '${option.id}' is classified '${option.classification}' and must include feedback.`);
      }
      if (option.classification === "neutral" && option.skillEffects.length > 0) {
        error("neutral_with_effects", `${path}.skillEffects`, `Neutral option '${option.id}' must not change skill state.`);
      }
      const polarityConflict = option.skillEffects.some((e) =>
        option.classification === "safe" ? e.delta < 0 : option.classification === "unsafe" ? e.delta > 0 : false,
      );
      if (polarityConflict) {
        warn("effect_polarity", `${path}.skillEffects`, `Option '${option.id}' has skill effects that contradict its '${option.classification}' classification.`);
      }
      option.feedback?.reinforcedSkills.forEach((skill, i) => {
        if (!taxonomy.skills.has(skill)) error("unknown_skill", `${path}.feedback.reinforcedSkills.${i}`, `Unknown skill '${skill}'.`);
      });
      for (const condition of optionConditions(option)) {
        const refs = conditionRefs(condition);
        refs.inspected.forEach((ref) => {
          if (!allInspectableIds.has(ref)) error("unknown_condition_ref", path, `Condition refers to unknown inspectable '${ref}'.`);
        });
        refs.selected.forEach((ref) => {
          if (!allOptionIds.has(ref)) error("unknown_condition_ref", path, `Condition refers to unknown option '${ref}'.`);
        });
        refs.flags.forEach((ref) => {
          if (!settableFlags.has(ref)) error("unknown_condition_ref", path, `Condition refers to flag '${ref}', which no option sets.`);
        });
      }
    });

    if (node.options.every((o) => o.availableWhen !== undefined)) {
      error("no_unconditional_option", `${base}.options`, `Node '${node.id}' must have at least one option that is always available.`);
    }
  });

  // Only continue with graph-wide checks when references resolve.
  if (entry && !issues.some((i) => i.code === "unknown_next_node")) {
    const cycle = findCycle(definition);
    if (cycle) error("cycle", "nodes", `Scenario graph contains a cycle: ${cycle.join(" → ")}. V1 scenarios must be acyclic.`);
    const reachable = reachableNodeIds(definition);
    definition.nodes.forEach((node, i) => {
      if (!reachable.has(node.id)) error("unreachable_node", `nodes.${i}`, `Node '${node.id}' is not reachable from the entry node.`);
    });
  }

  definition.cues.forEach((cue, i) => {
    if (!usedCues.has(cue)) warn("unused_cue", `cues.${i}`, `Cue '${cue}' is declared but never present on a node or inspectable.`);
  });
  definition.targetSkills.forEach((skill, i) => {
    if (!affectedSkills.has(skill)) warn("untested_skill", `targetSkills.${i}`, `Target skill '${skill}' is never affected by any option.`);
  });

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { valid: errors.length === 0, definition, errors, warnings };
}

function checkUnique(ids: string[], path: string, label: string, error: (code: string, path: string, message: string) => void) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) error("duplicate_id", path, `Duplicate ${label} id '${id}'.`);
    seen.add(id);
  }
}

function artifactReferenceIds(artifact: Artifact): Set<string> {
  const ids = new Set<string>();
  if ("links" in artifact) artifact.links.forEach((l) => ids.add(l.id));
  if ("attachments" in artifact) artifact.attachments.forEach((a) => ids.add(a.id));
  return ids;
}
