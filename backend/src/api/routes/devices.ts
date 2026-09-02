import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";

export async function deviceRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.get("/", async (req, rep) => {
    return {
      devices: getDb()
        .prepare(
          "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC",
        )
        .all(uid(req)),
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    if (!b?.name?.trim())
      return rep.code(400).send({ error: "name is required" });
    const db = getDb(),
      id = generateId();
    db.prepare(
      "INSERT INTO devices (id, user_id, name, type, last_seen_at, is_active) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, uid(req), b.name.trim(), b.type || null, nowSeconds(), 1);
    return rep
      .code(201)
      .send(db.prepare("SELECT * FROM devices WHERE id = ?").get(id));
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const d = getDb()
      .prepare("SELECT * FROM devices WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!d) return rep.code(404).send({ error: "Not Found" });
    return d;
  });

  app.put("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const db = getDb();
    const d = db
      .prepare("SELECT * FROM devices WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!d) return rep.code(404).send({ error: "Not Found" });
    const up: string[] = [],
      vals: any[] = [];
    if (b.name !== undefined) {
      up.push("name = ?");
      vals.push(b.name.trim());
    }
    if (b.type !== undefined) {
      up.push("type = ?");
      vals.push(b.type);
    }
    if (b.isActive !== undefined) {
      up.push("is_active = ?");
      vals.push(b.isActive ? 1 : 0);
    }
    up.push("last_seen_at = ?");
    vals.push(nowSeconds());
    if (!up.length) return rep.code(400).send({ error: "Nothing to update" });
    vals.push(id);
    db.prepare(`UPDATE devices SET ${up.join(", ")} WHERE id = ?`).run(...vals);
    return db.prepare("SELECT * FROM devices WHERE id = ?").get(id);
  });

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const r = getDb()
      .prepare("DELETE FROM devices WHERE id = ? AND user_id = ?")
      .run(id, uid(req));
    if (r.changes === 0) return rep.code(404).send({ error: "Not Found" });
    return rep.code(204).send();
  });
}
