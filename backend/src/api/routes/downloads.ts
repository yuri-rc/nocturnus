import { FastifyInstance } from "fastify";
import {
  cancelDownloadJob,
  deleteUserJob,
  enqueueAlbumDownload,
  enqueueSingleDownload,
  getEnrichedWorkerStatus,
  getUserJobById,
  listDownloadSessions,
  listUserDownloadJobs,
  retryDownloadJob,
  retryJobsWithLink,
} from "../../core/services/downloadService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function downloadRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.post("/", async (req, rep) => {
    try {
      const result = await enqueueSingleDownload(uid(req), req.body);
      return rep.code(201).send(result);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/album", async (req, rep) => {
    try {
      const result = await enqueueAlbumDownload(uid(req), req.body);
      return rep.code(201).send(result);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/sessions", async () => {
    return listDownloadSessions();
  });

  app.get("/worker-status", async () => {
    return getEnrichedWorkerStatus();
  });

  app.get("/", async (req) => {
    return listUserDownloadJobs(uid(req), (req.query as any) || {});
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getUserJobById(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/cancel", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return rep.code(200).send(cancelDownloadJob(id));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      deleteUserJob(uid(req), id);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/:id/retry", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return retryDownloadJob(id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.post("/retry-with-link", async (req, rep) => {
    try {
      return rep.code(201).send(retryJobsWithLink(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
