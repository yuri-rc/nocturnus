import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import { cancelJob } from "./jobQueueService.js";
import type { HomeActivityItem } from "../types/domain.js";
import path from "path";

export async function deleteAlbum(albumId: string): Promise<void> {
  const db = getDb();
  const storage = getStorageAdapter();

  const album = db
    .prepare(
      `SELECT al.*, ar.name AS artist_name, ar.id AS artist_id
       FROM albums al
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE al.id = ?`,
    )
    .get(albumId) as any;

  if (!album) {
    throw new Error("Album not found");
  }

  const artistName = album.artist_name || "Unknown";
  const albumTitle = album.title || "Unknown";
  const relDir = path.join(artistName, albumTitle);

  const tracks = db
    .prepare("SELECT id, file_path FROM tracks WHERE album_id = ?")
    .all(albumId) as any[];
  const trackIds = tracks.map((t) => t.id);

  const hasSharedFiles = tracks.some(
    (t) =>
      t.file_path &&
      Boolean(
        db
          .prepare(
            "SELECT 1 FROM tracks WHERE file_path = ? AND album_id != ? LIMIT 1",
          )
          .get(t.file_path, albumId),
      ),
  );

  try {
    if (hasSharedFiles) {
      for (const t of tracks) {
        if (!t.file_path) continue;
        const stillReferenced = db
          .prepare(
            "SELECT 1 FROM tracks WHERE file_path = ? AND album_id != ? LIMIT 1",
          )
          .get(t.file_path, albumId);
        if (!stillReferenced) {
          await storage.deleteTrack(t.file_path);
        }
      }
    } else {
      await storage.deleteAlbumFolder(relDir);
    }
  } catch (err: any) {
    console.warn(
      `[library] Failed to delete album storage folder:`,
      err.message,
    );
  }

  try {
    const jobs = db
      .prepare(
        `SELECT * FROM jobs 
         WHERE type = 'download' 
           AND (
             (lower(json_extract(payload, '$.query.album')) = lower(?) AND lower(json_extract(payload, '$.query.artist')) = lower(?))
             OR json_extract(payload, '$.albumId') = ?
           )`,
      )
      .all(albumTitle, artistName, albumId) as any[];

    for (const j of jobs) {
      if (j.status === "running") {
        try {
          cancelJob(j.id);
        } catch (e) {}
      }
      db.prepare("DELETE FROM jobs WHERE id = ?").run(j.id);
    }
  } catch (e: any) {
    console.warn(`[library] Failed to clean queue jobs:`, e.message);
  }

  if (trackIds.length > 0) {
    const placeholders = trackIds.map(() => "?").join(",");
    db.prepare(
      `DELETE FROM playlist_tracks WHERE track_id IN (${placeholders})`,
    ).run(...trackIds);
    db.prepare(`DELETE FROM favorites WHERE track_id IN (${placeholders})`).run(
      ...trackIds,
    );
    db.prepare(
      `UPDATE plays SET track_id = NULL WHERE track_id IN (${placeholders})`,
    ).run(...trackIds);
    db.prepare(
      `DELETE FROM playback_history 
       WHERE (item_type = 'track' AND item_id IN (${placeholders})) 
          OR (item_type = 'album' AND item_id = ?)`,
    ).run(...trackIds, albumId);
  } else {
    db.prepare(
      `DELETE FROM playback_history WHERE item_type = 'album' AND item_id = ?`,
    ).run(albumId);
  }

  db.prepare("DELETE FROM tracks WHERE album_id = ?").run(albumId);
  db.prepare("DELETE FROM albums WHERE id = ?").run(albumId);

  if (album.artist_id) {
    const remaining = db
      .prepare("SELECT COUNT(*) AS c FROM albums WHERE artist_id = ?")
      .get(album.artist_id) as any;
    if (!remaining || remaining.c === 0) {
      db.prepare(
        "DELETE FROM playback_history WHERE item_type = 'artist' AND item_id = ?",
      ).run(album.artist_id);
      db.prepare("DELETE FROM artists WHERE id = ?").run(album.artist_id);
    }
  }
}

