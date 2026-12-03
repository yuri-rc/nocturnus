import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";

const PROFILE_COLORS = [
  "#521A41",
  "#2B4C7E",
  "#1F6F5B",
  "#7A3E26",
  "#4A3F78",
  "#6B2D5C",
  "#2E5A44",
  "#7C5222",
  "#355C7D",
  "#5C3D2E",
];

function pickProfileColor(db: any): string {
  const rows = db
    .prepare("SELECT color FROM users WHERE color IS NOT NULL AND color != ''")
    .all() as Array<{ color: string }>;
  const used = new Set(rows.map((r) => r.color.toUpperCase()));
  const available = PROFILE_COLORS.filter((c) => !used.has(c.toUpperCase()));
  const pool = available.length > 0 ? available : PROFILE_COLORS;
  return pool[Math.floor(Math.random() * pool.length)];
}

export async function userRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const db = getDb();
    return {
      users: db.prepare("SELECT * FROM users ORDER BY created_at ASC").all(),
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    const name = typeof b?.name === "string" ? b.name.trim() : "";
    if (!name || name.length > 32) {
      return rep
        .code(400)
        .send({ error: "name is required and must be at most 32 characters" });
    }
    const db = getDb(),
      id = generateId();
    const color = pickProfileColor(db);
    db.prepare(
      "INSERT INTO users (id, name, avatar_url, color, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, name, b.avatarUrl || null, color, nowSeconds());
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
