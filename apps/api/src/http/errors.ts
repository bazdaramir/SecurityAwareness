import type { FastifyError, FastifyInstance } from "fastify";
import { EngineError } from "@awareness/domain";
import { z, type ZodType } from "zod";

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, "bad_request", message, details);
export const unauthorized = (message = "Authentication required.") => new AppError(401, "unauthorized", message);
export const forbidden = (message = "You do not have permission to perform this action.") => new AppError(403, "forbidden", message);
export const notFound = (what = "Resource") => new AppError(404, "not_found", `${what} not found.`);
export const conflict = (message: string, details?: unknown) => new AppError(409, "conflict", message, details);

/** Validates untrusted input; failures become 400 responses with field-level details. */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw badRequest(
      "Invalid request.",
      result.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })),
    );
  }
  return result.data;
}

export const uuidParam = z.object({ id: z.string().uuid() });

export function registerErrorHandler(app: FastifyInstance, exposeInternals: boolean): void {
  app.setErrorHandler((error: FastifyError | AppError | EngineError | Error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message, details: error.details } });
    }
    if (error instanceof EngineError) {
      return reply.status(409).send({ error: { code: error.code, message: error.message } });
    }
    const fastifyError = error as FastifyError;
    if (fastifyError.statusCode === 429) {
      return reply.status(429).send({ error: { code: "rate_limited", message: "Too many requests. Please wait and try again." } });
    }
    if (fastifyError.statusCode && fastifyError.statusCode < 500) {
      return reply.status(fastifyError.statusCode).send({ error: { code: fastifyError.code ?? "bad_request", message: fastifyError.message } });
    }
    request.log.error({ err: error }, "unhandled error");
    return reply.status(500).send({
      error: { code: "internal_error", message: "Something went wrong.", ...(exposeInternals ? { details: String(error.stack ?? error) } : {}) },
    });
  });
  app.setNotFoundHandler((_request, reply) => reply.status(404).send({ error: { code: "not_found", message: "Route not found." } }));
}
