import { FastifyInstance } from "fastify";
import {
  addFavorite,
  listFavorites,
  removeFavorite,
} from "../../core/services/favoriteService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function favoriteRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    return { favorites: listFavorites(uid(req)) };
  });

  app.post("/", async (req, rep) => {
    try {
      const body = req.body as { trackId?: unknown } | undefined;
      return rep.code(201).send(addFavorite(uid(req), body?.trackId));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:trackId", async (req, rep) => {
    try {
      const { trackId } = req.params as { trackId: string };
      removeFavorite(uid(req), trackId);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
