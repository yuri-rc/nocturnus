import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { lrclibGetLyrics } from "../../infrastructure/providers/lrclib.js";
import { getCachedPath } from "../../core/services/streamingService.js";
import fs from "fs";
import path from "path";

export async function trackRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const {
      search,
      albumId,
      artistId,
      limit = "20",
      offset = "0",
    } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    const sel = "t.*, al.title AS album_title, ar.name AS artist_name";
    let sql = `SELECT ${sel} FROM tracks t`,
      cs = "SELECT COUNT(*) as total FROM tracks t";
    const j: string[] = [],
      c: string[] = [],
      p: any[] = [];
    if (artistId) {
      j.push("JOIN albums al ON al.id = t.album_id");
      c.push("al.artist_id = ?");
      p.push(artistId);
    } else {
      j.push("LEFT JOIN albums al ON al.id = t.album_id");
    }
    j.push("LEFT JOIN artists ar ON ar.id = al.artist_id");
    if (search) {
      c.push("t.title LIKE ?");
      p.push(`%${search}%`);
    }
    if (albumId) {
      c.push("t.album_id = ?");
      p.push(albumId);
    }
    if (j.length) {
      sql += " " + j.join(" ");
      cs += " " + j.join(" ");
    }
    if (c.length) {
      const w = " WHERE " + c.join(" AND ");
      sql += w;
      cs += w;
    }
    sql += " ORDER BY t.title LIMIT ? OFFSET ?";
    const cp = [...p];
    p.push(lim, off);
    return {
      tracks: db.prepare(sql).all(...p),
      total: (db.prepare(cs).get(...cp) as any).total,
      limit: lim,
      offset: off,
    };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const t = getDb().prepare("SELECT * FROM tracks WHERE id = ?").get(id);
    if (!t) return rep.code(404).send({ error: "Not Found" });
    return t;
  });

  app.get("/:id/stream", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const t = db
      .prepare("SELECT file_path, file_size FROM tracks WHERE id = ?")
      .get(id) as any;
    if (!t || !t.file_path) {
      return rep.code(404).send({ error: "File not found" });
    }

    const cached = getCachedPath(id);
    const filePath = cached || t.file_path;
    const cacheStatus = cached ? "HIT" : "MISS";

    if (!fs.existsSync(filePath)) {
      return rep.code(404).send({ error: "File unavailable in storage" });
    }

    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === ".flac"
        ? "audio/flac"
        : ext === ".m4a"
          ? "audio/mp4"
          : ext === ".ogg" || ext === ".opus"
            ? "audio/ogg"
            : "audio/mpeg";
    const range = req.headers.range;

    if (!range) {
      const s = fs.createReadStream(filePath);
      return rep
        .header("Content-Type", mime)
        .header("Content-Length", stat.size)
        .header("Accept-Ranges", "bytes")
        .header("X-Cache-Status", cacheStatus)
        .send(s);
    }

    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunksize = end - start + 1;

    if (start >= stat.size || end >= stat.size) {
      return rep.code(416).send({ error: "Range Not Satisfiable" });
    }

    const s = fs.createReadStream(filePath, { start, end });
    return rep
      .code(206)
      .header("Content-Type", mime)
      .header("Content-Range", `bytes ${start}-${end}/${stat.size}`)
      .header("Content-Length", chunksize)
      .header("Accept-Ranges", "bytes")
      .header("X-Cache-Status", cacheStatus)
      .send(s);
  });

  app.get("/:id/preview", async (req, rep) => {
    const { id } = req.params as any;
    const t = getDb()
      .prepare("SELECT preview_url FROM tracks WHERE id = ?")
      .get(id) as any;
    if (!t?.preview_url) {
      return rep.code(404).send({ error: "Preview not available" });
    }
    return { previewUrl: t.preview_url };
  });

  app.post("/:id/lyrics", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const t = db
      .prepare(
        "SELECT t.id, t.title, t.album_id, t.duration, t.lyrics FROM tracks t WHERE t.id = ?",
      )
      .get(id) as any;
    if (!t) return rep.code(404).send({ error: "Not Found" });

    const artist = db
      .prepare(
        "SELECT ar.name FROM tracks t JOIN albums al ON al.id = t.album_id JOIN artists ar ON ar.id = al.artist_id WHERE t.id = ?",
      )
      .get(id) as any;
    const album = db
      .prepare("SELECT title FROM albums WHERE id = ?")
      .get(t.album_id) as any;

    const l = await lrclibGetLyrics(
      t.title,
      artist?.name || "",
      album?.title || "",
      t.duration || undefined,
    );
    const text = l.synced || l.plain;
    if (!text) return rep.code(404).send({ error: "Lyrics not found" });

    db.prepare(
      "UPDATE tracks SET lyrics = ?, lyrics_synced = ? WHERE id = ?",
    ).run(text, l.isSynced ? 1 : 0, t.id);
    return { id: t.id, lyrics: text, lyricsSynced: l.isSynced };
  });
}
