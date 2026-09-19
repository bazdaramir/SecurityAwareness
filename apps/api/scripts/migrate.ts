import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const applied = await migrate(pool, (m) => console.log(m));
  console.log(applied.length ? `Applied ${applied.length} migration(s).` : "Database is up to date.");
} finally {
  await pool.end();
}
