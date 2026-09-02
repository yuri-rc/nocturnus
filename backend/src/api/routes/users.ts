import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";

export async function userRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const db = getDb();
    return {
      users: db.prepare("SELECT * FROM users ORDER BY created_at DESC").all(),
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    if (!b?.name?.trim())
      return rep.code(400).send({ error: "name is required" });
    const db = getDb(),
      id = generateId();
    db.prepare(
      "INSERT INTO users (id, name, avatar_url, created_at) VALUES (?, ?, ?, ?)",
    ).run(id, b.name.trim(), b.avatarUrl || null, nowSeconds());
    return rep
      .code(201)
      .send(db.prepare("SELECT * FROM users WHERE id = ?").get(id));
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const u = getDb().prepare("SELECT * FROM users WHERE id = ?").get(id);
    if (!u) return rep.code(404).send({ error: "Not Found" });
    return u;
  });

  app.put("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const db = getDb();
    const u = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    if (!u) return rep.code(404).send({ error: "Not Found" });
    const up: string[] = [],
      vals: any[] = [];
    if (b.name !== undefined) {
      up.push("name = ?");
      vals.push(b.name.trim());
    }
    if (b.avatarUrl !== undefined) {
      up.push("avatar_url = ?");
      vals.push(b.avatarUrl || null);
    }
    if (!up.length) return rep.code(400).send({ error: "Nothing to update" });
    vals.push(id);
    db.prepare(`UPDATE users SET ${up.join(", ")} WHERE id = ?`).run(...vals);
    return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  });

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const r = getDb().prepare("DELETE FROM users WHERE id = ?").run(id);
    if (r.changes === 0) return rep.code(404).send({ error: "Not Found" });
    return rep.code(204).send();
  });
}
