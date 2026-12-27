import type Database from "better-sqlite3";
import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  getDebugMockRetrospective,
  getRetrospectiveSnapshot,
  listAvailableRetrospectives,
  markRetrospectiveSeen,
} from "../../core/services/retrospectiveQueryService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function retrospectiveRoutes(
  fastify: FastifyInstance,
  opts: { db?: Database.Database },
) {
  fastify.get("/available", async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      return reply.send(
        listAvailableRetrospectives((req as any).userId, { db: opts.db }),
      );
    } catch (err) {
      return handleRouteError(reply, err);
    }
  });

  fastify.get(
    "/debug-mock",
    async (
      req: FastifyRequest<{ Querystring: { type?: string } }>,
      reply: FastifyReply,
    ) => {
      try {
        return reply.send(
          await getDebugMockRetrospective(req.query.type, { db: opts.db }),
        );
      } catch (err) {
        return handleRouteError(reply, err);
      }
    },
  );

  fastify.get(
    "/:periodType/:periodKey",
    async (
      req: FastifyRequest<{
        Params: { periodType: string; periodKey: string };
      }>,
      reply: FastifyReply,
    ) => {
      try {
        return reply.send(
          getRetrospectiveSnapshot(
            (req as any).userId,
            req.params.periodType,
            req.params.periodKey,
            opts.db,
          ),
        );
      } catch (err) {
        return handleRouteError(reply, err);
      }
    },
  );

  fastify.post(
    "/:periodType/:periodKey/seen",
    async (
      req: FastifyRequest<{
        Params: { periodType: string; periodKey: string };
      }>,
      reply: FastifyReply,
    ) => {
      try {
        return reply.send(
          markRetrospectiveSeen(
            (req as any).userId,
            req.params.periodType,
            req.params.periodKey,
            opts.db,
          ),
        );
      } catch (err) {
        return handleRouteError(reply, err);
      }
    },
  );
}
