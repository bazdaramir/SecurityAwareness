import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { withTransaction } from "./db.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// Works both from source (src/db) and from the bundled server (dist).
const MIGRATIONS_DIR = [path.resolve(here, "../../migrations"), path.resolve(here, "../migrations")].find((dir) => existsSync(dir)) ?? path.resolve(here, "../../migrations");

/** Applies pending SQL migrations in filename order, each in its own transaction. */
export async function migrate(pool: pg.Pool, log: (message: string) => void = () => undefined): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied = new Set((await pool.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    await withTransaction(pool, async (client) => {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    });
    log(`applied ${file}`);
    newlyApplied.push(file);
  }
  return newlyApplied;
}
