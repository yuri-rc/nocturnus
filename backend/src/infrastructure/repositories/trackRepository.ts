import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface LocalDownloadedTrackRow {
  id: string;
  album_id: string;
  title: string;
  isrc?: string | null;
  album_title: string;
  artist_name: string;
}

export function listDownloadedTracks(
  params: {
    search?: string;
    albumId?: string;
    artistId?: string;
    limit: number;
    offset: number;
  },
  db: Database.Database = getDb(),
): { tracks: any[]; total: number } {
  const sel =
    "t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name";
  let sql = `SELECT ${sel} FROM tracks t`;
  let cs = "SELECT COUNT(*) as total FROM tracks t";
  const j: string[] = [];
  const c: string[] = ["t.file_path IS NOT NULL"];
  const p: any[] = [];
  if (params.artistId) {
    j.push("JOIN albums al ON al.id = t.album_id");
    c.push("al.artist_id = ?");
    p.push(params.artistId);
  } else {
    j.push("LEFT JOIN albums al ON al.id = t.album_id");
  }
  j.push("LEFT JOIN artists ar ON ar.id = al.artist_id");
  if (params.search) {
    c.push("t.title LIKE ?");
    p.push(`%${params.search}%`);
  }
  if (params.albumId) {
    c.push("t.album_id = ?");
    p.push(params.albumId);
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
  p.push(params.limit, params.offset);
  return {
    tracks: db.prepare(sql).all(...p) as any[],
    total: (db.prepare(cs).get(...cp) as { total: number }).total,
  };
}

export function findTracksByIds(
  ids: string[],
  db: Database.Database = getDb(),
): any[] {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id IN (${placeholders})`,
    )
    .all(...ids) as any[];
}

export function findTrackWithMetaById(
  trackId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT t.*, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(trackId);
  return row || null;
}

export function findTrackForStreamById(
  trackId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT t.id, t.title, t.file_path, t.duration, al.title AS album_title, COALESCE(t.artist_name, ar.name) AS artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(trackId);
  return row || null;
}

export function findTrackPreviewById(
  trackId: string,
  db: Database.Database = getDb(),
): { preview_url: string | null } | null {
  const row = db
    .prepare("SELECT preview_url FROM tracks WHERE id = ?")
    .get(trackId) as { preview_url: string | null } | undefined;
  return row || null;
}

export function findTrackForLyricsById(
  trackId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT t.id, t.title, t.album_id, t.duration, t.lyrics, t.artist_name,
              al.title AS album_title, ar.name AS album_artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(trackId);
  return row || null;
}

export function updateTrackLyrics(
  trackId: string,
  lyrics: string,
  isSynced: boolean,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE tracks SET lyrics = ?, lyrics_synced = ? WHERE id = ?",
  ).run(lyrics, isSynced ? 1 : 0, trackId);
}

export function findTrackForDownloadById(
  trackId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT t.*, al.title AS album_title, al.year AS album_year, ar.name AS album_artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(trackId);
  return row || null;
}

export function findTrackCoverSourceById(
  trackId: string,
  db: Database.Database = getDb(),
): { album_id: string | null; file_path: string | null } | null {
  const row = db
    .prepare("SELECT album_id, file_path FROM tracks WHERE id = ?")
    .get(trackId) as
    | { album_id: string | null; file_path: string | null }
    | undefined;
  return row || null;
}

export function findFirstTrackFilePathByAlbumId(
  albumId: string,
  db: Database.Database = getDb(),
): { file_path: string | null } | null {
  const row = db
    .prepare("SELECT file_path FROM tracks WHERE album_id = ? LIMIT 1")
    .get(albumId) as { file_path: string | null } | undefined;
  return row || null;
}

export function findLocalDownloadedTracksByIsrcsOrTitles(
  isrcs: string[],
  titles: string[],
  db: Database.Database = getDb(),
): LocalDownloadedTrackRow[] {
  if (isrcs.length === 0 && titles.length === 0) return [];
  const conditions: string[] = [];
  const params: any[] = [];
  if (isrcs.length > 0) {
    conditions.push(`LOWER(TRIM(t.isrc)) IN (${isrcs.map(() => "?").join(",")})`);
    params.push(...isrcs);
  }
  if (titles.length > 0) {
    conditions.push(`LOWER(TRIM(t.title)) IN (${titles.map(() => "?").join(",")})`);
    params.push(...titles);
  }
  return db
    .prepare(
      `SELECT t.id, t.album_id, t.title, t.isrc,
              al.title as album_title,
              COALESCE(t.artist_name, ar.name) as artist_name
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL
         AND (${conditions.join(" OR ")})`,
    )
    .all(...params) as LocalDownloadedTrackRow[];
}

export function findTrackFilePathById(
  trackId: string,
  db: Database.Database = getDb(),
): string | null {
  const row = db
    .prepare("SELECT file_path FROM tracks WHERE id = ?")
    .get(trackId) as { file_path: string | null } | undefined;
  return row?.file_path ?? null;
}

export function listStaleUnpinnedTracks(
  cutoffTimestamp: number,
  db: Database.Database = getDb(),
): Array<{ id: string; file_path: string }> {
  return db
    .prepare(
      `SELECT t.id, t.file_path FROM tracks t WHERE COALESCE(t.last_played_at, t.created_at) < ? AND t.file_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id) AND NOT EXISTS (SELECT 1 FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id WHERE pt.track_id = t.id AND p.is_radio = 0)`,
    )
    .all(cutoffTimestamp) as Array<{ id: string; file_path: string }>;
}

export function clearTrackFilePath(
  trackId: string,
  db: Database.Database = getDb(),
): void {
  db.prepare("UPDATE tracks SET file_path = NULL WHERE id = ?").run(trackId);
}
