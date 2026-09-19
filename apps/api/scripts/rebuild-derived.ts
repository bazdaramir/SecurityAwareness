import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/db.js";
import { rebuildDerived } from "../src/projection/rebuild.js";
import { createServices } from "../src/services.js";

/**
 * Drops and recomputes every derived table from raw session events, immutable scenario versions and the
 * active scoring configuration (docs/ARCHITECTURE.md §A.4.3). Run after changing the scoring config.
 */
const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const services = createServices(config, pool);
  const started = Date.now();
  const result = await rebuildDerived(services, (m) => console.log(m));
  console.log(`Rebuilt ${result.sessions} sessions for ${result.users} users in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
} finally {
  await pool.end();
}
