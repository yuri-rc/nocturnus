import type Database from "better-sqlite3";
import { getDb, generateId, nowSeconds } from "../database/client.js";
import { promoteTrackToLibraryInDb } from "./radioRepository.js";

export interface WeeklySlotCandidateInput {
  trackId?: string;
  artistName: string;
  artistNameNorm: string;
  title: string;
  trackKey: string;
}

export interface WeeklySlotCountsRow {
  total: number;
  ready_cnt: number | null;
  failed_cnt: number | null;
  pending_cnt: number | null;
}

export function countRecentPlays(
  userId: string,
  since: number,
  db: Database.Database = getDb(),
): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM plays WHERE user_id = ? AND played_at >= ?",
    )
    .get(userId, since) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function countFavoriteArtists(
  userId: string,
  db: Database.Database = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT al.artist_id) AS cnt
       FROM favorites f
       JOIN tracks t ON t.id = f.track_id
       JOIN albums al ON al.id = t.album_id
       WHERE f.user_id = ?`,
    )
    .get(userId) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function countPersonalLibraryArtists(
  userId: string,
  db: Database.Database = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT artist_id) AS cnt
       FROM (
         SELECT artist_id FROM user_saved_artists WHERE user_id = ?
         UNION
         SELECT al.artist_id
         FROM user_saved_albums usa
         JOIN albums al ON al.id = usa.album_id
         WHERE usa.user_id = ?
       )`,
    )
    .get(userId, userId) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function listLibraryArtistsWithExternalIds(
  db: Database.Database = getDb(),
): Array<{
  id: string;
  name: string;
  mbid: string | null;
  deezer_id: number | null;
}> {
  return db
    .prepare(
      "SELECT id, name, mbid, deezer_id FROM artists WHERE origin = 'library'",
    )
    .all() as Array<{
    id: string;
    name: string;
    mbid: string | null;
    deezer_id: number | null;
  }>;
}

export function listTopPlayedArtistsSince(
  userId: string,
  since: number,
  limit = 20,
  db: Database.Database = getDb(),
): Array<{
  resolved_name: string | null;
  resolved_artist_id: string | null;
  play_cnt: number;
}> {
  return db
    .prepare(
      `SELECT COALESCE(ar.name, t.artist_name, p.artist_name) AS resolved_name,
              al.artist_id AS resolved_artist_id,
              COUNT(*) AS play_cnt
       FROM plays p
       LEFT JOIN tracks t ON t.id = p.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE p.user_id = ? AND p.played_at >= ?
       GROUP BY LOWER(TRIM(COALESCE(ar.name, t.artist_name, p.artist_name)))
       ORDER BY play_cnt DESC
       LIMIT ?`,
    )
    .all(userId, since, limit) as any[];
}

export function listTopFavoriteArtists(
  userId: string,
  limit = 15,
  db: Database.Database = getDb(),
): Array<{
  id: string;
  name: string;
  mbid: string | null;
  deezer_id: number | null;
  fav_cnt: number;
}> {
  return db
    .prepare(
      `SELECT ar.id, ar.name, ar.mbid, ar.deezer_id, COUNT(*) AS fav_cnt
       FROM favorites f
       JOIN tracks t ON t.id = f.track_id
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE f.user_id = ?
       GROUP BY ar.id
       ORDER BY fav_cnt DESC
       LIMIT ?`,
    )
    .all(userId, limit) as any[];
}

