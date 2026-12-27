import { FastifyInstance } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  followArtist,
  getArtistAlbums,
  getArtistDetail,
  getArtistFavorites,
  listFollowedArtists,
  searchArtistsWithFallback,
  unfollowArtist,
} from "../../core/services/artistService.js";

export async function artistRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    const query = req.query as {
      search?: string;
      limit?: string;
      offset?: string;
    };
    return listFollowedArtists(uid(req), query);
  });

  app.get("/search", async (req, rep) => {
    try {
      const { q } = req.query as { q?: string };
      return await searchArtistsWithFallback(q);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const forceRefresh =
        String((req.query as any)?.refresh || "").toLowerCase() === "true";
      return await getArtistDetail(uid(req), id, { forceRefresh });
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id/albums", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const forceRefresh =
        String((req.query as any)?.refresh || "").toLowerCase() === "true";
      const rawCursor = (req.query as any)?.cursor;
      const cursor =
        typeof rawCursor === "string" && rawCursor.trim()
          ? rawCursor.trim()
          : undefined;
      return await getArtistAlbums(uid(req), id, { forceRefresh, cursor });
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/follow", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const body = (req.body as { name?: unknown; image?: unknown }) || {};
      return rep.code(200).send(await followArtist(uid(req), id, body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id/follow", async (req, rep) => {
    const { id } = req.params as { id: string };
    unfollowArtist(uid(req), id);
    return rep.code(204).send();
  });

  app.get("/:id/favorites", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getArtistFavorites(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
