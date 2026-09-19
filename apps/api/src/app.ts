import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAdminRoutes } from "./admin/routes.js";
import { registerAuth } from "./auth/auth.js";
import { registerAuthoringRoutes } from "./authoring/routes.js";
import { registerErrorHandler } from "./http/errors.js";
import { registerLearnerRoutes } from "./learner/routes.js";
import { registerProgramRoutes } from "./program/routes.js";
import { registerReportingRoutes } from "./reporting/routes.js";
import type { Services } from "./services.js";
import { registerSessionRoutes } from "./sessions/routes.js";

const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// 'unsafe-inline' is required for style only: the app uses React inline style attributes.
// Scripts stay locked to same-origin bundles.
const WEB_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = [path.resolve(here, "../../web/dist"), path.resolve(here, "../../../web/dist")].find((dir) => existsSync(dir));

function resolveAsset(dist: string, url: string): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return null;
  }
  const relative = path.normalize(pathname).replace(/^[/\\]+/, "");
  if (!relative || relative === "index.html") return null;
  const absolute = path.join(dist, relative);
  if (!absolute.startsWith(dist + path.sep) || !existsSync(absolute) || !statSync(absolute).isFile()) return null;
  return path.relative(dist, absolute).split(path.sep).join("/");
}

export async function buildApp(services: Services): Promise<FastifyInstance> {
  const { config, pool } = services;
  const app = Fastify({
    logger: { level: config.logLevel, redact: ["req.headers.cookie", "req.headers['x-csrf-token']", "body.password"] },
    bodyLimit: 512 * 1024,
    // Only trust X-Forwarded-For when explicitly deployed behind a trusted proxy; otherwise clients
    // could spoof their IP and evade per-IP rate limits and audit attribution.
    trustProxy: config.trustProxy,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-origin" },
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: config.rateLimitPerMinute, timeWindow: "1 minute" });

  app.addHook("onRequest", async (request, reply) => {
    const isApi = request.url.startsWith("/api");
    reply.header("Content-Security-Policy", isApi ? API_CSP : WEB_CSP);
    if (isApi) reply.header("Cache-Control", "no-store");
    if (isApi && ["POST", "PUT", "PATCH"].includes(request.method)) {
      const type = request.headers["content-type"] ?? "";
      if (request.headers["content-length"] !== "0" && !type.startsWith("application/json")) {
        return reply.status(415).send({ error: { code: "unsupported_media_type", message: "Use application/json." } });
      }
    }
  });

  registerErrorHandler(app, config.env === "development");
  registerAuth(app, pool, config);

  app.get("/api/health", async () => {
    await pool.query("SELECT 1");
    return { status: "ok" };
  });

  registerLearnerRoutes(app, services);
  registerSessionRoutes(app, services);
  registerReportingRoutes(app, services);
  registerAuthoringRoutes(app, services);
  registerAdminRoutes(app, services);
  registerProgramRoutes(app, services);

  if (config.serveWeb) {
    if (!WEB_DIST) throw new Error("SERVE_WEB is enabled but apps/web/dist was not found. Run npm run build first.");
    const dist = WEB_DIST;
    await app.register(fastifyStatic, { root: dist, index: false, wildcard: false });
    app.get("/", async (_request, reply) => reply.type("text/html").sendFile("index.html"));
    app.get("/*", async (request, reply) => {
      if (request.url.startsWith("/api")) return reply.callNotFound();
      const asset = resolveAsset(dist, request.url);
      // Anything that is not an existing file inside dist falls back to the SPA entry point.
      return asset ? reply.sendFile(asset) : reply.type("text/html").sendFile("index.html");
    });
  }

  return app;
}
