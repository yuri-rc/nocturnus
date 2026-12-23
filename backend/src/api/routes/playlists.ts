import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { promoteTrackToLibrary } from "../../core/services/radioService.js";

export async function playlistRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.get("/", async (req, rep) => {
    const db = getDb();
    const userId = uid(req);
    const playlists = db
      .prepare(
        `SELECT p.*,
                u.name AS ownerName,
                COUNT(pt.track_id) AS track_count,
                COALESCE(SUM(t.duration), 0) AS total_duration
         FROM playlists p
         LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
         LEFT JOIN tracks t ON t.id = pt.track_id
         WHERE (p.user_id = ? OR p.is_shared = 1)
           AND COALESCE(p.is_radio, 0) = 0
         GROUP BY p.id
         ORDER BY p.created_at DESC`,
      )
      .all(userId) as any[];

    const getCoversStmt = db.prepare(`
      SELECT pt.track_id, t.album_id, t.cover_path AS track_cover, COALESCE(al.cover_path, ca.cover_url) AS album_cover
      FROM playlist_tracks pt
      JOIN tracks t ON t.id = pt.track_id
      JOIN albums al ON al.id = t.album_id
      LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position ASC
    `);

    for (const p of playlists) {
      if (p.cover_path) {
        p.covers = [p.cover_path];
      } else {
        const rows = getCoversStmt.all(p.id) as Array<{
          track_id: string;
          album_id: string;
          track_cover: string | null;
          album_cover: string | null;
        }>;

        const distinctCovers: string[] = [];
        const seenKeys = new Set<string>();

        for (const r of rows) {
          const cover =
            r.track_cover || r.album_cover || `/covers/album/${r.album_id}`;
          const key = r.album_id || r.track_id;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            distinctCovers.push(cover);
            if (distinctCovers.length === 4) break;
          }
        }

        p.covers = distinctCovers;
      }
    }

    return { playlists };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    if (!b?.name?.trim())
      return rep.code(400).send({ error: "name is required" });
    const db = getDb(),
      id = generateId();
    const name = b.name.trim();
    const description = b.description?.trim() || null;
    const coverPath = b.cover_path?.trim() || null;
    db.prepare(
      "INSERT INTO playlists (id, user_id, name, description, cover_path, is_radio, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, uid(req), name, description, coverPath, 0, nowSeconds());
    const created = db
      .prepare("SELECT * FROM playlists WHERE id = ?")
      .get(id) as any;
    return rep.code(201).send({
      ...created,
      track_count: 0,
      total_duration: 0,
      covers: coverPath ? [coverPath] : [],
    });
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const p = db
      .prepare(
        `SELECT p.*, u.name AS ownerName
         FROM playlists p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND (p.user_id = ? OR p.is_shared = 1)`,
      )
      .get(id, uid(req)) as any;
    if (!p) return rep.code(404).send({ error: "Not Found" });

    const tracks = db
      .prepare(
        `SELECT t.*,
                COALESCE(t.cover_path, al.cover_path, ca.cover_url) AS cover_path,
                COALESCE(al.cover_path, ca.cover_url) AS album_cover,
                al.title AS album_title,
                al.artist_id AS artist_id,
                COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.cover_path AS artist_cover,
                pt.position,
                pt.added_at
         FROM tracks t
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         JOIN playlist_tracks pt ON pt.track_id = t.id
         WHERE pt.playlist_id = ?
         ORDER BY pt.position ASC`,
      )
      .all(id) as any[];

    let covers: string[] = [];
    if (p.cover_path) {
      covers = [p.cover_path];
    } else {
      const distinctCovers: string[] = [];
      const seenKeys = new Set<string>();
      for (const t of tracks) {
        const cover =
          t.cover_path || t.album_cover || `/covers/album/${t.album_id}`;
        const key = t.album_id || t.id;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          distinctCovers.push(cover);
          if (distinctCovers.length === 4) break;
        }
      }
      covers = distinctCovers;
    }

    const trackCount = tracks.length;
    const totalDuration = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);

    return {
      ...p,
      track_count: trackCount,
      total_duration: totalDuration,
      covers,
      tracks,
    };
  });

  const updatePlaylistHandler = async (req: any, rep: any) => {
    const { id } = req.params as any;
    const b = (req.body as any) || {};
    const db = getDb();
    const p = db
      .prepare("SELECT * FROM playlists WHERE id = ? AND user_id = ?")
      .get(id, uid(req)) as any;
    if (!p) return rep.code(404).send({ error: "Not Found" });

    const rawShared =
      b.is_shared !== undefined
        ? b.is_shared
        : b.isShared !== undefined
          ? b.isShared
          : undefined;
    const hasSharedUpdate = rawShared !== undefined;

    if (b.name !== undefined && !String(b.name).trim()) {
      return rep.code(400).send({ error: "name is required" });
    }
    if (req.method === "PUT" && b.name === undefined && !hasSharedUpdate) {
      return rep.code(400).send({ error: "name is required" });
    }

    const name = b.name !== undefined ? String(b.name).trim() : p.name;
    const description =
      b.description !== undefined
        ? b.description?.trim() || null
        : p.description;
    const coverPath =
      b.cover_path !== undefined ? b.cover_path?.trim() || null : p.cover_path;
    const isShared = hasSharedUpdate ? (rawShared ? 1 : 0) : p.is_shared;

    db.prepare(
      "UPDATE playlists SET name = ?, description = ?, cover_path = ?, is_shared = ? WHERE id = ?",
    ).run(name, description, coverPath, isShared, id);

    return db
      .prepare(
        `SELECT p.*, u.name AS ownerName
         FROM playlists p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.id = ?`,
      )
      .get(id);
  };

  app.put("/:id", updatePlaylistHandler);
  app.patch("/:id", updatePlaylistHandler);

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const r = getDb()
      .prepare("DELETE FROM playlists WHERE id = ? AND user_id = ?")
      .run(id, uid(req));
    if (r.changes === 0) return rep.code(404).send({ error: "Not Found" });
    return rep.code(204).send();
  });

  app.post("/:id/tracks", async (req, rep) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const db = getDb();
    const p = db
      .prepare("SELECT * FROM playlists WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!p) return rep.code(404).send({ error: "Not Found" });
    if (!b?.trackId)
      return rep.code(400).send({ error: "trackId is required" });

    const t = db.prepare("SELECT id FROM tracks WHERE id = ?").get(b.trackId);
    if (!t) return rep.code(404).send({ error: "Track not found" });

    const ex = db
      .prepare(
        "SELECT 1 FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?",
      )
      .get(id, b.trackId);
    if (ex) return rep.code(409).send({ error: "Track already in playlist" });

    let pos = b.position;
    if (pos === undefined) {
      const m = db
        .prepare(
          "SELECT MAX(position) as maxPos FROM playlist_tracks WHERE playlist_id = ?",
        )
        .get(id) as any;
      pos = (m?.maxPos ?? -1) + 1;
    }
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)",
    ).run(id, b.trackId, pos, nowSeconds());
    promoteTrackToLibrary(b.trackId);
    return rep
      .code(201)
      .send({ playlistId: id, trackId: b.trackId, position: pos });
  });

  app.delete("/:id/tracks/:trackId", async (req, rep) => {
    const { id, trackId } = req.params as any;
    const db = getDb();
    const p = db
      .prepare("SELECT * FROM playlists WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!p) return rep.code(404).send({ error: "Not Found" });

    const r = db
      .prepare(
        "DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?",
      )
      .run(id, trackId);
    if (r.changes === 0)
      return rep.code(404).send({ error: "Track not in playlist" });
    return rep.code(204).send();
  });

  app.put("/:id/reorder", async (req, rep) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const db = getDb();
    const p = db
      .prepare("SELECT * FROM playlists WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!p) return rep.code(404).send({ error: "Not Found" });
    if (!Array.isArray(b?.trackIds)) {
      return rep.code(400).send({ error: "trackIds array is required" });
    }

    const cur = db
      .prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = ?")
      .all(id) as any[];
    const curSet = new Set(cur.map((r) => r.track_id));
    const newSet = new Set(b.trackIds);
    if (
      curSet.size !== newSet.size ||
      ![...curSet].every((id: string) => newSet.has(id))
    ) {
      return rep
        .code(400)
        .send({ error: "trackIds must contain the exact same tracks" });
    }

    const up = db.prepare(
      "UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?",
    );
    for (let i = 0; i < b.trackIds.length; i++) up.run(i, id, b.trackIds[i]);
    return { reordered: true };
  });
}