export function listPersonalLibraryArtistsWeighted(
  userId: string,
  limit = 15,
  db: Database.Database = getDb(),
): Array<{
  id: string;
  name: string;
  mbid: string | null;
  deezer_id: number | null;
  weight_cnt: number;
}> {
  return db
    .prepare(
      `SELECT a.id, a.name, a.mbid, a.deezer_id,
              (
                CASE WHEN usa_ar.artist_id IS NOT NULL THEN 3 ELSE 0 END +
                COUNT(DISTINCT usa_al.album_id)
              ) AS weight_cnt
       FROM artists a
       LEFT JOIN user_saved_artists usa_ar
         ON usa_ar.artist_id = a.id AND usa_ar.user_id = ?
       LEFT JOIN albums al ON al.artist_id = a.id
       LEFT JOIN user_saved_albums usa_al
         ON usa_al.album_id = al.id AND usa_al.user_id = ?
       WHERE usa_ar.artist_id IS NOT NULL OR usa_al.album_id IS NOT NULL
       GROUP BY a.id
       ORDER BY weight_cnt DESC, a.name COLLATE NOCASE ASC
       LIMIT ?`,
    )
    .all(userId, userId, limit) as any[];
}

export function getWeeklySlotCounts(
  discoveryId: string,
  db: Database.Database = getDb(),
): WeeklySlotCountsRow {
  return db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_cnt,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt
       FROM weekly_discovery_tracks
       WHERE discovery_id = ?`,
    )
    .get(discoveryId) as WeeklySlotCountsRow;
}

export function updateWeeklyCounters(
  discoveryId: string,
  total: number,
  ready: number,
  failed: number,
  status: "generating" | "ready" | "failed",
  updatedAt: number = nowSeconds(),
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE weekly_discoveries
     SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(total, ready, failed, status, updatedAt, discoveryId);
}

export function findWeeklySlotByJobId(
  jobId: string,
  db: Database.Database = getDb(),
): { discovery_id: string; position: number } | undefined {
  return db
    .prepare(
      "SELECT discovery_id, position FROM weekly_discovery_tracks WHERE job_id = ?",
    )
    .get(jobId) as { discovery_id: string; position: number } | undefined;
}

export function markWeeklySlotReady(
  discoveryId: string,
  position: number,
  trackId: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE weekly_discovery_tracks
     SET track_id = ?, status = 'ready'
     WHERE discovery_id = ? AND position = ?`,
  ).run(trackId, discoveryId, position);
}

export function markWeeklySlotFailed(
  discoveryId: string,
  position: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE weekly_discovery_tracks
     SET status = 'failed'
     WHERE discovery_id = ? AND position = ?`,
  ).run(discoveryId, position);
}

export function deleteBlockedArtistFromWeeklyDiscoveryInDb(
  userId: string,
  artistNameNorm: string,
  now: number = nowSeconds(),
  db: Database.Database = getDb(),
): { discoveryId: string | null; removedCount: number } {
  const tableExists = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_discoveries'",
    )
    .get();
  if (!tableExists) return { discoveryId: null, removedCount: 0 };

  const disc = db
    .prepare("SELECT id FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as { id: string } | undefined;
  if (!disc) return { discoveryId: null, removedCount: 0 };

  const pendingJobs = db
    .prepare(
      `SELECT job_id FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ? AND status = 'pending' AND job_id IS NOT NULL`,
    )
    .all(disc.id, artistNameNorm) as Array<{ job_id: string }>;

  const res = db
    .prepare(
      `DELETE FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ?`,
    )
    .run(disc.id, artistNameNorm);

  if (pendingJobs.length > 0) {
    cancelPendingJobs(
      pendingJobs.map((p) => p.job_id),
      "Artist blocked by user",
      now,
      db,
    );
  }

  return { discoveryId: disc.id, removedCount: res.changes };
}

export function getWeeklyDiscoveryRow(
  userId: string,
  db: Database.Database = getDb(),
): any {
  return db
    .prepare("SELECT * FROM weekly_discoveries WHERE user_id = ?")
    .get(userId);
}

export function getReadyWeeklyDiscoveryTrackRows(
  discoveryId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT wdt.position, wdt.track_id, wdt.job_id, wdt.status AS slot_status,
              wdt.artist_name AS slot_artist_name, wdt.artist_name_norm, wdt.track_title,
              t.id, t.album_id, t.title, t.file_path, t.track_number, t.duration,
              t.isrc, t.cover_path, t.artist_name, t.origin,
              al.title AS album_title, al.year AS album_year, al.cover_path AS album_cover,
              al.artist_id AS track_artist_id, ar.name AS album_artist_name, ar.cover_path AS artist_cover
       FROM weekly_discovery_tracks wdt
       LEFT JOIN tracks t ON t.id = wdt.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE wdt.discovery_id = ? AND wdt.status = 'ready' AND t.id IS NOT NULL AND t.file_path IS NOT NULL
       ORDER BY wdt.position ASC`,
    )
    .all(discoveryId) as any[];
}

