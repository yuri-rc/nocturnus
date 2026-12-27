import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface PlaylistCoverSourceRow {
  track_id: string;
  album_id: string;
  track_cover: string | null;
  album_cover: string | null;
}

export function listVisiblePlaylists(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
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
}

export function listPlaylistCoverSources(
  playlistId: string,
  db: Database.Database = getDb(),
): PlaylistCoverSourceRow[] {
  return db
    .prepare(
      `SELECT pt.track_id, t.album_id, t.cover_path AS track_cover,
              COALESCE(al.cover_path, ca.cover_url) AS album_cover
       FROM playlist_tracks pt
       JOIN tracks t ON t.id = pt.track_id
       JOIN albums al ON al.id = t.album_id
       LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
       WHERE pt.playlist_id = ?
       ORDER BY pt.position ASC`,
    )
    .all(playlistId) as PlaylistCoverSourceRow[];
}

export function createPlaylist(
  input: {
    id: string;
    userId: string;
    name: string;
    description: string | null;
    coverPath: string | null;
    createdAt: number;
  },
  db: Database.Database = getDb(),
): any {
  db.prepare(
    "INSERT INTO playlists (id, user_id, name, description, cover_path, is_radio, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    input.id,
    input.userId,
    input.name,
    input.description,
    input.coverPath,
    0,
    input.createdAt,
  );
  return db.prepare("SELECT * FROM playlists WHERE id = ?").get(input.id);
}

export function findVisiblePlaylistById(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT p.*, u.name AS ownerName
       FROM playlists p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND (p.user_id = ? OR p.is_shared = 1)`,
    )
    .get(id, userId);
  return row || null;
}

export function findOwnedPlaylistById(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare("SELECT * FROM playlists WHERE id = ? AND user_id = ?")
    .get(id, userId);
  return row || null;
}

export function listPlaylistTracks(
  playlistId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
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
    .all(playlistId) as any[];
}

export function updatePlaylist(
  id: string,
  data: {
    name: string;
    description: string | null;
    coverPath: string | null;
    isShared: number;
  },
  db: Database.Database = getDb(),
): any {
  db.prepare(
    "UPDATE playlists SET name = ?, description = ?, cover_path = ?, is_shared = ? WHERE id = ?",
  ).run(data.name, data.description, data.coverPath, data.isShared, id);
  return db
    .prepare(
      `SELECT p.*, u.name AS ownerName
       FROM playlists p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
    )
    .get(id);
}

export function deleteOwnedPlaylist(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare("DELETE FROM playlists WHERE id = ? AND user_id = ?")
    .run(id, userId);
  return result.changes > 0;
}

export function isTrackInPlaylist(
  playlistId: string,
  trackId: string,
  db: Database.Database = getDb(),
): boolean {
  const row = db
    .prepare(
      "SELECT 1 FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?",
    )
    .get(playlistId, trackId);
  return Boolean(row);
}

export function getMaxPlaylistTrackPosition(
  playlistId: string,
  db: Database.Database = getDb(),
): number {
  const row = db
    .prepare(
      "SELECT MAX(position) as maxPos FROM playlist_tracks WHERE playlist_id = ?",
    )
    .get(playlistId) as { maxPos: number | null } | undefined;
  return row?.maxPos ?? -1;
}

export function addTrackToPlaylist(
  playlistId: string,
  trackId: string,
  position: number,
  addedAt: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)",
  ).run(playlistId, trackId, position, addedAt);
}

export function removeTrackFromPlaylist(
  playlistId: string,
  trackId: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare(
      "DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?",
    )
    .run(playlistId, trackId);
  return result.changes > 0;
}

export function listPlaylistTrackIds(
  playlistId: string,
  db: Database.Database = getDb(),
): string[] {
  const rows = db
    .prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = ?")
    .all(playlistId) as Array<{ track_id: string }>;
  return rows.map((r) => r.track_id);
}

export function reorderPlaylistTracks(
  playlistId: string,
  trackIds: string[],
  db: Database.Database = getDb(),
): void {
  const updateStmt = db.prepare(
    "UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?",
  );
  const runTx = db.transaction((ids: string[]) => {
    for (let i = 0; i < ids.length; i++) {
      updateStmt.run(i, playlistId, ids[i]);
    }
  });
  runTx(trackIds);
}
