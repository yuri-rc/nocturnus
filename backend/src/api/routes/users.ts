import { FastifyInstance } from "fastify";
import {
  createUser,
  deleteUser,
  getUserById,
  listUsers,
  updateUser,
} from "../../core/services/userService.js";
import { handleRouteError } from "../http/errorHandler.js";

export async function userRoutes(app: FastifyInstance) {
  app.get("/", async () => {
    return { users: listUsers() };
  });

  app.post("/", async (req, rep) => {
    try {
      return rep.code(201).send(createUser(req.body));
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.get("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return getUserById(id);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.put("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      return updateUser(id, req.body);
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });

  app.delete("/:id", async (req, rep) => {
    try {
      const { id } = req.params as { id: string };
      deleteUser(id);
      return rep.code(204).send();
    } catch (err) {
      return handleRouteError(rep, err);
    }
  });
}
