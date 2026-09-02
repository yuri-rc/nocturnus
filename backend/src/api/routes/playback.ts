import { FastifyInstance } from "fastify";
import { triggerWindowUpdate } from "../../core/services/streamingService.js";

export async function playbackRoutes(app: FastifyInstance) {
  app.post("/queue", async (req, rep) => {
    const { currentIndex, queue } = req.body as any;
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

    triggerWindowUpdate(queue, currentIndex);

    return { status: "accepted", queueLength: queue.length };
  });
}
