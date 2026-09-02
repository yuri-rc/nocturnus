import type { FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import { handleConnection } from "./handler.js";

export * from "./protocol.js";
export * from "./session.js";
export * from "./handler.js";

export async function wsRoutes(app: FastifyInstance) {
  await app.register(websocket);
  app.get("/", { websocket: true }, (ws, req) => {
    handleConnection(ws, req);
  });
}
