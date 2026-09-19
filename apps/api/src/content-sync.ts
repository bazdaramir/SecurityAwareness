import { defaultScoringConfig, scenarioDocuments, trainingModules } from "@awareness/content";
import { deriveScenarioMetadata, parseScenarioDefinition, validateScenario } from "@awareness/domain";
import { hashDefinition, insertVersion, logStatus } from "./authoring/routes.js";
import type { Catalog } from "./catalog/catalog.js";
import { many, maybeOne, withTransaction, type Pool } from "./db/db.js";

/**
 * Imports the shipped content library: scoring config, training modules and scenarios.
 * Idempotent. A changed shipped scenario becomes a NEW published version; old versions are retired,
 * never mutated (reference §23).
 */
export async function syncContent(pool: Pool, catalog: Catalog, log: (m: string) => void = () => undefined): Promise<void> {
  await pool.query(
    `INSERT INTO org_settings (id, org_name) VALUES (1, 'Halvorsen Freight') ON CONFLICT (id) DO NOTHING`,
  );

  const existingConfig = await maybeOne<{ version: number }>(pool, "SELECT version FROM scoring_configs WHERE version = $1", [defaultScoringConfig.version]);
  if (!existingConfig) {
    await withTransaction(pool, async (db) => {
      await db.query("UPDATE scoring_configs SET active = false WHERE active");
      await db.query("INSERT INTO scoring_configs (version, config, active) VALUES ($1, $2, true)", [defaultScoringConfig.version, JSON.stringify(defaultScoringConfig)]);
    });
    log(`scoring config v${defaultScoringConfig.version} activated`);
  }
  catalog.invalidateConfig();

  for (const module of trainingModules) {
    await pool.query(
      `INSERT INTO training_modules (id, title, skills, cues, definition) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, skills = EXCLUDED.skills, cues = EXCLUDED.cues, definition = EXCLUDED.definition, updated_at = now()`,
      [module.id, module.title, module.skills, module.cues, JSON.stringify(module)],
    );
  }

  const context = { taxonomy: catalog.taxonomy, trainingModuleIds: new Set(catalog.trainingModules.keys()), maxAbsDelta: defaultScoringConfig.skillModel.maxAbsDelta };
  for (const document of scenarioDocuments) {
    const validation = validateScenario(document, context);
    if (!validation.valid) throw new Error(`Shipped scenario failed validation: ${JSON.stringify(validation.errors)}`);
    const definition = parseScenarioDefinition(document);
    const hash = hashDefinition(document);
    await withTransaction(pool, async (db) => {
      let scenario = await maybeOne<{ id: string }>(db, "SELECT id FROM scenarios WHERE key = $1 FOR UPDATE", [definition.key]);
      if (!scenario) {
        scenario = await maybeOne<{ id: string }>(db, "INSERT INTO scenarios (key, domain_id) VALUES ($1, $2) RETURNING id", [definition.key, definition.domain]);
      }
      const versions = await many<{ id: string; version: number; status: string; definition_hash: string }>(
        db,
        "SELECT id, version, status, definition_hash FROM scenario_versions WHERE scenario_id = $1 ORDER BY version",
        [scenario!.id],
      );
      if (versions.some((v) => v.definition_hash === hash)) return;
      const nextVersion = (versions.at(-1)?.version ?? 0) + 1;
      const versionId = await insertVersion(db, scenario!.id, nextVersion, definition, document, null);
      const published = versions.find((v) => v.status === "published");
      if (published) {
        await db.query("UPDATE scenario_versions SET status = 'retired', retired_at = now() WHERE id = $1", [published.id]);
        await logStatus(db, published.id, "published", "retired", null, "Superseded by content library update");
      }
      // Shipped content is reviewed in the repository (pull request review + content tests), then imported as published.
      for (const [from, to] of [["draft", "in_review"], ["in_review", "approved"], ["approved", "published"]] as const) {
        await db.query(`UPDATE scenario_versions SET status = $2${to === "published" ? ", published_at = now()" : ""} WHERE id = $1`, [versionId, to]);
        await logStatus(db, versionId, from, to, null, "Imported from the reviewed content library");
      }
      log(`${definition.key} v${nextVersion} published (${deriveScenarioMetadata(definition).challengeLevel}/5)`);
    });
  }
}
