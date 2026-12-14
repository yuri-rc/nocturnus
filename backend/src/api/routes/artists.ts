import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { searchArtist } from "../../infrastructure/providers/index.js";
import {
  followArtistForUser,
  getArtistFollowedStatus,
  unfollowArtistForUser,
} from "../../core/services/personalLibraryService.js";

export async function artistRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req, rep) => {
    const { search, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      userId = uid(req),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql = `SELECT ar.*, 1 AS is_followed, ufa.created_at AS followed_at
       FROM artists ar
       JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
      cs = `SELECT COUNT(*) as total
       FROM artists ar
       JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
      p: any[] = [userId];
    if (search) {
      sql += " WHERE ar.name LIKE ?";
      cs += " WHERE ar.name LIKE ?";
      p.push(`%${search}%`);
    }
    sql += " ORDER BY ar.name LIMIT ? OFFSET ?";
    const cp = [...p];
    p.push(lim, off);
    const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
      ...row,
      is_followed: true,
    }));
    const { total } = db.prepare(cs).get(...cp) as any;
    return { artists: rows, total, limit: lim, offset: off };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const a = db.prepare("SELECT * FROM artists WHERE id = ?").get(id) as any;
    if (!a) return rep.code(404).send({ error: "Not Found" });
    const followed = getArtistFollowedStatus(uid(req), id, db);
    return {
      ...a,
      is_followed: followed.isFollowed,
      followed_at: followed.followedAt,
    };
  });

  app.get("/:id/albums", async (req, rep) => {
    const { id } = req.params as any;
    const userId = uid(req);
    const rows = getDb()
      .prepare(
        `SELECT al.*,
                ar.name AS artist_name,
                ar.cover_path AS artist_cover,
                CASE WHEN usa.album_id IS NOT NULL THEN 1 ELSE 0 END AS is_saved,
                usa.created_at AS saved_at,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
         FROM albums al
         JOIN artists ar ON ar.id = al.artist_id
         LEFT JOIN user_saved_albums usa
           ON usa.album_id = al.id AND usa.user_id = ?
         WHERE al.artist_id = ?
           AND EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = al.id)
         ORDER BY al.year DESC, al.title`,
      )
      .all(userId, id) as any[];
    return {
      albums: rows.map((row) => ({
        ...row,
        is_saved: Boolean(row.is_saved),
        saved_at: row.saved_at ?? null,
      })),
    };
  });

  app.post("/:id/follow", async (req, rep) => {
    const { id } = req.params as any;
    const result = followArtistForUser(uid(req), id);
    if (!result) return rep.code(404).send({ error: "Artist not found" });
    return rep.code(200).send(result);
  });

  app.delete("/:id/follow", async (req, rep) => {
    const { id } = req.params as any;
    unfollowArtistForUser(uid(req), id);
    return rep.code(204).send();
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
        source: "tidal+lastfm+deezer",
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
