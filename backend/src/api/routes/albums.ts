import { FastifyInstance } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  deleteAlbumByRef,
  downloadMissingAlbumTracks,
  getAlbumDetail,
  getAlbumTracks,
  listSavedAlbums,
  saveAlbum,
  unsaveAlbum,
} from "../../core/services/albumService.js";

export async function albumRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    const query = req.query as {
      search?: string;
      artistId?: string;
      limit?: string;
      offset?: string;
    };
    return listSavedAlbums(uid(req), query);
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const forceRefresh =
        String((req.query as any)?.refresh || "").toLowerCase() === "true";
      return await getAlbumDetail(uid(req), id, { forceRefresh });
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/save", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return rep.code(200).send(saveAlbum(uid(req), id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id/save", async (req, rep) => {
    const { id } = req.params as { id: string };
    unsaveAlbum(uid(req), id);
    return rep.code(204).send();
  });

  app.get("/:id/tracks", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const forceRefresh =
        String((req.query as any)?.refresh || "").toLowerCase() === "true";
      return await getAlbumTracks(id, { forceRefresh });
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/download-missing", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const result = await downloadMissingAlbumTracks(uid(req), id);
      return rep.code(201).send(result);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return rep.code(200).send(await deleteAlbumByRef(id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
