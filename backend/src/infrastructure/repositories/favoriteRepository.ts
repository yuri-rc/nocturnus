import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export function listUserFavorites(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.*,
              COALESCE(t.cover_path, al.cover_path, ca.cover_url) AS cover_path,
              COALESCE(al.cover_path, ca.cover_url) AS album_cover,
              al.title AS album_title,
              al.year AS album_year,
              al.artist_id AS artist_id,
              COALESCE(t.artist_name, ar.name) AS artist_name,
              ar.cover_path AS artist_cover
       FROM tracks t
       JOIN favorites f ON f.track_id = t.id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC`,
    )
    .all(userId) as any[];
}

export function trackExistsById(
  trackId: string,
  db: Database.Database = getDb(),
): boolean {
  const row = db
    .prepare("SELECT id FROM tracks WHERE id = ?")
    .get(trackId) as { id: string } | undefined;
  return Boolean(row);
}

export function insertFavorite(
  userId: string,
  trackId: string,
  createdAt: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "INSERT INTO favorites (user_id, track_id, created_at) VALUES (?, ?, ?)",
  ).run(userId, trackId, createdAt);
}

export function deleteFavorite(
  userId: string,
  trackId: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare("DELETE FROM favorites WHERE user_id = ? AND track_id = ?")
    .run(userId, trackId);
  return result.changes > 0;
}
