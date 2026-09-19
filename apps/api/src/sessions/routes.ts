import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { requirePermission, SESSION_COOKIE } from "../auth/auth.js";
import { sha256 } from "../auth/crypto.js";
import { parseInput, uuidParam } from "../http/errors.js";
import type { Services } from "../services.js";

const StartBody = z.union([
  z.object({ recommendationId: z.string().uuid() }).strict(),
  z.object({ scenarioKey: z.string().regex(/^[A-Z]{2,6}-\d{3}$/), campaignId: z.string().uuid().optional() }).strict(),
]);

const CommandBody = z.object({
  expectedSeq: z.number().int().min(0),
  command: z.discriminatedUnion("type", [
    z.object({ type: z.literal("inspect"), inspectableId: z.string().min(1).max(100) }),
    z.object({ type: z.literal("select_option"), optionId: z.string().min(1).max(100) }),
    z.object({ type: z.literal("continue") }),
    z.object({ type: z.literal("abandon") }),
  ]),
});

export function registerSessionRoutes(app: FastifyInstance, services: Services): void {
  const { sessions, clock } = services;

  app.post("/api/sessions", async (request, reply) => {
    const auth = requirePermission(request, "practice:self");
    const body = parseInput(StartBody, request.body);
    const result = await sessions.start(
      { id: auth.user.id, departmentId: auth.user.departmentId, jobRole: auth.user.jobRole, audienceSegments: auth.user.audienceSegments },
      body,
      clock(),
    );
    return reply.status(result.resumed ? 200 : 201).send(result);
  });

  app.get("/api/sessions/:id", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { id } = parseInput(uuidParam, request.params);
    return { sessionId: id, view: await sessions.getView(id, auth.user.id) };
  });

  // Keyed per signed-in session, not per IP: behind a shared corporate NAT a per-IP bucket would
  // throttle every learner at once. The global per-IP limit still applies to all traffic.
  const perSession = (request: FastifyRequest) => {
    const token = request.cookies[SESSION_COOKIE];
    return token ? `session:${sha256(token).toString("hex")}` : `ip:${request.ip}`;
  };
  app.post("/api/sessions/:id/commands", { config: { rateLimit: { max: 120, timeWindow: "1 minute", keyGenerator: perSession } } }, async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { id } = parseInput(uuidParam, request.params);
    const { expectedSeq, command } = parseInput(CommandBody, request.body);
    return { sessionId: id, view: await sessions.command(id, auth.user.id, expectedSeq, command, clock()) };
  });

  app.get("/api/sessions/:id/debrief", async (request) => {
    const auth = requirePermission(request, "practice:self");
    const { id } = parseInput(uuidParam, request.params);
    return sessions.debrief(id, auth.user.id);
  });
}
