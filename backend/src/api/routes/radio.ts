import { FastifyInstance } from "fastify";
import {
  blockArtist,
  debugGenerateDiscoverWeekly,
  getArtistRadioDetails,
  getAutoplayFromBody,
  getAutoplayFromQuery,
  getUserDiscoverWeekly,
  listBlockedArtists,
  saveArtistRadioPlaylist,
  saveDiscoverWeeklyPlaylist,
  triggerArtistRadioGeneration,
  unblockArtist,
} from "../../core/services/radioFacadeService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function radioRoutes(app: FastifyInstance) {
  const uid = (req: any): string => req.userId;

  app.get("/autoplay", async (req, rep) => {
    try {
      return rep.send(await getAutoplayFromQuery(uid(req), (req.query as any) || {}));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/autoplay", async (req, rep) => {
    try {
      return rep.send(await getAutoplayFromBody(uid(req), (req.body as any) || {}));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/artist/:artistId", async (req, rep) => {
    const { artistId } = req.params as { artistId: string };
    return rep.send(getArtistRadioDetails(uid(req), artistId));
  });

  app.post("/artist/:artistId/generate", async (req, rep) => {
    try {
      const { artistId } = req.params as { artistId: string };
      return rep.code(202).send(await triggerArtistRadioGeneration(uid(req), artistId));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/artist/:artistId/save-playlist", async (req, rep) => {
    try {
      const { artistId } = req.params as { artistId: string };
      const body = (req.body as { name?: string } | undefined) || {};
      return rep.code(201).send(saveArtistRadioPlaylist(uid(req), artistId, body.name));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/blocked-artists", async (req, rep) => {
    return rep.send(listBlockedArtists(uid(req)));
  });

  app.post("/blocked-artists", async (req, rep) => {
    try {
      return rep.code(201).send(blockArtist(uid(req), (req.body as any) || {}));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/blocked-artists/:artistNameNorm", async (req, rep) => {
    try {
      const { artistNameNorm } = req.params as { artistNameNorm: string };
      unblockArtist(uid(req), artistNameNorm);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/discover-weekly", async (req, rep) => {
    return rep.send(getUserDiscoverWeekly(uid(req)));
  });

  app.post("/discover-weekly/save-playlist", async (req, rep) => {
    try {
      const body = (req.body as { name?: string } | undefined) || {};
      return rep.code(201).send(saveDiscoverWeeklyPlaylist(uid(req), body.name));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/discover-weekly/debug-generate", async (req, rep) => {
    try {
      const body = (req.body as { weekKey?: string } | undefined) || {};
      return rep.code(202).send(await debugGenerateDiscoverWeekly(uid(req), body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