export function recordPlaybackHistory(
  userId: string,
  itemType: "playlist" | "album" | "artist",
  itemId: string,
  trackId: string,
): void {
  const db = getDb();
  const id = generateId();
  db.prepare(
    "INSERT INTO playback_history (id, user_id, item_type, item_id, track_id, played_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, itemType, itemId, trackId, nowSeconds());
}

export function getRecentlyPlayed(
  userId: string,
  limit = 8,
): HomeActivityItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT item_type, item_id, MAX(played_at) as last_played, COUNT(*) as play_count
       FROM playback_history
       WHERE user_id = ?
       GROUP BY item_type, item_id
       ORDER BY last_played DESC
       LIMIT ?`,
    )
    .all(userId, limit) as any[];

  return rows
    .map((r) =>
      hydrateHomeItem(r.item_type, r.item_id, r.play_count, r.last_played),
    )
    .filter(Boolean) as HomeActivityItem[];
}

export function getFrequentlyPlayed(
  userId: string,
  limit = 8,
): HomeActivityItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT item_type, item_id, MAX(played_at) as last_played, COUNT(*) as play_count
       FROM playback_history
       WHERE user_id = ?
       GROUP BY item_type, item_id
       ORDER BY play_count DESC, last_played DESC
       LIMIT ?`,
    )
    .all(userId, limit) as any[];

  return rows
    .map((r) =>
      hydrateHomeItem(r.item_type, r.item_id, r.play_count, r.last_played),
    )
    .filter(Boolean) as HomeActivityItem[];
}

function hydrateHomeItem(
  itemType: string,
  itemId: string,
  playCount: number,
  lastPlayedAt: number,
): HomeActivityItem | null {
  const db = getDb();

  if (itemType === "album") {
    const al = db
      .prepare(
        `SELECT al.*, ar.name AS artist_name 
         FROM albums al 
         LEFT JOIN artists ar ON ar.id = al.artist_id 
         WHERE al.id = ?`,
      )
      .get(itemId) as any;
    if (!al) return null;
    return {
      id: al.id,
      type: "album",
      title: al.title,
      subtitle: al.artist_name || "Artista Desconhecido",
      coverPath: al.cover_path,
      artistId: al.artist_id,
      artistName: al.artist_name,
      playCount,
      lastPlayedAt,
    };
  }

  if (itemType === "artist") {
    const ar = db
      .prepare("SELECT * FROM artists WHERE id = ?")
      .get(itemId) as any;
    if (!ar) return null;
    return {
      id: ar.id,
      type: "artist",
      title: ar.name,
      subtitle: "Artista",
      coverPath: ar.cover_path,
      artistId: ar.id,
      artistName: ar.name,
      playCount,
      lastPlayedAt,
    };
  }

  if (itemType === "playlist") {
    const pl = db
      .prepare("SELECT * FROM playlists WHERE id = ?")
      .get(itemId) as any;
    if (!pl) return null;

    const trackCovers = db
      .prepare(
        `SELECT DISTINCT al.cover_path 
         FROM playlist_tracks pt 
         JOIN tracks t ON t.id = pt.track_id 
         JOIN albums al ON al.id = t.album_id 
         WHERE pt.playlist_id = ? AND al.cover_path IS NOT NULL 
         ORDER BY pt.position ASC 
         LIMIT 4`,
      )
      .all(itemId) as any[];

    const covers = trackCovers.map((c) => c.cover_path);

    return {
      id: pl.id,
      type: "playlist",
      title: pl.name,
      subtitle: `${pl.track_count || 0} faixas`,
      coverPath: pl.cover_path,
      covers: covers.length > 0 ? covers : undefined,
      trackCount: pl.track_count || 0,
      playCount,
      lastPlayedAt,
    };
  }

  return null;
}
