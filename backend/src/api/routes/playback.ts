import { FastifyInstance } from "fastify";
import { triggerWindowUpdate } from "../../core/services/streamingService.js";

export async function playbackRoutes(app: FastifyInstance) {
  app.post("/queue", async (req, rep) => {
    const { currentIndex, queue, deviceId: bodyDevId } = req.body as any;
    const deviceId =
      (req.headers["x-device-id"] as string) ||
      bodyDevId ||
      (req as any).userId ||
      "default";

    if (!Array.isArray(queue) || typeof currentIndex !== "number") {
      return rep.code(400).send({
        error: "currentIndex (number) and queue (array) are required",
      });
    }
    if (currentIndex < 0 || currentIndex >= queue.length) {
      return rep
        .code(400)
        .send({ error: "currentIndex is out of queue bounds" });
    }

    triggerWindowUpdate(queue, currentIndex, deviceId);

    return { status: "accepted", queueLength: queue.length, deviceId };
  });
}
