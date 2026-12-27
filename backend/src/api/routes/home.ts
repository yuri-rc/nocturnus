import { FastifyInstance } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  getDiscover,
  getFrequentlyPlayed,
  getRecentlyPlayed,
  recordPlay,
  recordPlayBatch,
} from "../../core/services/homeService.js";

export async function homeRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.post("/record", async (req, rep) => {
    try {
      return rep.code(201).send(recordPlay(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/record/batch", async (req, rep) => {
    try {
      return rep.code(200).send(recordPlayBatch(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/recently-played", async (req) => {
    return getRecentlyPlayed(uid(req));
  });

  app.get("/frequently-played", async (req) => {
    return getFrequentlyPlayed(uid(req));
  });

  app.get("/discover", async () => {
    return getDiscover();
  });
}
