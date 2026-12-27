import { FastifyInstance } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  getExternalAlbumCatalogEnriched,
  getExternalArtistCatalogEnriched,
  searchCombined,
  searchExternal,
  searchLocal,
} from "../../core/services/searchService.js";

export async function searchRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/local", async (req, rep) => {
    try {
      const { q, limit = "20" } = req.query as { q?: string; limit?: string };
      return searchLocal(uid(req), q, limit);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/external", async (req, rep) => {
    try {
      const { q } = req.query as { q?: string };
      return await searchExternal(uid(req), q);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/", async (req, rep) => {
    try {
      const { q, limit = "20" } = req.query as { q?: string; limit?: string };
      return await searchCombined(uid(req), q, limit);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/external/artists/:externalId", async (req, rep) => {
    try {
      const { externalId } = req.params as { externalId: string };
      const cursor = (req.query as any)?.cursor;
      return await getExternalArtistCatalogEnriched(externalId, cursor);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/external/albums/:externalId", async (req, rep) => {
    try {
      const { externalId } = req.params as { externalId: string };
      return await getExternalAlbumCatalogEnriched(externalId);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
