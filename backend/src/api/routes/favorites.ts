import { FastifyInstance } from "fastify";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import { promoteTrackToLibrary } from "../../core/services/radioService.js";

export async function favoriteRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.get("/", async (req, rep) => {
    return {
      favorites: getDb()
        .prepare(
          `SELECT t.*,
                  COALESCE(t.cover_path, al.cover_path, ca.cover_url) AS cover_path,
                  COALESCE(al.cover_path, ca.cover_url) AS album_cover,
                  al.title AS album_title,
                  al.year AS album_year,
                  al.artist_id AS artist_id,
                  COALESCE(t.artist_name, ar.name) AS artist_name,
                  ar.cover_path AS artist_cover
           FROM tracks t
           JOIN favorites f ON f.track_id = t.id
           LEFT JOIN albums al ON al.id = t.album_id
           LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
           LEFT JOIN artists ar ON ar.id = al.artist_id
           WHERE f.user_id = ?
           ORDER BY f.created_at DESC`,
        )
        .all(uid(req)),
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    const db = getDb();
    if (!b?.trackId)
      return rep.code(400).send({ error: "trackId is required" });
    const t = db.prepare("SELECT id FROM tracks WHERE id = ?").get(b.trackId);
    if (!t) return rep.code(404).send({ error: "Track not found" });
    try {
      db.prepare(
        "INSERT INTO favorites (user_id, track_id, created_at) VALUES (?, ?, ?)",
      ).run(uid(req), b.trackId, nowSeconds());
      promoteTrackToLibrary(b.trackId);
      return rep.code(201).send({ userId: uid(req), trackId: b.trackId });
    } catch (e: any) {
      if (e.message?.includes("UNIQUE")) {
        promoteTrackToLibrary(b.trackId);
        return rep.code(409).send({ error: "Already in favorites" });
      }
      throw e;
    }
  });

  app.delete("/:trackId", async (req, rep) => {
    const { trackId } = req.params as any;
    const r = getDb()
      .prepare("DELETE FROM favorites WHERE user_id = ? AND track_id = ?")
      .run(uid(req), trackId);
    if (r.changes === 0) return rep.code(404).send({ error: "Not Found" });
    return rep.code(204).send();
  });
}