export function getWeeklyHistorySince(
  userId: string,
  contextKey: string,
  since: number,
  db: Database.Database = getDb(),
): Array<{ track_key: string; artist_name_norm: string; used_at: number }> {
  return db
    .prepare(
      `SELECT track_key, artist_name_norm, used_at
       FROM radio_history
       WHERE user_id = ? AND context_key = ? AND used_at >= ?`,
    )
    .all(userId, contextKey, since) as any[];
}

export function listPlayedTrackRefsSince(
  userId: string,
  since: number,
  db: Database.Database = getDb(),
): Array<{
  track_id: string | null;
  title: string | null;
  artist_name: string | null;
}> {
  return db
    .prepare(
      `SELECT p.track_id, COALESCE(t.title, p.track_title) AS title,
              COALESCE(t.artist_name, ar.name, p.artist_name) AS artist_name
       FROM plays p
       LEFT JOIN tracks t ON t.id = p.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE p.user_id = ? AND p.played_at >= ?`,
    )
    .all(userId, since) as any[];
}

export function listLibraryTracksForArtistOnDisk(
  artistId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.id, t.title, t.duration, t.isrc, COALESCE(t.artist_name, ar.name) AS artist_name,
              al.title AS album_title
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE al.artist_id = ? AND t.origin = 'library' AND t.file_path IS NOT NULL`,
    )
    .all(artistId) as any[];
}

export function listFallbackLibraryTracksOnDisk(
  limit = 60,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.id, t.title, t.duration, t.isrc,
              COALESCE(t.artist_name, ar.name) AS artist_name,
              ar.mbid, ar.deezer_id, al.title AS album_title
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.origin = 'library' AND t.file_path IS NOT NULL
       ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()
       LIMIT ?`,
    )
    .all(limit) as any[];
}

