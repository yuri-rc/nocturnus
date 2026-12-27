import type { FastifyReply } from "fastify";
import { DomainError } from "../../core/errors/domainErrors.js";

export function handleRouteError(reply: FastifyReply, err: unknown) {
  if (err instanceof DomainError) {
    return reply
      .code(err.statusCode)
      .send(err.payload ?? { error: err.message });
  }
  throw err;
}
