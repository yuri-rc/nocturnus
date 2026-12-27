import { FastifyInstance } from "fastify";
import {
  getUserPlayStats,
  listUserPlays,
  recordPlay,
  recordPlaysBatch,
} from "../../core/services/playService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function playRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    return listUserPlays(uid(req), (req.query as any) || {});
  });

  app.post("/", async (req, rep) => {
    try {
      const result = recordPlay(uid(req), req.body);
      return rep.code(result.statusCode).send(result.body);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/batch", async (req, rep) => {
    try {
      return rep.code(200).send(recordPlaysBatch(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/stats", async (req) => {
    return getUserPlayStats(uid(req));
  });
}
