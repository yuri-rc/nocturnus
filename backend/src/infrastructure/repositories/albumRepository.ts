import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface AlbumTrackStats {
  total_tracks: number;
  downloaded_tracks: number;
  unplayable_tracks: number;
  disc_count: number;
}

export interface DownloadedAlbumSummaryRow {
  id: string;
  title: string;
  artist_name: string;
  downloaded_count: number;
  unplayable_count: number;
}

export interface AlbumSummaryRow {
  id: string;
  cover_path: string | null;
}

export function listSavedAlbums(
  params: {
    userId: string;
    search?: string;
    artistId?: string;
    limit: number;
    offset: number;
  },
  db: Database.Database = getDb(),
): { rows: any[]; total: number } {
  let sql = `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
     COALESCE(al.cover_path, ca.cover_url) AS cover_path, ca.cover_url AS image,
     1 AS is_saved, usa.created_at AS saved_at,
     (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
     (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
     MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
     FROM albums al
     JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?
     LEFT JOIN artists ar ON ar.id = al.artist_id
     LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id`;
  let cs = `SELECT COUNT(*) as total
     FROM albums al
     JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?`;
  const c: string[] = [];
  const p: any[] = [params.userId];
  if (params.search) {
    c.push("al.title LIKE ?");
    p.push(`%${params.search}%`);
  }
  if (params.artistId) {
    c.push("al.artist_id = ?");
    p.push(params.artistId);
  }
  if (c.length) {
    const w = " WHERE " + c.join(" AND ");
    sql += w;
    cs += w;
  }
  sql += " ORDER BY al.year DESC, al.title LIMIT ? OFFSET ?";
  const cp = [...p];
  p.push(params.limit, params.offset);
  const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
    ...row,
    is_saved: true,
  }));
  const { total } = db.prepare(cs).get(...cp) as { total: number };
  return { rows, total };
}

export function getAlbumTrackStats(
  albumId: string,
  db: Database.Database = getDb(),
): AlbumTrackStats {
  const stats = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
              (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
              (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NULL) AS unplayable_tracks,
              MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
       FROM albums al
       WHERE al.id = ?`,
    )
    .get(albumId) as Partial<AlbumTrackStats> | undefined;

  if (!stats) {
    return {
      total_tracks: 0,
      downloaded_tracks: 0,
      unplayable_tracks: 0,
      disc_count: 1,
    };
  }
  return {
    total_tracks: Number(stats.total_tracks || 0),
    downloaded_tracks: Number(stats.downloaded_tracks || 0),
    unplayable_tracks: Number(stats.unplayable_tracks || 0),
    disc_count: Number(stats.disc_count || 1),
  };
}

export function listAlbumTracksWithMeta(
  albumId: string,
  opts?: { ordered?: boolean },
  db: Database.Database = getDb(),
): any[] {
  const orderBy =
    opts?.ordered === false
      ? ""
      : " ORDER BY COALESCE(t.disc_number, 1) ASC, COALESCE(t.track_number, 9999) ASC, t.title ASC";
  return db
    .prepare(
      `SELECT t.*, al.title AS album_title, al.cover_path AS album_cover, al.artist_id AS artist_id,
              COALESCE(t.artist_name, ar.name) AS artist_name, ar.cover_path AS artist_cover
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.album_id = ?${orderBy}`,
    )
    .all(albumId) as any[];
}

export function findAlbumFolderPath(
  albumId: string,
  db: Database.Database = getDb(),
): { folder_path: string | null } | null {
  const row = db
    .prepare("SELECT folder_path FROM albums WHERE id = ?")
    .get(albumId) as { folder_path: string | null } | undefined;
  return row || null;
}

export function findAlbumSummaryByArtistAndTitle(
  artistName: string,
  albumTitle: string,
  db: Database.Database = getDb(),
): AlbumSummaryRow | null {
  const row = db
    .prepare(
      `SELECT al.id, al.cover_path
       FROM albums al
       JOIN artists ar ON ar.id = al.artist_id
       WHERE LOWER(ar.name) = LOWER(?) AND LOWER(al.title) = LOWER(?)`,
    )
    .get(artistName, albumTitle) as AlbumSummaryRow | undefined;
  return row || null;
}

export function findAlbumByTitleAndArtistId(
  title: string,
  artistId: string,
  db: Database.Database = getDb(),
): { id: string } | null {
  const row = db
    .prepare("SELECT id FROM albums WHERE title = ? AND artist_id = ?")
    .get(title, artistId) as { id: string } | undefined;
  return row || null;
}

export function listDownloadedLocalAlbumsSummary(
  db: Database.Database = getDb(),
): DownloadedAlbumSummaryRow[] {
  return db
    .prepare(
      `SELECT al.id, al.title, ar.name as artist_name,
              SUM(CASE WHEN t.file_path IS NOT NULL THEN 1 ELSE 0 END) as downloaded_count,
              SUM(CASE WHEN t.file_path IS NULL THEN 1 ELSE 0 END) as unplayable_count
       FROM albums al
       JOIN artists ar ON ar.id = al.artist_id
       JOIN tracks t ON t.album_id = al.id
       GROUP BY al.id
       HAVING downloaded_count > 0`,
    )
    .all() as DownloadedAlbumSummaryRow[];
}
