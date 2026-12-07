import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  searchArtist,
  getRelatedArtists,
  getTopTracks,
} from "../../infrastructure/providers/index.js";

export async function artistRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const { search, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql = "SELECT * FROM artists",
      cs = "SELECT COUNT(*) as total FROM artists",
      p: any[] = [];
    if (search) {
      sql += " WHERE name LIKE ?";
      cs += " WHERE name LIKE ?";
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
          "SELECT * FROM albums WHERE artist_id = ? ORDER BY year DESC, title",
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

  app.get("/:id/radio", async (req, rep) => {
    const { id } = req.params as any;
    const uid = (req as any).userId;
    const db = getDb();
    const radio = db
      .prepare(
        "SELECT * FROM playlists WHERE user_id = ? AND is_radio = 1 AND name = ?",
      )
      .get(uid, `radio:${id}`) as any;
    if (!radio)
      return { playlist: null, tracks: [], message: "Radio not generated" };
    const tracks = db
      .prepare(
        "SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id = t.id WHERE pt.playlist_id = ? ORDER BY pt.position",
      )
      .all(radio.id);
    return { playlist: radio, tracks };
  });

  app.post("/:id/radio/generate", async (req, rep) => {
    const { id } = req.params as any;
    const uid = (req as any).userId;
    const db = getDb();
    const artist = db
      .prepare("SELECT * FROM artists WHERE id = ?")
      .get(id) as any;
    if (!artist) return rep.code(404).send({ error: "Not Found" });
    let radio = db
      .prepare(
        "SELECT * FROM playlists WHERE user_id = ? AND is_radio = 1 AND name = ?",
      )
      .get(uid, `radio:${id}`) as any;
    if (!radio) {
      const pid = generateId();
      db.prepare(
        "INSERT INTO playlists (id, user_id, name, is_radio, created_at) VALUES (?, ?, ?, ?, ?)",
      ).run(pid, uid, `radio:${id}`, 1, nowSeconds());
      radio = db.prepare("SELECT * FROM playlists WHERE id = ?").get(pid);
    } else {
      db.prepare("DELETE FROM playlist_tracks WHERE playlist_id = ?").run(
        radio.id,
      );
    }
    try {
      const related = await getRelatedArtists(artist.name);
      const allArtists = [{ name: artist.name }, ...related.slice(0, 10)];
      const tracksToAdd: any[] = [];
      for (const a of allArtists) {
        try {
          const top = await getTopTracks(a.name, (a as any).spotifyId);
          tracksToAdd.push(...top.slice(0, 5));
        } catch (e) {
          console.warn(`[radio] Failed ${a.name}:`, e);
        }
      }
      const insertTrack = db.prepare(
        "INSERT OR IGNORE INTO tracks (id, album_id, title, file_path, duration, isrc, spotify_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      );
      const insertPT = db.prepare(
        "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)",
      );
      let pos = 0;
      for (const t of tracksToAdd) {
        const tid = generateId();
        let ua = db
          .prepare(
            "SELECT id FROM albums WHERE title = 'Unknown' AND artist_id = ?",
          )
          .get(id) as any;
        if (!ua) {
          const aid = generateId();
          db.prepare(
            "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES (?, ?, ?, ?, ?)",
          ).run(
            aid,
            id,
            "Unknown",
            `/app/music/library/Unknown/${aid}`,
            nowSeconds(),
          );
          ua = { id: aid };
        }
        insertTrack.run(
          tid,
          ua.id,
          t.title,
          null,
          t.duration || null,
          t.isrc || null,
          t.spotifyId || null,
          nowSeconds(),
        );
        insertPT.run(radio.id, tid, pos++, nowSeconds());
      }
      const gray = db
        .prepare(
          "SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id = t.id WHERE pt.playlist_id = ? AND t.file_path IS NULL",
        )
        .all(radio.id) as any[];
      for (const t of gray) {
        const jid = generateId();
        db.prepare(
          "INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).run(
          jid,
          uid,
          "download",
          JSON.stringify({
            type: "track",
            query: {
              artist: artist.name,
              title: t.title,
              album: "Unknown",
              duration: t.duration,
            },
          }),
          "pending",
          nowSeconds(),
        );
      }
      return rep.code(202).send({
        playlist: radio,
        message: `Radio created with ${tracksToAdd.length} tracks. ${gray.length} downloads queued.`,
        tracks: tracksToAdd,
      });
    } catch (e: any) {
      return rep.code(500).send({ error: e.message });
    }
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
