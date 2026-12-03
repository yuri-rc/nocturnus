import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";

const VALID_ITEM_TYPES = new Set(["playlist", "album", "artist"]);

function resolvePlayedAt(raw: unknown): number {
  const now = nowSeconds();
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0 && raw <= now + 300) {
    return Math.round(raw);
  }
  return now;
}

export async function homeRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  function enrichHistoryItems(db: any, rows: any[]) {
    const getAlbumStmt = db.prepare(`
      SELECT al.id, al.title, al.cover_path, al.year, ar.id AS artist_id, ar.name AS artist_name
      FROM albums al
      JOIN artists ar ON ar.id = al.artist_id
      WHERE al.id = ?
    `);

    const getPlaylistStmt = db.prepare(`
      SELECT p.id, p.name, p.description, p.cover_path, COUNT(pt.track_id) AS track_count
      FROM playlists p
      LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
      WHERE p.id = ?
      GROUP BY p.id
    `);

    const getPlaylistCoversStmt = db.prepare(`
      SELECT pt.track_id, t.album_id, t.cover_path AS track_cover, al.cover_path AS album_cover
      FROM playlist_tracks pt
      JOIN tracks t ON t.id = pt.track_id
      JOIN albums al ON al.id = t.album_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position ASC
    `);

    const getArtistStmt = db.prepare(`
      SELECT ar.id, ar.name, ar.cover_path
      FROM artists ar
      WHERE ar.id = ?
    `);

    const results: any[] = [];

    for (const r of rows) {
      if (r.item_type === "album") {
        const al = getAlbumStmt.get(r.item_id) as any;
        if (!al) continue;
        results.push({
          id: al.id,
          type: "album",
          title: al.title,
          subtitle: al.artist_name || "Álbum",
          coverPath: al.cover_path || `/covers/album/${al.id}`,
          artistId: al.artist_id,
          artistName: al.artist_name,
          playCount: r.play_count,
          lastPlayedAt: r.last_played_at,
        });
      } else if (r.item_type === "playlist") {
        const p = getPlaylistStmt.get(r.item_id) as any;
        if (!p) continue;

        let covers: string[] = [];
        if (p.cover_path) {
          covers = [p.cover_path];
        } else {
          const coverRows = getPlaylistCoversStmt.all(p.id) as any[];
          const distinctCovers: string[] = [];
          const seenKeys = new Set<string>();
          for (const cr of coverRows) {
            const cover =
              cr.track_cover ||
              cr.album_cover ||
              `/covers/album/${cr.album_id}`;
            const key = cr.album_id || cr.track_id;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              distinctCovers.push(cover);
              if (distinctCovers.length === 4) break;
            }
          }
          covers = distinctCovers;
        }

        results.push({
          id: p.id,
          type: "playlist",
          title: p.name,
          subtitle: "Playlist",
          coverPath: p.cover_path || (covers.length > 0 ? covers[0] : null),
          covers,
          trackCount: p.track_count || 0,
          playCount: r.play_count,
          lastPlayedAt: r.last_played_at,
        });
      } else if (r.item_type === "artist") {
        const ar = getArtistStmt.get(r.item_id) as any;
        if (!ar) continue;
        results.push({
          id: ar.id,
          type: "artist",
          title: ar.name,
          subtitle: "Artista",
          coverPath: ar.cover_path || null,
          artistId: ar.id,
          artistName: ar.name,
          playCount: r.play_count,
          lastPlayedAt: r.last_played_at,
        });
      }
    }

    return results;
  }

  app.post("/record", async (req, rep) => {
    const { itemType, itemId, trackId, playedAt } = req.body as any;
    if (!itemType || !itemId || !trackId) {
      return rep
        .code(400)
        .send({ error: "itemType, itemId and trackId are required" });
    }

    if (!VALID_ITEM_TYPES.has(itemType)) {
      return rep.code(400).send({
        error: `Invalid itemType: ${itemType}. Valid options: playlist, album, artist`,
      });
    }

    const db = getDb();
    const userId = uid(req);
    const ts = resolvePlayedAt(playedAt);
    const id = generateId();

    db.prepare(
      "INSERT INTO playback_history (id, user_id, item_type, item_id, track_id, played_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, userId, itemType, itemId, trackId, ts);

    db.prepare(
      "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
    ).run(ts, trackId);

    return rep.code(201).send({ success: true, id, playedAt: ts });
  });

  app.post("/record/batch", async (req, rep) => {
    const b = req.body as any;
    if (!b || !Array.isArray(b.records)) {
      return rep.code(400).send({ error: "records array is required" });
    }
    if (b.records.length > 200) {
      return rep
        .code(400)
        .send({ error: "Maximum 200 records allowed per batch" });
    }

    const db = getDb();
    const userId = uid(req);
    const insertStmt = db.prepare(
      "INSERT INTO playback_history (id, user_id, item_type, item_id, track_id, played_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const updateTrackStmt = db.prepare(
      "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
    );

    let inserted = 0;

    const runBatch = db.transaction((items: any[]) => {
      for (const item of items) {
        if (
          !item ||
          typeof item.itemType !== "string" ||
          !VALID_ITEM_TYPES.has(item.itemType) ||
          typeof item.itemId !== "string" ||
          !item.itemId.trim() ||
          typeof item.trackId !== "string" ||
          !item.trackId.trim()
        ) {
          continue;
        }
        const ts = resolvePlayedAt(item.playedAt);
        const id = generateId();
        insertStmt.run(id, userId, item.itemType, item.itemId, item.trackId, ts);
        updateTrackStmt.run(ts, item.trackId);
        inserted++;
      }
    });

    runBatch(b.records);

    return rep.code(200).send({
      processed: b.records.length,
      inserted,
    });
  });

  app.get("/recently-played", async (req, rep) => {
    const db = getDb();
    const userId = uid(req);

    const rows = db
      .prepare(
        `SELECT item_type, item_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at
         FROM playback_history
         WHERE user_id = ?
         GROUP BY item_type, item_id
         ORDER BY last_played_at DESC
         LIMIT 10`,
      )
      .all(userId) as any[];

    const items = enrichHistoryItems(db, rows);
    return { items };
  });

  app.get("/frequently-played", async (req, rep) => {
    const db = getDb();
    const userId = uid(req);

    const rows = db
      .prepare(
        `SELECT item_type, item_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at
         FROM playback_history
         WHERE user_id = ?
         GROUP BY item_type, item_id
         ORDER BY play_count DESC, last_played_at DESC
         LIMIT 10`,
      )
      .all(userId) as any[];

    const items = enrichHistoryItems(db, rows);
    return { items };
  });

  app.get("/discover", async (req, rep) => {
    const db = getDb();
    const albumRows = db
      .prepare("SELECT id, created_at FROM albums ORDER BY created_at DESC LIMIT 12")
      .all() as any[];
    const artistRows = db
      .prepare("SELECT id, created_at FROM artists ORDER BY created_at DESC LIMIT 12")
      .all() as any[];
    const sharedPlaylistRows = db
      .prepare(
        "SELECT id, created_at FROM playlists WHERE is_shared = 1 ORDER BY created_at DESC LIMIT 12",
      )
      .all() as any[];

    return {
      recentAlbums: enrichHistoryItems(
        db,
        albumRows.map((a) => ({
          item_type: "album",
          item_id: a.id,
          play_count: 0,
          last_played_at: a.created_at || 0,
        })),
      ),
      artists: enrichHistoryItems(
        db,
        artistRows.map((a) => ({
          item_type: "artist",
          item_id: a.id,
          play_count: 0,
          last_played_at: a.created_at || 0,
        })),
      ),
      sharedPlaylists: enrichHistoryItems(
        db,
        sharedPlaylistRows.map((p) => ({
          item_type: "playlist",
          item_id: p.id,
          play_count: 0,
          last_played_at: p.created_at || 0,
        })),
      ),
    };
  });
}
