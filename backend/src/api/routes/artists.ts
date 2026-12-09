import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { searchArtist } from "../../infrastructure/providers/index.js";

export async function artistRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const { search, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql = "SELECT * FROM artists WHERE 1=1",
      cs = "SELECT COUNT(*) as total FROM artists WHERE 1=1",
      p: any[] = [];
    if (search) {
      sql += " AND name LIKE ?";
      cs += " AND name LIKE ?";
      p.push(`%${search}%`);
    }
    sql += " ORDER BY name LIMIT ? OFFSET ?";
    p.push(lim, off);
    const rows = db.prepare(sql).all(...p);
    const { total } = db.prepare(cs).get(...p.slice(0, p.length - 2)) as any;
    return { artists: rows, total, limit: lim, offset: off };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const a = getDb().prepare("SELECT * FROM artists WHERE id = ?").get(id);
    if (!a) return rep.code(404).send({ error: "Not Found" });
    return a;
  });

  app.get("/:id/albums", async (req, rep) => {
    const { id } = req.params as any;
    return {
      albums: getDb()
        .prepare(
          `SELECT al.*,
                  (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                  (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                  MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
           FROM albums al
           WHERE al.artist_id = ?
           ORDER BY al.year DESC, al.title`,
        )
        .all(id),
    };
  });

  app.get("/:id/favorites", async (req, rep) => {
    const { id } = req.params as any;
    const uid = (req as any).userId;
    const db = getDb();
    const artist = db
      .prepare("SELECT id, name, cover_path FROM artists WHERE id = ?")
      .get(id) as any;
    if (!artist) return rep.code(404).send({ error: "Not Found" });

    const tracks = db
      .prepare(
        `SELECT t.*,
                al.title AS album_title,
                al.year AS album_year,
                al.cover_path AS album_cover,
                al.artist_id AS artist_id,
                COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.cover_path AS artist_cover,
                f.created_at AS favorited_at
         FROM tracks t
         JOIN favorites f ON f.track_id = t.id
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE f.user_id = ?
           AND al.artist_id = ?
           AND t.file_path IS NOT NULL
         ORDER BY COALESCE(al.year, 0) DESC,
                  al.title COLLATE NOCASE ASC,
                  COALESCE(t.track_number, 9999) ASC,
                  t.title COLLATE NOCASE ASC`,
      )
      .all(uid, id);

    return {
      artist,
      tracks,
      total: tracks.length,
    };
  });

  app.get("/search", async (req, rep) => {
    const { q } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    try {
      return {
        query: q,
        results: await searchArtist(q),
        source: "lastfm+spotify",
      };
    } catch (e) {
      const db = getDb();
      return {
        query: q,
        results: db
          .prepare("SELECT * FROM artists WHERE name LIKE ? LIMIT 20")
          .all(`%${q}%`),
        source: "local",
      };
    }
  });
}
