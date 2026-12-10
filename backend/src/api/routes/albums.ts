import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { deleteAlbum } from "../../core/services/libraryService.js";
import { parseDiscNumber } from "../../core/services/discNumber.js";
import {
  getAlbumSavedStatus,
  saveAlbumForUser,
  unsaveAlbumForUser,
} from "../../core/services/personalLibraryService.js";

export async function albumRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req, rep) => {
    const { search, artistId, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      userId = uid(req),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql = `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
       1 AS is_saved, usa.created_at AS saved_at,
       (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
       (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
       MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
       FROM albums al
       JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?
       LEFT JOIN artists ar ON ar.id = al.artist_id`;
    let cs = `SELECT COUNT(*) as total
       FROM albums al
       JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?`;
    const c: string[] = [],
      p: any[] = [userId];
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
    const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
      ...row,
      is_saved: true,
    }));
    return {
      albums: rows,
      total: (db.prepare(cs).get(...cp) as any).total,
      limit: lim,
      offset: off,
    };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const a = db
      .prepare(
        `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
         FROM albums al
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE al.id = ?`,
      )
      .get(id) as any;
    if (!a) return rep.code(404).send({ error: "Not Found" });
    const saved = getAlbumSavedStatus(uid(req), id, db);
    return {
      ...a,
      is_saved: saved.isSaved,
      saved_at: saved.savedAt,
    };
  });

  app.post("/:id/save", async (req, rep) => {
    const { id } = req.params as any;
    const result = saveAlbumForUser(uid(req), id);
    if (!result) return rep.code(404).send({ error: "Album not found" });
    return rep.code(200).send(result);
  });

  app.delete("/:id/save", async (req, rep) => {
    const { id } = req.params as any;
    unsaveAlbumForUser(uid(req), id);
    return rep.code(204).send();
  });

  app.get("/:id/tracks", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT t.*, al.title AS album_title, al.artist_id AS artist_id, COALESCE(t.artist_name, ar.name) AS artist_name, ar.cover_path AS artist_cover
         FROM tracks t
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.album_id = ?
         ORDER BY COALESCE(t.disc_number, 1) ASC, COALESCE(t.track_number, 9999) ASC, t.title ASC`,
      )
      .all(id) as any[];

    const jobs = db
      .prepare(
        "SELECT status, payload FROM jobs WHERE type = 'download' AND status IN ('pending', 'running', 'failed') ORDER BY created_at DESC",
      )
      .all() as Array<{ status: string; payload: string }>;

    const jobStatusByTrackId = new Map<string, "queued" | "downloading" | "failed">();
    const jobStatusByKey = new Map<string, "queued" | "downloading" | "failed">();

    for (const j of jobs) {
      let payload: any;
      try {
        payload = JSON.parse(j.payload);
      } catch {
        continue;
      }
      const mappedStatus: "queued" | "downloading" | "failed" =
        j.status === "running"
          ? "downloading"
          : j.status === "pending"
            ? "queued"
            : "failed";

      const targetId =
        typeof payload?.targetTrackId === "string" ? payload.targetTrackId : null;
      if (targetId && !jobStatusByTrackId.has(targetId)) {
        jobStatusByTrackId.set(targetId, mappedStatus);
      }

      const title = String(payload?.query?.title || "").trim().toLowerCase();
      const album = String(payload?.query?.album || "").trim().toLowerCase();
      if (title && album) {
        const key = `${album}::${title}`;
        if (!jobStatusByKey.has(key)) {
          jobStatusByKey.set(key, mappedStatus);
        }
      }
    }

    const tracks = rows.map((t) => {
      const isDownloaded = Boolean(t.file_path);
      let downloadStatus: "completed" | "queued" | "downloading" | "failed" | "none" =
        isDownloaded ? "completed" : "none";
      if (!isDownloaded) {
        const byId = jobStatusByTrackId.get(t.id);
        const byKey = jobStatusByKey.get(
          `${String(t.album_title || "").trim().toLowerCase()}::${String(t.title || "").trim().toLowerCase()}`,
        );
        downloadStatus = byId || byKey || "none";
      }
      return {
        ...t,
        disc_number: parseDiscNumber(t.disc_number),
        file_path: t.file_path ?? null,
        is_downloaded: isDownloaded,
        download_status: downloadStatus,
      };
    });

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
