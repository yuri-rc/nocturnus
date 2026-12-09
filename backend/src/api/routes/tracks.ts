import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { lrclibGetLyrics } from "../../infrastructure/providers/lrclib.js";
import { getCachedPath } from "../../core/services/streamingService.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import https from "https";
import http from "http";
import { URL } from "url";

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
    const sel =
      "t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name";
    let sql = `SELECT ${sel} FROM tracks t`,
      cs = "SELECT COUNT(*) as total FROM tracks t";
    const j: string[] = [],
      c: string[] = ["t.origin = 'library'"],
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

  app.post("/batch", async (req) => {
    const body = (req.body || {}) as { ids?: unknown };
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      return { tracks: [] };
    }
    const uniqueIds = Array.from(
      new Set(
        body.ids.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        ),
      ),
    ).slice(0, 200);
    if (uniqueIds.length === 0) {
      return { tracks: [] };
    }
    const placeholders = uniqueIds.map(() => "?").join(", ");
    const rows = getDb()
      .prepare(
        `SELECT t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id IN (${placeholders})`,
      )
      .all(...uniqueIds);
    return { tracks: rows };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const t = getDb()
      .prepare(
        `SELECT t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id = ?`,
      )
      .get(id);
    if (!t) return rep.code(404).send({ error: "Not Found" });
    return t;
  });

  app.get("/:id/stream", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const t = db
      .prepare(
        `SELECT t.id, t.title, t.file_path, t.duration, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id = ?`,
      )
      .get(id) as any;

    if (!t || !t.file_path) {
      return rep.code(404).send({ error: "Track not found in database" });
    }

    const storage = getStorageAdapter();
    const rangeHeader = req.headers.range;
    let parsedRange: { start: number; end?: number } | undefined;

    if (rangeHeader) {
      const parts = rangeHeader.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : undefined;
      parsedRange = { start, end };
    }

    let result;
    try {
      result = await storage.getTrackStream(t.file_path, parsedRange);
    } catch {
      return rep.code(404).send({ error: "File unavailable in storage" });
    }

    if (
      parsedRange &&
      (parsedRange.start >= result.totalSize ||
        (parsedRange.end !== undefined && parsedRange.end >= result.totalSize))
    ) {
      result.stream.destroy();
      return rep.code(416).send({ error: "Range Not Satisfiable" });
    }

    console.log(
      `[stream:${storage.name}] "${t.artist_name} - ${t.title}" [Range: ${rangeHeader || "inicio"}]`,
    );

    if (!parsedRange) {
      return rep
        .header("Content-Type", result.contentType)
        .header("Content-Length", result.totalSize)
        .header("Accept-Ranges", "bytes")
        .header("Cache-Control", "public, max-age=604800, immutable")
        .header("ETag", `"${t.id}"`)
        .header("X-Stream-Storage", storage.name)
        .send(result.stream);
    }

    const end = parsedRange.end ?? result.totalSize - 1;
    return rep
      .code(206)
      .header("Content-Type", result.contentType)
      .header("Content-Range", `bytes ${parsedRange.start}-${end}/${result.totalSize}`)
      .header("Content-Length", result.contentLength)
      .header("Accept-Ranges", "bytes")
      .header("Cache-Control", "public, max-age=604800, immutable")
      .header("ETag", `"${t.id}"`)
      .header("X-Stream-Storage", storage.name)
      .send(result.stream);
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
        `SELECT t.id, t.title, t.album_id, t.duration, t.lyrics, t.artist_name,
                al.title AS album_title, ar.name AS album_artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id = ?`,
      )
      .get(id) as any;
    if (!t) return rep.code(404).send({ error: "Not Found" });

    const trackArtist = t.artist_name || t.album_artist_name || "";
    const l = await lrclibGetLyrics(
      t.title,
      trackArtist,
      t.album_title || "",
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
