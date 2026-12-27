import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export function listReleasesByFilter(
  params: {
    userId: string;
    windowCutoff: string;
    scope: string;
    artistId?: string;
    includeSeen?: boolean;
    includeDismissed?: boolean;
  },
  db: Database.Database = getDb(),
): any[] {
  const conditions: string[] = [
    "r.release_date >= ?",
    "r.status != 'downloaded'",
  ];
  const followJoin = params.artistId
    ? ""
    : "JOIN user_saved_artists usa ON usa.artist_id = r.artist_id AND usa.user_id = ?";
  const sqlParams: unknown[] = params.artistId
    ? [params.userId, params.windowCutoff]
    : [params.userId, params.userId, params.windowCutoff];

  if (!params.includeDismissed) {
    conditions.push("urs.dismissed_at IS NULL");
  }

  if (params.artistId) {
    conditions.push("r.artist_id = ?");
    sqlParams.push(params.artistId);
    if (params.includeSeen === false) {
      conditions.push("urs.seen_at IS NULL");
    }
  } else if (params.scope === "home" && !params.includeSeen) {
    conditions.push("urs.seen_at IS NULL");
  }

  return db
    .prepare(
      `SELECT r.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
              urs.seen_at, urs.dismissed_at
       FROM releases r
       JOIN artists ar ON ar.id = r.artist_id
       ${followJoin}
       LEFT JOIN user_release_states urs
         ON urs.release_id = r.id AND urs.user_id = ?
       WHERE ${conditions.join(" AND ")}
       ORDER BY r.release_date DESC, r.detected_at DESC`,
    )
    .all(...sqlParams) as any[];
}

export function countUnseenReleases(
  userId: string,
  windowCutoff: string,
  db: Database.Database = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM releases r
       JOIN user_saved_artists usa
         ON usa.artist_id = r.artist_id AND usa.user_id = ?
       LEFT JOIN user_release_states urs
         ON urs.release_id = r.id AND urs.user_id = ?
       WHERE r.release_date >= ?
         AND r.status != 'downloaded'
         AND urs.seen_at IS NULL
         AND urs.dismissed_at IS NULL`,
    )
    .get(userId, userId, windowCutoff) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function markAllActiveReleasesSeen(
  userId: string,
  windowCutoff: string,
  seenAt: number,
  db: Database.Database = getDb(),
): number {
  const activeIds = db
    .prepare(
      `SELECT r.id
       FROM releases r
       JOIN user_saved_artists usa
         ON usa.artist_id = r.artist_id AND usa.user_id = ?
       LEFT JOIN user_release_states urs
         ON urs.release_id = r.id AND urs.user_id = ?
       WHERE r.release_date >= ?
         AND r.status != 'downloaded'
         AND urs.seen_at IS NULL
         AND urs.dismissed_at IS NULL`,
    )
    .all(userId, userId, windowCutoff) as Array<{ id: string }>;

  const upsertStmt = db.prepare(
    `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
     VALUES (?, ?, ?, NULL)
     ON CONFLICT(user_id, release_id) DO UPDATE SET
       seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
  );

  const tx = db.transaction((ids: Array<{ id: string }>) => {
    for (const row of ids) {
      upsertStmt.run(userId, row.id, seenAt);
    }
  });
  tx(activeIds);
  return activeIds.length;
}

export function findReleaseWithArtistById(
  releaseId: string,
  userId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT r.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
              urs.seen_at, urs.dismissed_at
       FROM releases r
       JOIN artists ar ON ar.id = r.artist_id
       LEFT JOIN user_release_states urs
         ON urs.release_id = r.id AND urs.user_id = ?
       WHERE r.id = ?`,
    )
    .get(userId, releaseId);
  return row || null;
}

export function findReleaseCoreById(
  releaseId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare(
      `SELECT r.*, ar.name AS artist_name
       FROM releases r
       JOIN artists ar ON ar.id = r.artist_id
       WHERE r.id = ?`,
    )
    .get(releaseId);
  return row || null;
}

export function releaseExistsById(
  releaseId: string,
  db: Database.Database = getDb(),
): boolean {
  const row = db
    .prepare("SELECT id FROM releases WHERE id = ?")
    .get(releaseId);
  return Boolean(row);
}

export function listReleaseTracks(
  releaseId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT id, release_id, track_number, title, artist_name, duration, isrc, external_track_id
       FROM release_tracks
       WHERE release_id = ?
       ORDER BY track_number ASC, title ASC`,
    )
    .all(releaseId) as any[];
}

export function findReleaseTrackById(
  releaseId: string,
  trackId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare("SELECT * FROM release_tracks WHERE id = ? AND release_id = ?")
    .get(trackId, releaseId);
  return row || null;
}

export function upsertReleaseSeen(
  userId: string,
  releaseId: string,
  seenAt: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
     VALUES (?, ?, ?, NULL)
     ON CONFLICT(user_id, release_id) DO UPDATE SET
       seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
  ).run(userId, releaseId, seenAt);
}

export function upsertReleaseDismissed(
  userId: string,
  releaseId: string,
  now: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, release_id) DO UPDATE SET
       seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at),
       dismissed_at = excluded.dismissed_at`,
  ).run(userId, releaseId, now, now);
}

export function updateReleaseDownloadStatus(
  releaseId: string,
  status: string,
  downloadedAlbumId: string | null,
  updatedAt: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE releases
     SET status = ?, downloaded_album_id = COALESCE(?, downloaded_album_id), updated_at = ?
     WHERE id = ?`,
  ).run(status, downloadedAlbumId, updatedAt, releaseId);
}

export function listOwnedTracksForAlbum(
  albumId: string,
  db: Database.Database = getDb(),
): Array<{ title: string; isrc?: string | null }> {
  return db
    .prepare(
      "SELECT title, isrc FROM tracks WHERE album_id = ? AND file_path IS NOT NULL",
    )
    .all(albumId) as Array<{ title: string; isrc?: string | null }>;
}
