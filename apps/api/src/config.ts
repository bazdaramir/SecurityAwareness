import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("127.0.0.1"),
  DATABASE_URL: z.string().url(),
  TEST_DATABASE_URL: z.string().url().optional(),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SERVE_WEB: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type AppConfig = {
  env: "development" | "test" | "production";
  port: number;
  host: string;
  databaseUrl: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  serveWeb: boolean;
  webOrigin: string;
  logLevel: string;
  session: { idleTimeoutMinutes: number; absoluteTimeoutHours: number };
  login: { maxFailures: number; lockMinutes: number; rateLimitPerMinute: number };
  rateLimitPerMinute: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production" && !e.COOKIE_SECURE) {
    throw new Error("COOKIE_SECURE must be true in production (serve over HTTPS).");
  }
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.NODE_ENV === "test" && e.TEST_DATABASE_URL ? e.TEST_DATABASE_URL : e.DATABASE_URL,
    cookieSecure: e.COOKIE_SECURE,
    trustProxy: e.TRUST_PROXY,
    serveWeb: e.SERVE_WEB,
    webOrigin: e.WEB_ORIGIN,
    logLevel: e.NODE_ENV === "test" ? "silent" : e.LOG_LEVEL,
    // PRODUCT/ENGINEERING DECISIONS (docs/ARCHITECTURE.md §L)
    session: { idleTimeoutMinutes: 30, absoluteTimeoutHours: 12 },
    login: { maxFailures: 5, lockMinutes: 15, rateLimitPerMinute: e.LOGIN_RATE_LIMIT_PER_MINUTE },
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
  };
}
