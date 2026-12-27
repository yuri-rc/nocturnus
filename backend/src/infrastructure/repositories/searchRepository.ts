import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

const ARTIST_COMBINED_EXPR = "LOWER(COALESCE(ar.name, ''))";
const ALBUM_COMBINED_EXPR =
  "LOWER(COALESCE(al.title, '') || ' ' || COALESCE(ar.name, ''))";
const TRACK_COMBINED_EXPR =
  "LOWER(COALESCE(t.title, '') || ' ' || COALESCE(al.title, '') || ' ' || COALESCE(ar.name, '') || ' ' || COALESCE(t.artist_name, ''))";

function buildAllTokensClause(expr: string, tokenPats: string[]): string {
  return tokenPats.length > 0
    ? tokenPats.map(() => `${expr} LIKE LOWER(?)`).join(" AND ")
    : "1=1";
}

function toTokenPats(tokens: string[]): string[] {
  return tokens.map((t) => `%${t}%`);
}

export function searchLocalArtists(
  userId: string,
  trimmedQ: string,
  tokens: string[],
  limit: number,
  db: Database.Database = getDb(),
): any[] {
  const pat = `%${trimmedQ}%`;
  const prefixPat = `${trimmedQ}%`;
  const tokenPats = toTokenPats(tokens);

  return (
    db
      .prepare(
        `SELECT DISTINCT ar.*,
           (
             SELECT ca.image_url
             FROM artist_external_ids aei
             JOIN catalog_artists ca
               ON ca.external_id = (
                 CASE aei.provider
                   WHEN 'tidal' THEN 'td:' || aei.external_artist_id
                   WHEN 'deezer' THEN 'dz:' || aei.external_artist_id
                   ELSE aei.external_artist_id
                 END
               )
             WHERE aei.artist_id = ar.id AND ca.image_url IS NOT NULL
             ORDER BY CASE aei.provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC
             LIMIT 1
           ) AS catalog_image,
           CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed,
           CASE
             WHEN LOWER(ar.name) = LOWER(?) THEN 0
             WHEN LOWER(ar.name) LIKE LOWER(?) THEN 1
             WHEN LOWER(ar.name) LIKE LOWER(?) THEN 2
             WHEN EXISTS (
               SELECT 1 FROM albums al
               WHERE al.artist_id = ar.id AND LOWER(al.title) LIKE LOWER(?)
             ) THEN 3
             ELSE 4
           END AS priority
         FROM artists ar
         LEFT JOIN user_saved_artists ufa
           ON ufa.artist_id = ar.id AND ufa.user_id = ?
         WHERE (
             (${buildAllTokensClause(ARTIST_COMBINED_EXPR, tokenPats)})
             OR EXISTS (
               SELECT 1 FROM albums al
               WHERE al.artist_id = ar.id AND (${buildAllTokensClause(ALBUM_COMBINED_EXPR, tokenPats)})
             )
             OR EXISTS (
               SELECT 1 FROM tracks t
               JOIN albums al ON al.id = t.album_id
               WHERE al.artist_id = ar.id
                 AND t.file_path IS NOT NULL
                 AND (${buildAllTokensClause(TRACK_COMBINED_EXPR, tokenPats)})
             )
           )
         ORDER BY priority ASC, ar.name COLLATE NOCASE ASC
         LIMIT ?`,
      )
      .all(
        trimmedQ,
        prefixPat,
        pat,
        pat,
        userId,
        ...tokenPats,
        ...tokenPats,
        ...tokenPats,
        limit,
      ) as any[]
  ).map((row) => ({
    ...row,
    image: row.catalog_image || null,
    is_followed: Boolean(row.is_followed),
    isFollowed: Boolean(row.is_followed),
  }));
}

export function searchLocalAlbums(
  userId: string,
  trimmedQ: string,
  tokens: string[],
  limit: number,
  db: Database.Database = getDb(),
): any[] {
  const pat = `%${trimmedQ}%`;
  const prefixPat = `${trimmedQ}%`;
  const tokenPats = toTokenPats(tokens);

  return (
    db
      .prepare(
        `SELECT DISTINCT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
           CASE WHEN usa.album_id IS NOT NULL THEN 1 ELSE 0 END AS is_saved,
           CASE
             WHEN LOWER(al.title) LIKE LOWER(?) THEN 0
             WHEN LOWER(al.title) LIKE LOWER(?) THEN 1
             WHEN LOWER(ar.name) LIKE LOWER(?) THEN 2
             ELSE 3
           END AS priority
         FROM albums al
         JOIN artists ar ON ar.id = al.artist_id
         LEFT JOIN user_saved_albums usa
           ON usa.album_id = al.id AND usa.user_id = ?
         WHERE EXISTS (
             SELECT 1 FROM tracks t2
             WHERE t2.album_id = al.id AND t2.file_path IS NOT NULL
           )
           AND (
             (${buildAllTokensClause(ALBUM_COMBINED_EXPR, tokenPats)})
             OR EXISTS (
               SELECT 1 FROM tracks t
               WHERE t.album_id = al.id
                 AND t.file_path IS NOT NULL
                 AND (${buildAllTokensClause(TRACK_COMBINED_EXPR, tokenPats)})
             )
           )
         ORDER BY priority ASC, al.year DESC, al.title COLLATE NOCASE ASC
         LIMIT ?`,
      )
      .all(
        prefixPat,
        pat,
        pat,
        userId,
        ...tokenPats,
        ...tokenPats,
        limit,
      ) as any[]
  ).map((row) => ({
    ...row,
    is_saved: Boolean(row.is_saved),
    isSaved: Boolean(row.is_saved),
  }));
}

export function searchLocalTracks(
  trimmedQ: string,
  tokens: string[],
  limit: number,
  db: Database.Database = getDb(),
): any[] {
  const pat = `%${trimmedQ}%`;
  const prefixPat = `${trimmedQ}%`;
  const tokenPats = toTokenPats(tokens);

  return db
    .prepare(
      `SELECT DISTINCT t.*, al.artist_id AS artist_id,
         COALESCE(t.artist_name, ar.name) AS artist_name,
         ar.cover_path AS artist_cover,
         al.title AS album_title,
         CASE
           WHEN LOWER(t.title) LIKE LOWER(?) THEN 0
           WHEN LOWER(t.title) LIKE LOWER(?) THEN 1
           WHEN LOWER(al.title) LIKE LOWER(?) THEN 2
           ELSE 3
         END AS priority
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL
         AND (${buildAllTokensClause(TRACK_COMBINED_EXPR, tokenPats)})
       ORDER BY priority ASC, COALESCE(t.play_count, 0) DESC, t.track_number ASC, t.title COLLATE NOCASE ASC
       LIMIT ?`,
    )
    .all(prefixPat, pat, pat, ...tokenPats, limit) as any[];
}
