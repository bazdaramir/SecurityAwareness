import {
  behaviorRoles,
  HIGH_AMBIGUITY_CONTEXT,
  parseScenarioDefinition,
  recoveryCoverage,
  type BehaviorRoles,
  parseScoringConfig,
  type CandidateScenario,
  type DifficultyProfile,
  type EngineContext,
  type ScenarioDefinition,
  type ScenarioMetadata,
  type ScoringConfig,
  type TaxonomyIndex,
  type TrainingModule,
} from "@awareness/domain";
import { behaviorSignals, taxonomyIndex, trainingModules } from "@awareness/content";
import { many, maybeOne, type Pool, type Queryable } from "../db/db.js";
import { notFound } from "../http/errors.js";

export type ScenarioStatus = "draft" | "in_review" | "approved" | "published" | "retired";

export interface ScenarioVersionRecord {
  id: string;
  scenarioId: string;
  key: string;
  version: number;
  status: ScenarioStatus;
  definition: ScenarioDefinition;
  metadata: ScenarioMetadata;
}

interface VersionRow {
  id: string;
  scenario_id: string;
  key: string;
  version: number;
  status: ScenarioStatus;
  definition: unknown;
  title: string;
  domain_id: string;
  audience: string[];
  target_skills: string[];
  cues: string[];
  difficulty: DifficultyProfile;
  challenge_level: number;
  decision_points: number;
  measurable_behaviors: string[];
}

const VERSION_COLUMNS = `v.id, v.scenario_id, s.key, v.version, v.status, v.definition, v.title, v.domain_id, v.audience,
  v.target_skills, v.cues, v.difficulty, v.challenge_level, v.decision_points, v.measurable_behaviors`;

/**
 * Read access to taxonomy, configuration and scenario versions.
 * Non-draft versions are immutable (DB trigger), so their parsed definitions are safely cached.
 */
export class Catalog {
  readonly taxonomy: TaxonomyIndex = taxonomyIndex;
  readonly behaviorSignals = behaviorSignals(taxonomyIndex);
  readonly roles: BehaviorRoles = behaviorRoles(taxonomyIndex);
  readonly trainingModules: ReadonlyMap<string, TrainingModule> = new Map(trainingModules.map((m) => [m.id, m]));
  private readonly versionCache = new Map<string, ScenarioVersionRecord>();
  private configCache: ScoringConfig | null = null;

  constructor(private readonly pool: Pool) {}

  async activeConfig(db: Queryable = this.pool): Promise<ScoringConfig> {
    if (this.configCache) return this.configCache;
    const row = await maybeOne<{ config: unknown }>(db, "SELECT config FROM scoring_configs WHERE active");
    if (!row) throw new Error("No active scoring configuration. Run the seed script.");
    this.configCache = parseScoringConfig(row.config);
    return this.configCache;
  }

  invalidateConfig(): void {
    this.configCache = null;
  }

  engineContext(definition: ScenarioDefinition): EngineContext {
    return { definition, behaviorSignals: this.behaviorSignals };
  }

  async getVersion(id: string, db: Queryable = this.pool): Promise<ScenarioVersionRecord> {
    const cached = this.versionCache.get(id);
    if (cached) return cached;
    const row = await maybeOne<VersionRow>(db, `SELECT ${VERSION_COLUMNS} FROM scenario_versions v JOIN scenarios s ON s.id = v.scenario_id WHERE v.id = $1`, [id]);
    if (!row) throw notFound("Scenario version");
    const record = toRecord(row);
    if (record.status !== "draft") this.versionCache.set(id, record);
    return record;
  }

  async publishedVersions(db: Queryable = this.pool): Promise<ScenarioVersionRecord[]> {
    const rows = await many<VersionRow>(
      db,
      `SELECT ${VERSION_COLUMNS} FROM scenario_versions v JOIN scenarios s ON s.id = v.scenario_id WHERE v.status = 'published' ORDER BY s.key`,
    );
    return rows.map((row) => {
      const cached = this.versionCache.get(row.id);
      if (cached) return cached;
      const record = toRecord(row);
      this.versionCache.set(row.id, record);
      return record;
    });
  }

  async publishedVersionByKey(key: string, db: Queryable = this.pool): Promise<ScenarioVersionRecord> {
    const version = (await this.publishedVersions(db)).find((v) => v.key === key);
    if (!version) throw notFound("Published scenario");
    return version;
  }

  async candidates(db: Queryable = this.pool): Promise<CandidateScenario[]> {
    return (await this.publishedVersions(db)).map((v) => ({
      scenarioVersionId: v.id,
      metadata: v.metadata,
      recoveryCoverage: recoveryCoverage(v.definition, this.roles).share,
    }));
  }

  skillName(id: string): string {
    return this.taxonomy.skills.get(id)?.name ?? id;
  }

  cueName(id: string): string {
    if (id === HIGH_AMBIGUITY_CONTEXT) return "High ambiguity";
    return this.taxonomy.cues.get(id)?.name ?? id;
  }
}

function toRecord(row: VersionRow): ScenarioVersionRecord {
  const definition = parseScenarioDefinition(row.definition);
  return {
    id: row.id,
    scenarioId: row.scenario_id,
    key: row.key,
    version: row.version,
    status: row.status,
    definition,
    metadata: {
      key: row.key,
      title: row.title,
      domain: row.domain_id,
      audience: row.audience,
      targetSkills: row.target_skills,
      cues: row.cues,
      difficulty: row.difficulty,
      challengeLevel: row.challenge_level,
      decisionPoints: row.decision_points,
      measurableBehaviors: row.measurable_behaviors,
      estimatedMinutes: definition.estimatedMinutes,
    },
  };
}
