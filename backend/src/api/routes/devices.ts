import { FastifyInstance } from "fastify";
import {
  createDevice,
  deleteDevice,
  getDeviceById,
  listDevices,
  updateDevice,
} from "../../core/services/deviceService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function deviceRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    return { devices: listDevices(uid(req)) };
  });

  app.post("/", async (req, rep) => {
    try {
      return rep.code(201).send(createDevice(uid(req), req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getDeviceById(uid(req), id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.put("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return updateDevice(uid(req), id, req.body);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      deleteDevice(uid(req), id);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
