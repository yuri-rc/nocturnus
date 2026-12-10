import type Database from "better-sqlite3";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";

export interface SavedAlbumStatus {
  isSaved: boolean;
  savedAt: number | null;
}

export interface FollowedArtistStatus {
  isFollowed: boolean;
  followedAt: number | null;
}

export function saveAlbumForUser(
  userId: string,
  albumId: string,
  db: Database.Database = getDb(),
): { albumId: string; is_saved: true; saved_at: number } | null {
  const exists = db.prepare("SELECT id FROM albums WHERE id = ?").get(albumId);
  if (!exists) return null;

  const now = nowSeconds();
  db.prepare(
    "INSERT OR IGNORE INTO user_saved_albums (user_id, album_id, created_at) VALUES (?, ?, ?)",
  ).run(userId, albumId, now);

  const row = db
    .prepare(
      "SELECT created_at FROM user_saved_albums WHERE user_id = ? AND album_id = ?",
    )
    .get(userId, albumId) as { created_at: number } | undefined;

  return { albumId, is_saved: true, saved_at: row?.created_at ?? now };
}

export function unsaveAlbumForUser(
  userId: string,
  albumId: string,
  db: Database.Database = getDb(),
): { albumId: string; is_saved: false; removed: boolean } {
  const res = db
    .prepare(
      "DELETE FROM user_saved_albums WHERE user_id = ? AND album_id = ?",
    )
    .run(userId, albumId);

  return { albumId, is_saved: false, removed: res.changes > 0 };
}

export function getAlbumSavedStatus(
  userId: string,
  albumId: string,
  db: Database.Database = getDb(),
): SavedAlbumStatus {
  const row = db
    .prepare(
      "SELECT created_at FROM user_saved_albums WHERE user_id = ? AND album_id = ?",
    )
    .get(userId, albumId) as { created_at: number } | undefined;

  return {
    isSaved: Boolean(row),
    savedAt: row?.created_at ?? null,
  };
}

export function isAlbumSaved(
  userId: string,
  albumId: string,
  db: Database.Database = getDb(),
): boolean {
  return getAlbumSavedStatus(userId, albumId, db).isSaved;
}

export function getSavedAlbumIdsForUser(
  userId: string,
  db: Database.Database = getDb(),
): Set<string> {
  const rows = db
    .prepare("SELECT album_id FROM user_saved_albums WHERE user_id = ?")
    .all(userId) as Array<{ album_id: string }>;
  return new Set(rows.map((r) => r.album_id));
}

export function followArtistForUser(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): { artistId: string; is_followed: true; followed_at: number } | null {
  const exists = db
    .prepare("SELECT id FROM artists WHERE id = ?")
    .get(artistId);
  if (!exists) return null;

  const now = nowSeconds();
  db.prepare(
    "INSERT OR IGNORE INTO user_saved_artists (user_id, artist_id, created_at) VALUES (?, ?, ?)",
  ).run(userId, artistId, now);

  const row = db
    .prepare(
      "SELECT created_at FROM user_saved_artists WHERE user_id = ? AND artist_id = ?",
    )
    .get(userId, artistId) as { created_at: number } | undefined;

  return { artistId, is_followed: true, followed_at: row?.created_at ?? now };
}

export function unfollowArtistForUser(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): { artistId: string; is_followed: false; removed: boolean } {
  const res = db
    .prepare(
      "DELETE FROM user_saved_artists WHERE user_id = ? AND artist_id = ?",
    )
    .run(userId, artistId);

  return { artistId, is_followed: false, removed: res.changes > 0 };
}

export function getArtistFollowedStatus(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): FollowedArtistStatus {
  const row = db
    .prepare(
      "SELECT created_at FROM user_saved_artists WHERE user_id = ? AND artist_id = ?",
    )
    .get(userId, artistId) as { created_at: number } | undefined;

  return {
    isFollowed: Boolean(row),
    followedAt: row?.created_at ?? null,
  };
}

export function isArtistFollowed(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): boolean {
  return getArtistFollowedStatus(userId, artistId, db).isFollowed;
}

export function getFollowedArtistIdsForUser(
  userId: string,
  db: Database.Database = getDb(),
): Set<string> {
  const rows = db
    .prepare("SELECT artist_id FROM user_saved_artists WHERE user_id = ?")
    .all(userId) as Array<{ artist_id: string }>;
  return new Set(rows.map((r) => r.artist_id));
}
