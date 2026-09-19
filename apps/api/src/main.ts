import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/db.js";
import { createServices } from "./services.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = await buildApp(createServices(config, pool));

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ port: config.port, host: config.host });
