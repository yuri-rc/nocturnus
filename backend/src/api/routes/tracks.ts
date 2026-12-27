import { FastifyInstance } from "fastify";
import { handleRouteError } from "../http/errorHandler.js";
import {
  enqueueTrackDownload,
  fetchAndSaveTrackLyrics,
  getTrackById,
  getTrackPreview,
  getTracksBatch,
  listTracks,
  prepareTrackStream,
} from "../../core/services/trackService.js";

export async function trackRoutes(app: FastifyInstance) {
  app.get("/", async (req) => {
    const query = req.query as {
      search?: string;
      albumId?: string;
      artistId?: string;
      limit?: string;
      offset?: string;
    };
    return listTracks(query);
  });

  app.post("/batch", async (req) => {
    const body = (req.body || {}) as { ids?: unknown };
    return getTracksBatch(body.ids);
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getTrackById(id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id/stream", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const rangeHeader = req.headers.range;
      const result = await prepareTrackStream(id, rangeHeader);

      console.log(
        `[stream:${result.storageName}] "${result.trackLabel}" [Range: ${rangeHeader || "inicio"}]`,
      );

      if (result.kind === "partial") {
        rep.code(206);
      }
      for (const [key, value] of Object.entries(result.headers)) {
        rep.header(key, value);
      }
      return rep.send(result.stream);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id/preview", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getTrackPreview(id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/lyrics", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return await fetchAndSaveTrackLyrics(id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/download", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      const uid = (req as any).userId as string;
      const result = enqueueTrackDownload(uid, id);
      return rep.code(result.statusCode).send(result.body);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
