import { Catalog } from "./catalog/catalog.js";
import type { AppConfig } from "./config.js";
import type { Pool } from "./db/db.js";
import { Projector } from "./projection/projector.js";
import { RecommendationService } from "./recommendations/service.js";
import { SessionService } from "./sessions/service.js";

export interface Services {
  config: AppConfig;
  pool: Pool;
  catalog: Catalog;
  projector: Projector;
  sessions: SessionService;
  recommendations: RecommendationService;
  /** Injectable clock: deterministic tests and back-dated demo history use the same code paths. */
  clock: () => Date;
}

export function createServices(config: AppConfig, pool: Pool, clock: () => Date = () => new Date()): Services {
  const catalog = new Catalog(pool);
  const projector = new Projector(catalog);
  return {
    config,
    pool,
    catalog,
    projector,
    sessions: new SessionService(pool, catalog, projector),
    recommendations: new RecommendationService(pool, catalog, projector),
    clock,
  };
}