export function saveWeeklyDiscoveryAndSlots<T extends WeeklySlotCandidateInput>(
  params: {
    discoveryId: string;
    existing: boolean;
    userId: string;
    weekKey: string;
    contextKey: string;
    seedNamesJson: string;
    ordered: T[];
    now: number;
  },
  db: Database.Database = getDb(),
): {
  oldPendingJobIds: string[];
  pendingSlots: Array<{ position: number; candidate: T }>;
} {
  let oldPendingJobIds: string[] = [];
  const pendingSlots: Array<{ position: number; candidate: T }> = [];

  const saveTx = db.transaction(() => {
    if (params.existing) {
      oldPendingJobIds = (
        db
          .prepare(
            `SELECT job_id FROM weekly_discovery_tracks
             WHERE discovery_id = ? AND status = 'pending' AND job_id IS NOT NULL`,
          )
          .all(params.discoveryId) as Array<{ job_id: string }>
      ).map((r) => r.job_id);

      db.prepare("DELETE FROM weekly_discovery_tracks WHERE discovery_id = ?").run(
        params.discoveryId,
      );

      db.prepare(
        `UPDATE weekly_discoveries
         SET week_key = ?, status = 'generating', target_count = ?, ready_count = 0,
             failed_count = 0, seed_artists_json = ?, generated_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        params.weekKey,
        params.ordered.length,
        params.seedNamesJson,
        params.now,
        params.now,
        params.discoveryId,
      );
    } else {
      db.prepare(
        `INSERT INTO weekly_discoveries (
           id, user_id, week_key, status, target_count, ready_count, failed_count,
           seed_artists_json, generated_at, updated_at
         ) VALUES (?, ?, ?, 'generating', ?, 0, 0, ?, ?, ?)`,
      ).run(
        params.discoveryId,
        params.userId,
        params.weekKey,
        params.ordered.length,
        params.seedNamesJson,
        params.now,
        params.now,
      );
    }

    const insertSlot = db.prepare(
      `INSERT INTO weekly_discovery_tracks (
         discovery_id, position, track_id, job_id, status, artist_name, artist_name_norm, track_title
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const upsertHistory = db.prepare(
      `INSERT INTO radio_history (user_id, context_key, track_key, artist_name_norm, used_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, context_key, track_key) DO UPDATE SET used_at = excluded.used_at`,
    );

    params.ordered.forEach((cand, idx) => {
      if (cand.trackId) {
        insertSlot.run(
          params.discoveryId,
          idx,
          cand.trackId,
          null,
          "ready",
          cand.artistName,
          cand.artistNameNorm,
          cand.title,
        );
      } else {
        insertSlot.run(
          params.discoveryId,
          idx,
          null,
          null,
          "pending",
          cand.artistName,
          cand.artistNameNorm,
          cand.title,
        );
        pendingSlots.push({ position: idx, candidate: cand });
      }
      upsertHistory.run(
        params.userId,
        params.contextKey,
        cand.trackKey,
        cand.artistNameNorm,
        params.now,
      );
    });
  });

  saveTx();
  return { oldPendingJobIds, pendingSlots };
}

export function cancelPendingJobs(
  jobIds: string[],
  errorMessage: string,
  now: number = nowSeconds(),
  db: Database.Database = getDb(),
): void {
  if (jobIds.length === 0) return;
  const cancelStmt = db.prepare(
    `UPDATE jobs
     SET status = 'failed', error_message = ?, completed_at = ?
     WHERE id = ? AND status = 'pending'`,
  );
  for (const jobId of jobIds) {
    cancelStmt.run(errorMessage, now, jobId);
  }
}

export function setWeeklySlotJobId(
  discoveryId: string,
  position: number,
  jobId: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE weekly_discovery_tracks SET job_id = ? WHERE discovery_id = ? AND position = ?",
  ).run(jobId, discoveryId, position);
}

export function listReadyWeeklyDiscoveryTrackIds(
  discoveryId: string,
  db: Database.Database = getDb(),
): Array<{ track_id: string }> {
  return db
    .prepare(
      `SELECT wdt.track_id
       FROM weekly_discovery_tracks wdt
       JOIN tracks t ON t.id = wdt.track_id
       WHERE wdt.discovery_id = ? AND wdt.status = 'ready' AND t.file_path IS NOT NULL
       ORDER BY wdt.position ASC`,
    )
    .all(discoveryId) as Array<{ track_id: string }>;
}

export function createPlaylistFromWeeklyDiscoveryTracks(
  params: {
    userId: string;
    name: string;
    description: string;
    trackIds: string[];
    now?: number;
  },
  db: Database.Database = getDb(),
): any {
  const playlistId = generateId();
  const now = params.now ?? nowSeconds();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO playlists (id, user_id, name, description, cover_path, is_radio, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(playlistId, params.userId, params.name, params.description, null, now);

    const insertPt = db.prepare(
      `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at)
       VALUES (?, ?, ?, ?)`,
    );

    params.trackIds.forEach((trackId, idx) => {
      insertPt.run(playlistId, trackId, idx, now);
      promoteTrackToLibraryInDb(trackId, db);
    });
  });

  tx();

  const created = db
    .prepare("SELECT * FROM playlists WHERE id = ?")
    .get(playlistId) as any;

  return {
    ...created,
    track_count: params.trackIds.length,
  };
}
