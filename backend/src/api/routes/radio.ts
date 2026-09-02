import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";

export async function radioRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.post("/:artistId/generate", async (req, rep) => {
    const { artistId } = req.params as any;
    const db = getDb();
    const artist = db
      .prepare("SELECT * FROM artists WHERE id = ?")
      .get(artistId);
    if (!artist) return rep.code(404).send({ error: "Not Found" });
    let radio = db
      .prepare(
        "SELECT * FROM playlists WHERE user_id = ? AND is_radio = 1 AND name = ?",
      )
      .get(uid(req), `radio:${artistId}`) as any;
    if (!radio) {
      const pid = generateId();
      db.prepare(
        "INSERT INTO playlists (id, user_id, name, is_radio, created_at) VALUES (?, ?, ?, ?, ?)",
      ).run(pid, uid(req), `radio:${artistId}`, 1, nowSeconds());
      radio = db.prepare("SELECT * FROM playlists WHERE id = ?").get(pid);
    } else {
      db.prepare("DELETE FROM playlist_tracks WHERE playlist_id = ?").run(
        radio.id,
      );
    }
    return rep.code(202).send({
      playlist: radio,
      message: "Use /api/artists/:id/radio/generate for full generation",
      tracks: [],
    });
  });

  app.post("/:artistId/download-missing", async (req, rep) => {
    const { artistId } = req.params as any;
    const db = getDb();
    const radio = db
      .prepare(
        "SELECT * FROM playlists WHERE user_id = ? AND is_radio = 1 AND name = ?",
      )
      .get(uid(req), `radio:${artistId}`) as any;
    if (!radio) return rep.code(404).send({ error: "Radio not found" });
    const gray = db
      .prepare(
        "SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id = t.id WHERE pt.playlist_id = ? AND t.file_path IS NULL",
      )
      .all(radio.id);
    if (gray.length === 0) return { message: "No missing tracks", enqueued: 0 };
    for (const t of gray as any[]) {
      const jid = generateId();
      db.prepare(
        "INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(
        jid,
        uid(req),
        "download",
        JSON.stringify({
          type: "track",
          query: {
            artist: t.artist_name || "",
            title: t.title,
            album: t.album_title || "",
          },
        }),
        "pending",
        nowSeconds(),
      );
    }
    return { message: "Downloads queued", enqueued: gray.length };
  });
}
