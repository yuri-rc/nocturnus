import { FastifyInstance } from "fastify";
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylistDetail,
  listPlaylists,
  removeTrackFromPlaylist,
  reorderPlaylist,
  updatePlaylist,
} from "../../core/services/playlistService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function playlistRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    return { playlists: listPlaylists(uid(req)) };
  });

  app.post("/", async (req, rep) => {
    try {
      return rep.code(201).send(createPlaylist(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getPlaylistDetail(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  const updatePlaylistHandler = async (req: any, rep: any) => {
    try {
      const { id } = req.params as { id: string };
      return updatePlaylist(uid(req), id, req.method, req.body);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  };

  app.put("/:id", updatePlaylistHandler);
  app.patch("/:id", updatePlaylistHandler);

  app.delete("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      deletePlaylist(uid(req), id);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/tracks", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return rep.code(201).send(addTrackToPlaylist(uid(req), id, req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id/tracks/:trackId", async (req, rep) => {
    try {
      const { id, trackId } = req.params as { id: string; trackId: string };
      removeTrackFromPlaylist(uid(req), id, trackId);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.put("/:id/reorder", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const body = req.body as { trackIds?: unknown } | undefined;
      return reorderPlaylist(uid(req), id, body?.trackIds);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
