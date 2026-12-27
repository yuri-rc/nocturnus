import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export function listSavedArtists(
  params: { userId: string; search?: string; limit: number; offset: number },
  db: Database.Database = getDb(),
): { rows: any[]; total: number } {
  let sql = `SELECT ar.*, 1 AS is_followed, ufa.created_at AS followed_at
     FROM artists ar
     JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`;
  let cs = `SELECT COUNT(*) as total
     FROM artists ar
     JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`;
  const p: any[] = [params.userId];
  if (params.search) {
    sql += " WHERE ar.name LIKE ?";
    cs += " WHERE ar.name LIKE ?";
    p.push(`%${params.search}%`);
  }
  sql += " ORDER BY ar.name LIMIT ? OFFSET ?";
  const cp = [...p];
  p.push(params.limit, params.offset);
  const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
    ...row,
    is_followed: true,
  }));
  const { total } = db.prepare(cs).get(...cp) as { total: number };
  return { rows, total };
}

export function findArtistBasicById(
  artistId: string,
  db: Database.Database = getDb(),
): { id: string; name: string; cover_path: string | null } | null {
  const row = db
    .prepare("SELECT id, name, cover_path FROM artists WHERE id = ?")
    .get(artistId) as
    | { id: string; name: string; cover_path: string | null }
    | undefined;
  return row || null;
}

export function findArtistCoverById(
  artistId: string,
  db: Database.Database = getDb(),
): { id: string; cover_path: string | null } | null {
  const row = db
    .prepare("SELECT id, cover_path FROM artists WHERE id = ?")
    .get(artistId) as { id: string; cover_path: string | null } | undefined;
  return row || null;
}

export function upsertArtistExternalId(
  params: {
    artistId: string;
    provider: "tidal" | "deezer";
    externalArtistId: string;
    matchedName: string;
    updatedAt: number;
  },
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(artist_id, provider) DO UPDATE SET
       external_artist_id = excluded.external_artist_id,
       matched_name = excluded.matched_name,
       updated_at = excluded.updated_at`,
  ).run(
    params.artistId,
    params.provider,
    params.externalArtistId,
    params.matchedName,
    params.updatedAt,
  );
}

export function listArtistLocalAlbums(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): any[] {
  return (
    db
      .prepare(
        `SELECT al.*,
                ar.name AS artist_name,
                ar.cover_path AS artist_cover,
                CASE WHEN usa.album_id IS NOT NULL THEN 1 ELSE 0 END AS is_saved,
                usa.created_at AS saved_at,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NULL) AS unplayable_tracks,
                MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
         FROM albums al
         JOIN artists ar ON ar.id = al.artist_id
         LEFT JOIN user_saved_albums usa
           ON usa.album_id = al.id AND usa.user_id = ?
         WHERE al.artist_id = ?
           AND EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL)
         ORDER BY al.year DESC, al.title`,
      )
      .all(userId, artistId) as any[]
  ).map((row) => ({
    ...row,
    is_saved: Boolean(row.is_saved),
    saved_at: row.saved_at ?? null,
  }));
}

export function listArtistFavoriteTracks(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.*,
              COALESCE(t.cover_path, al.cover_path, ca.cover_url) AS cover_path,
              al.title AS album_title,
              al.year AS album_year,
              COALESCE(al.cover_path, ca.cover_url) AS album_cover,
              al.artist_id AS artist_id,
              COALESCE(t.artist_name, ar.name) AS artist_name,
              ar.cover_path AS artist_cover,
              f.created_at AS favorited_at
       FROM tracks t
       JOIN favorites f ON f.track_id = t.id
       JOIN albums al ON al.id = t.album_id
       LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE f.user_id = ?
         AND al.artist_id = ?
       ORDER BY COALESCE(al.year, 0) DESC,
                al.title COLLATE NOCASE ASC,
                COALESCE(t.track_number, 9999) ASC,
                t.title COLLATE NOCASE ASC`,
    )
    .all(userId, artistId) as any[];
}

export function searchArtistsByNameFallback(
  query: string,
  limit = 20,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare("SELECT * FROM artists WHERE name LIKE ? LIMIT ?")
    .all(`%${query}%`, limit) as any[];
}

export function listLocalArtistsWithFollowStatus(
  userId: string,
  db: Database.Database = getDb(),
): Array<{ id: string; name: string; is_followed: number }> {
  return db
    .prepare(
      `SELECT ar.id, ar.name,
              CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed
       FROM artists ar
       LEFT JOIN user_saved_artists ufa
         ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
    )
    .all(userId) as Array<{ id: string; name: string; is_followed: number }>;
}

export function listArtistExternalLinksWithFollowStatus(
  userId: string,
  db: Database.Database = getDb(),
): Array<{
  artist_id: string;
  provider: string;
  external_artist_id: string;
  is_followed: number;
}> {
  return db
    .prepare(
      `SELECT aei.artist_id, aei.provider, aei.external_artist_id,
              CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed
       FROM artist_external_ids aei
       LEFT JOIN user_saved_artists ufa
         ON ufa.artist_id = aei.artist_id AND ufa.user_id = ?`,
    )
    .all(userId) as Array<{
    artist_id: string;
    provider: string;
    external_artist_id: string;
    is_followed: number;
  }>;
}
