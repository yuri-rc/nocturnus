import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { deleteAlbum } from "../../core/services/libraryService.js";

export async function albumRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const { search, artistId, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql =
      "SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover FROM albums al LEFT JOIN artists ar ON ar.id = al.artist_id";
    let cs = "SELECT COUNT(*) as total FROM albums al";
    const c: string[] = ["al.origin = 'library'"],
      p: any[] = [];
    if (search) {
      c.push("al.title LIKE ?");
      p.push(`%${search}%`);
    }
    if (artistId) {
      c.push("al.artist_id = ?");
      p.push(artistId);
    }
    if (c.length) {
      const w = " WHERE " + c.join(" AND ");
      sql += w;
      cs += w;
    }
    sql += " ORDER BY al.year DESC, al.title LIMIT ? OFFSET ?";
    const cp = [...p];
    p.push(lim, off);
    return {
      albums: db.prepare(sql).all(...p),
      total: (db.prepare(cs).get(...cp) as any).total,
      limit: lim,
      offset: off,
    };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const a = getDb()
      .prepare(
        `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover
         FROM albums al
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE al.id = ?`,
      )
      .get(id);
    if (!a) return rep.code(404).send({ error: "Not Found" });
    return a;
  });

  app.get("/:id/tracks", async (req, rep) => {
    const { id } = req.params as any;
    const tracks = getDb()
      .prepare(
        `SELECT t.*, al.title AS album_title, al.artist_id AS artist_id, COALESCE(t.artist_name, ar.name) AS artist_name, ar.cover_path AS artist_cover
         FROM tracks t
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.album_id = ?
         ORDER BY t.track_number, t.title`,
      )
      .all(id);
    return { tracks };
  });

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    try {
      await deleteAlbum(id);
      return rep
        .code(200)
        .send({ success: true, message: "Album deleted successfully" });
    } catch (err: any) {
      return rep.code(404).send({ error: err.message || "Album not found" });
    }
  });
}
