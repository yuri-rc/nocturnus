import { FastifyInstance, FastifyReply } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  getAlbumCover,
  getArtistCover,
  getStaticCoverByRelativePath,
  getTrackCover,
  type CoverResponse,
} from "../../core/services/coverServingService.js";

function sendCoverResponse(rep: FastifyReply, cover: CoverResponse) {
  rep.header("Content-Type", cover.contentType);
  if (cover.cacheControl) {
    rep.header("Cache-Control", cover.cacheControl);
  }
  return rep.send(cover.body);
}

export async function coverRoutes(app: FastifyInstance) {
  app.get("/track/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return sendCoverResponse(rep, await getTrackCover(id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/album/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return sendCoverResponse(rep, await getAlbumCover(id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/artist/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return sendCoverResponse(rep, await getArtistCover(id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/*", async (req, rep) => {
    try {
      const rawPath =
        (req.params as any)["*"] || req.url.replace(/^(\/api)?\/covers\/?/, "");
      return sendCoverResponse(rep, getStaticCoverByRelativePath(rawPath));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
