import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import {
  searchArtist,
  searchAlbum,
  searchTrack,
} from "../../infrastructure/providers/index.js";

export async function searchRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const { q, limit = "20" } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    const db = getDb();
    const lim = Math.min(parseInt(limit) || 20, 50);
    const pat = `%${q}%`;

    const local = {
      artists: db
        .prepare("SELECT * FROM artists WHERE name LIKE ? LIMIT ?")
        .all(pat, lim),
      albums: db
        .prepare(
          "SELECT al.*, ar.name as artist_name FROM albums al JOIN artists ar ON ar.id = al.artist_id WHERE al.title LIKE ? LIMIT ?",
        )
        .all(pat, lim),
      tracks: db
        .prepare(
          "SELECT t.*, ar.name as artist_name, al.title as album_title FROM tracks t JOIN albums al ON al.id = t.album_id JOIN artists ar ON ar.id = al.artist_id WHERE t.title LIKE ? LIMIT ?",
        )
        .all(pat, lim),
    };

    const [ar, al, tr] = await Promise.allSettled([
      searchArtist(q),
      searchAlbum(q),
      searchTrack(q),
    ]);
    const external = {
      artists: ar.status === "fulfilled" ? ar.value : [],
      albums: al.status === "fulfilled" ? al.value : [],
      tracks: tr.status === "fulfilled" ? tr.value : [],
    };

    return { query: q, local, external };
  });
}
