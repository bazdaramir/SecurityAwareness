import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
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

export async function buildApp(services: Services): Promise<FastifyInstance> {
  const { config, pool } = services;
  const app = Fastify({
    logger: { level: config.logLevel, redact: ["req.headers.cookie", "req.headers['x-csrf-token']", "body.password"] },
    bodyLimit: 512 * 1024,
    trustProxy: config.env === "production",
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-origin" },
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute" });

  // JSON API only: reject other content types on bodies (also forces CORS preflight for cross-site attempts).
  app.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (["POST", "PUT", "PATCH"].includes(request.method)) {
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

  return app;
}
