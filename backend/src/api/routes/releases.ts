import { FastifyInstance } from "fastify";
import {
  dismissRelease,
  downloadRelease,
  downloadReleaseTrack,
  getReleaseDetail,
  listReleases,
  markAllReleasesSeen,
  markReleaseSeen,
  triggerArtistReleaseSync,
  triggerGlobalReleaseSync,
} from "../../core/services/releaseService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function releaseRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    return listReleases(uid(req), (req.query as any) || {});
  });

  app.post("/seen-all", async (req) => {
    return markAllReleasesSeen(uid(req));
  });

  app.post("/sync", async (_req, rep) => {
    try {
      return rep.code(200).send(await triggerGlobalReleaseSync());
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/sync/:artistId", async (req, rep) => {
    try {
      const { artistId } = req.params as { artistId: string };
      return rep.code(200).send(await triggerArtistReleaseSync(artistId));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getReleaseDetail(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/seen", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return markReleaseSeen(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/dismiss", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return dismissRelease(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/download", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return rep.code(201).send(downloadRelease(uid(req), id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/tracks/:trackId/download", async (req, rep) => {
    try {
      const { id, trackId } = req.params as { id: string; trackId: string };
      return rep.code(201).send(downloadReleaseTrack(uid(req), id, trackId));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
