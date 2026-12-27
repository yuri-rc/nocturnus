import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface PlaybackHistoryEntry {
  id: string;
  userId: string;
  itemType: string;
  itemId: string;
  trackId: string;
  playedAt: number;
}

export interface HistoryGroupRow {
  item_type: string;
  item_id: string;
  play_count: number;
  last_played_at: number;
}

export function recordPlaybackHistory(
  entry: PlaybackHistoryEntry,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "INSERT INTO playback_history (id, user_id, item_type, item_id, track_id, played_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    entry.id,
    entry.userId,
    entry.itemType,
    entry.itemId,
    entry.trackId,
    entry.playedAt,
  );
  db.prepare(
    "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
  ).run(entry.playedAt, entry.trackId);
}

export function recordPlaybackHistoryBatch(
  userId: string,
  items: Array<{
    id: string;
    itemType: string;
    itemId: string;
    trackId: string;
    playedAt: number;
  }>,
  db: Database.Database = getDb(),
): number {
  const insertStmt = db.prepare(
    "INSERT INTO playback_history (id, user_id, item_type, item_id, track_id, played_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const updateTrackStmt = db.prepare(
    "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
  );
  let inserted = 0;
  const runBatch = db.transaction((batch: typeof items) => {
    for (const item of batch) {
      insertStmt.run(
        item.id,
        userId,
        item.itemType,
        item.itemId,
        item.trackId,
        item.playedAt,
      );
      updateTrackStmt.run(item.playedAt, item.trackId);
      inserted++;
    }
  });
  runBatch(items);
  return inserted;
}

export function listRecentlyPlayedGroups(
  userId: string,
  limit = 10,
  db: Database.Database = getDb(),
): HistoryGroupRow[] {
  return db
    .prepare(
      `SELECT item_type, item_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at
       FROM playback_history
       WHERE user_id = ?
       GROUP BY item_type, item_id
       ORDER BY last_played_at DESC
       LIMIT ?`,
    )
    .all(userId, limit) as HistoryGroupRow[];
}

export function listFrequentlyPlayedGroups(
  userId: string,
  limit = 10,
  db: Database.Database = getDb(),
): HistoryGroupRow[] {
  return db
    .prepare(
      `SELECT item_type, item_id, COUNT(*) AS play_count, MAX(played_at) AS last_played_at
       FROM playback_history
       WHERE user_id = ?
       GROUP BY item_type, item_id
       ORDER BY play_count DESC, last_played_at DESC
       LIMIT ?`,
    )
    .all(userId, limit) as HistoryGroupRow[];
}

export function listRecentAlbumIds(
  limit = 12,
  db: Database.Database = getDb(),
): Array<{ id: string; created_at: number | null }> {
  return db
    .prepare("SELECT id, created_at FROM albums ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Array<{ id: string; created_at: number | null }>;
}

export function listRecentArtistIds(
  limit = 12,
  db: Database.Database = getDb(),
): Array<{ id: string; created_at: number | null }> {
  return db
    .prepare("SELECT id, created_at FROM artists ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Array<{ id: string; created_at: number | null }>;
}

export function listRecentSharedPlaylistIds(
  limit = 12,
  db: Database.Database = getDb(),
): Array<{ id: string; created_at: number | null }> {
  return db
    .prepare(
      "SELECT id, created_at FROM playlists WHERE is_shared = 1 ORDER BY created_at DESC LIMIT ?",
    )
    .all(limit) as Array<{ id: string; created_at: number | null }>;
}

export function findAlbumHistoryCard(
  albumId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT al.id, al.title, al.cover_path, al.year, ar.id AS artist_id, ar.name AS artist_name
       FROM albums al
       JOIN artists ar ON ar.id = al.artist_id
       WHERE al.id = ?`,
    )
    .get(albumId);
  return row || null;
}

export function findPlaylistHistoryCard(
  playlistId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.cover_path, COUNT(pt.track_id) AS track_count
       FROM playlists p
       LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
       WHERE p.id = ?
       GROUP BY p.id`,
    )
    .get(playlistId);
  return row || null;
}

export function listPlaylistCoverRows(
  playlistId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT pt.track_id, t.album_id, t.cover_path AS track_cover, al.cover_path AS album_cover
       FROM playlist_tracks pt
       JOIN tracks t ON t.id = pt.track_id
       JOIN albums al ON al.id = t.album_id
       WHERE pt.playlist_id = ?
       ORDER BY pt.position ASC`,
    )
    .all(playlistId) as any[];
}

export function findArtistHistoryCard(
  artistId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT ar.id, ar.name, ar.cover_path
       FROM artists ar
       WHERE ar.id = ?`,
    )
    .get(artistId);
  return row || null;
}
