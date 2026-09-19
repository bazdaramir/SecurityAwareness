import { challengeLevel, deriveScenarioMetadata, validateScenario } from "@awareness/domain";
import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scenarioDocuments, scenarios, taxonomy, taxonomyIndex, trainingModules } from "../src/index.js";

const trainingIds = new Set(trainingModules.map((m) => m.id));
const context = { taxonomy: taxonomyIndex, trainingModuleIds: trainingIds, maxAbsDelta: defaultScoringConfig.skillModel.maxAbsDelta };

describe("shipped scenario library", () => {
  it.each(scenarioDocuments.map((doc) => [(doc as { key: string }).key, doc]))("%s passes validation with no errors or warnings", (_key, doc) => {
    const result = validateScenario(doc, context);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("uses unique scenario keys", () => {
    const keys = scenarios.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers every awareness domain", () => {
    const domains = new Set(scenarios.map((s) => s.domain));
    for (const domain of taxonomy.domains) expect(domains, `no scenario for ${domain.id}`).toContain(domain.id);
  });

  it("exercises every skill in the taxonomy", () => {
    const skills = new Set(scenarios.flatMap((s) => s.targetSkills));
    for (const skill of taxonomy.skills) expect(skills, `no scenario targets ${skill.id}`).toContain(skill.id);
  });

  it("spans a range of challenge levels", () => {
    const levels = new Set(scenarios.map((s) => challengeLevel(s.difficulty)));
    expect(levels.size).toBeGreaterThanOrEqual(3);
  });

  it("offers every scenario to all users unless it is role-specific by design", () => {
    for (const s of scenarios) expect(deriveScenarioMetadata(s).audience.length).toBeGreaterThan(0);
  });

  it("uses only fictional organization domains in email artifacts (NIST SP 800-50r1 §2.7.2)", () => {
    const allowed = /(halvorsen|aldercrest|brightline|corvel|parcelswift|privatemail-hub|portal-login|secure-docs|payroll-verify|delivery-fee|hf-it-support|nordvault|tallis|example)/i;
    for (const s of scenarios) {
      for (const node of s.nodes) {
        if (node.kind === "decision" && node.artifact.type === "email") {
          expect(node.artifact.from.address, `${s.key}/${node.id}`).toMatch(allowed);
        }
      }
    }
  });
});

describe("training modules", () => {
  it("reference only known skills and cues", () => {
    for (const module of trainingModules) {
      module.skills.forEach((skill) => expect(taxonomyIndex.skills.has(skill), `${module.id}: ${skill}`).toBe(true));
      module.cues.forEach((cue) => expect(taxonomyIndex.cues.has(cue), `${module.id}: ${cue}`).toBe(true));
    }
  });

  it("are all used as remediation by at least one scenario", () => {
    const used = new Set(scenarios.flatMap((s) => s.remediation.trainingModuleIds));
    for (const module of trainingModules) expect(used, `${module.id} unused`).toContain(module.id);
  });
});
