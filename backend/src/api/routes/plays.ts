import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { scrobbleTrack } from "../../infrastructure/providers/scrobble.js";

export async function playRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.get("/", async (req, rep) => {
    const { limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    return {
      plays: db
        .prepare(
          "SELECT p.*, t.title as track_title, t.duration as track_duration FROM plays p JOIN tracks t ON t.id = p.track_id WHERE p.user_id = ? ORDER BY p.played_at DESC LIMIT ? OFFSET ?",
        )
        .all(uid(req), lim, off),
      total: (
        db
          .prepare("SELECT COUNT(*) as total FROM plays WHERE user_id = ?")
          .get(uid(req)) as any
      ).total,
      limit: lim,
      offset: off,
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    const db = getDb();
    if (!b?.trackId)
      return rep.code(400).send({ error: "trackId is required" });
    const t = db
      .prepare("SELECT duration, title, album_id FROM tracks WHERE id = ?")
      .get(b.trackId) as any;
    if (!t) return rep.code(404).send({ error: "Track not found" });
    const album = db
      .prepare(
        "SELECT title, a.name as artist_name FROM albums al JOIN artists a ON a.id = al.artist_id WHERE al.id = ?",
      )
      .get(t.album_id) as any;
    const id = generateId(),
      pa = b.playedAt ?? nowSeconds();
    db.prepare(
      "INSERT INTO plays (id, user_id, track_id, device_id, played_at, duration) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, uid(req), b.trackId, b.deviceId || null, pa, t.duration);
    db.prepare(
      "UPDATE tracks SET play_count = play_count + 1, last_played_at = ? WHERE id = ?",
    ).run(pa, b.trackId);
    if (album) {
      scrobbleTrack(album.artist_name, t.title, album.title, pa).catch(
        () => {},
      );
    }
    return rep.code(201).send({ id, trackId: b.trackId, playedAt: pa });
  });

  app.get("/stats", async (req, rep) => {
    const db = getDb(),
      u = uid(req);
    return {
      totalPlays: (
        db
          .prepare("SELECT COUNT(*) as count FROM plays WHERE user_id = ?")
          .get(u) as any
      ).count,
      totalTimeSeconds:
        (
          db
            .prepare(
              "SELECT SUM(duration) as total FROM plays WHERE user_id = ?",
            )
            .get(u) as any
        ).total ?? 0,
      topTracks: db
        .prepare(
          "SELECT t.id, t.title, COUNT(p.id) as play_count, SUM(p.duration) as total_time FROM plays p JOIN tracks t ON t.id = p.track_id WHERE p.user_id = ? GROUP BY t.id ORDER BY play_count DESC LIMIT 10",
        )
        .all(u),
    };
  });
}
