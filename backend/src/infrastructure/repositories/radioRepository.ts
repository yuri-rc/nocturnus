import type Database from "better-sqlite3";
import { getDb, generateId, nowSeconds } from "../database/client.js";

export interface BlockedArtistRecord {
  user_id: string;
  artist_name_norm: string;
  artist_name: string;
  mbid: string | null;
  deezer_id: number | null;
  created_at: number;
}

export interface SimilarArtistCacheRow {
  source_artist_norm?: string;
  target_artist_norm: string;
  target_name: string;
  target_mbid: string | null;
  target_deezer_id: number | null;
  match_score: number;
  provider?: string;
}

export interface SimilarArtistUpsertInput {
  targetArtistNorm: string;
  targetName: string;
  targetMbid: string | null;
  targetDeezerId: number | null;
  matchScore: number;
  provider: string;
}

export interface RadioSlotCandidateInput {
  trackId?: string;
  artistName: string;
  artistNameNorm: string;
  title: string;
  trackKey: string;
}

export interface AutoplayTrackDbRow {
  id: string;
  album_id: string | null;
  artist_name: string | null;
  artist_cover: string | null;
  album_title: string | null;
  last_played_at: number | null;
  _artist_mbid?: string | null;
  _artist_deezer_id?: number | null;
  [key: string]: any;
}

export interface SlotCountsRow {
  total: number;
  ready_cnt: number | null;
  failed_cnt: number | null;
  pending_cnt: number | null;
}

const AUTOPLAY_SQL_CHUNK = 500;

const AUTOPLAY_BASE_SELECT = `
  SELECT t.*, al.title AS album_title,
         COALESCE(t.artist_name, ar.name) AS artist_name,
         ar.cover_path AS artist_cover,
         ar.mbid AS _artist_mbid,
         ar.deezer_id AS _artist_deezer_id
  FROM tracks t
  LEFT JOIN albums al ON al.id = t.album_id
  LEFT JOIN artists ar ON ar.id = al.artist_id
`;

export function promoteTrackToLibraryInDb(
  trackId: string,
  db: Database.Database = getDb(),
): void {
  const row = db
    .prepare(
      `SELECT t.id, t.album_id, al.artist_id
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       WHERE t.id = ?`,
    )
    .get(trackId) as
    | { id: string; album_id: string | null; artist_id: string | null }
    | undefined;

  if (!row) return;

  db.prepare(
    "UPDATE tracks SET origin = 'library' WHERE id = ? AND origin != 'library'",
  ).run(row.id);
  if (row.album_id) {
    db.prepare(
      "UPDATE albums SET origin = 'library' WHERE id = ? AND origin != 'library'",
    ).run(row.album_id);
  }
  if (row.artist_id) {
    db.prepare(
      "UPDATE artists SET origin = 'library' WHERE id = ? AND origin != 'library'",
    ).run(row.artist_id);
  }
}

export function listBlockedArtists(
  userId: string,
  db: Database.Database = getDb(),
): BlockedArtistRecord[] {
  return db
    .prepare(
      `SELECT user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at
       FROM user_blocked_artists
       WHERE user_id = ?
       ORDER BY created_at DESC`,
    )
    .all(userId) as BlockedArtistRecord[];
}

export function findLocalArtistIdentifiers(
  artistName: string,
  db: Database.Database = getDb(),
): { mbid: string | null; deezer_id: number | null } | undefined {
  return db
    .prepare(
      "SELECT mbid, deezer_id FROM artists WHERE LOWER(name) = LOWER(?) LIMIT 1",
    )
    .get(artistName) as
    | { mbid: string | null; deezer_id: number | null }
    | undefined;
}

export function upsertBlockedArtist(
  userId: string,
  norm: string,
  cleanName: string,
  mbid: string | null,
  deezerId: number | null,
  now: number = nowSeconds(),
  db: Database.Database = getDb(),
): BlockedArtistRecord {
  db.prepare(
    `INSERT INTO user_blocked_artists (user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, artist_name_norm) DO UPDATE SET
       artist_name = excluded.artist_name,
       mbid = COALESCE(excluded.mbid, user_blocked_artists.mbid),
       deezer_id = COALESCE(excluded.deezer_id, user_blocked_artists.deezer_id)`,
  ).run(userId, norm, cleanName, mbid, deezerId, now);

  return db
    .prepare(
      `SELECT user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at
       FROM user_blocked_artists
       WHERE user_id = ? AND artist_name_norm = ?`,
    )
    .get(userId, norm) as BlockedArtistRecord;
}

export function removeBlockedArtistFromUserRadios(
  userId: string,
  norm: string,
  db: Database.Database = getDb(),
): { affectedRadioIds: string[]; removedCount: number } {
  const affectedRadios = db
    .prepare(
      `SELECT DISTINCT ar.id AS radio_id
       FROM artist_radios ar
       JOIN artist_radio_tracks art ON art.radio_id = ar.id
       WHERE ar.user_id = ? AND art.artist_name_norm = ?`,
    )
    .all(userId, norm) as Array<{ radio_id: string }>;

  const delRes = db
    .prepare(
      `DELETE FROM artist_radio_tracks
       WHERE artist_name_norm = ?
         AND radio_id IN (SELECT id FROM artist_radios WHERE user_id = ?)`,
    )
    .run(norm, userId);

  return {
    affectedRadioIds: affectedRadios.map((r) => r.radio_id),
    removedCount: delRes.changes,
  };
}

export function removeBlockedArtistFromUserWeeklyDiscovery(
  userId: string,
  norm: string,
  now: number = nowSeconds(),
  db: Database.Database = getDb(),
): number {
  const hasWeeklyTable = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_discoveries'",
    )
    .get();
  if (!hasWeeklyTable) return 0;

  const userWeekly = db
    .prepare("SELECT id FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as { id: string } | undefined;
  if (!userWeekly) return 0;

  const pendingWeeklyJobs = db
    .prepare(
      `SELECT job_id FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ? AND status = 'pending' AND job_id IS NOT NULL`,
    )
    .all(userWeekly.id, norm) as Array<{ job_id: string }>;

  const weeklyDel = db
    .prepare(
      `DELETE FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ?`,
    )
    .run(userWeekly.id, norm);
  const removedWeeklyTracks = weeklyDel.changes;

  if (pendingWeeklyJobs.length > 0) {
    const cancelStmt = db.prepare(
      `UPDATE jobs
       SET status = 'failed', error_message = 'Artist blocked by user', completed_at = ?
       WHERE id = ? AND status = 'pending'`,
    );
    for (const pj of pendingWeeklyJobs) {
      cancelStmt.run(now, pj.job_id);
    }
  }

  if (removedWeeklyTracks > 0) {
    const counts = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_cnt,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt
         FROM weekly_discovery_tracks
         WHERE discovery_id = ?`,
      )
      .get(userWeekly.id) as SlotCountsRow;
    const ready = counts?.ready_cnt || 0;
    const failed = counts?.failed_cnt || 0;
    const pending = counts?.pending_cnt || 0;
    const total = counts?.total || 0;
    const status = pending > 0 ? "generating" : ready > 0 ? "ready" : "failed";
    db.prepare(
      `UPDATE weekly_discoveries
       SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
       WHERE id = ?`,
    ).run(total, ready, failed, status, now, userWeekly.id);
  }

  return removedWeeklyTracks;
}

export function deleteBlockedArtist(
  userId: string,
  norm: string,
  db: Database.Database = getDb(),
): boolean {
  const r = db
    .prepare(
      "DELETE FROM user_blocked_artists WHERE user_id = ? AND artist_name_norm = ?",
    )
    .run(userId, norm);
  return r.changes > 0;
}

export function getArtistDeezerId(
  artistId: string,
  db: Database.Database = getDb(),
): number | null {
  const existing = db
    .prepare("SELECT deezer_id FROM artists WHERE id = ?")
    .get(artistId) as { deezer_id: number | null } | undefined;
  return existing?.deezer_id ? Number(existing.deezer_id) : null;
}

export function setArtistDeezerIdIfNull(
  artistId: string,
  deezerId: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE artists SET deezer_id = ? WHERE id = ? AND deezer_id IS NULL",
  ).run(deezerId, artistId);
}

export function getCachedSimilarArtistsFromDb(
  sourceNorm: string,
  minFetchedAt: number,
  limit: number,
  db: Database.Database = getDb(),
): SimilarArtistCacheRow[] {
  return db
    .prepare(
      `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score, provider
       FROM artist_similarities
       WHERE source_artist_norm = ? AND fetched_at >= ?
       ORDER BY match_score DESC
       LIMIT ?`,
    )
    .all(sourceNorm, minFetchedAt, limit) as SimilarArtistCacheRow[];
}

export function getArtistEnrichmentState(
  sourceNorm: string,
  db: Database.Database = getDb(),
): { similarities_fetched_at: number | null } | undefined {
  return db
    .prepare(
      `SELECT similarities_fetched_at
       FROM artist_enrichment_state
       WHERE artist_norm = ?`,
    )
    .get(sourceNorm) as { similarities_fetched_at: number | null } | undefined;
}

export function listArtistEnrichmentStates(
  db: Database.Database = getDb(),
): Array<{ artist_norm: string; similarities_fetched_at: number | null }> {
  return db
    .prepare(
      `SELECT artist_norm, similarities_fetched_at
       FROM artist_enrichment_state`,
    )
    .all() as Array<{
    artist_norm: string;
    similarities_fetched_at: number | null;
  }>;
}

export function getArtistEnrichmentStatesForNorms(
  norms: string[],
  db: Database.Database = getDb(),
): Array<{ artist_norm: string; similarities_fetched_at: number | null }> {
  if (norms.length === 0) return [];
  const placeholders = norms.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT artist_norm, similarities_fetched_at
       FROM artist_enrichment_state
       WHERE artist_norm IN (${placeholders})`,
    )
    .all(...norms) as Array<{
    artist_norm: string;
    similarities_fetched_at: number | null;
  }>;
}

export function saveSimilarArtistsAndEnrichmentState(
  sourceNorm: string,
  items: SimilarArtistUpsertInput[],
  fetchedAt: number = nowSeconds(),
  db: Database.Database = getDb(),
): void {
  const tx = db.transaction((list: SimilarArtistUpsertInput[]) => {
    if (list.length > 0) {
      const upsert = db.prepare(
        `INSERT INTO artist_similarities (
           source_artist_norm, target_artist_norm, target_name,
           target_mbid, target_deezer_id, match_score, provider, fetched_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_artist_norm, target_artist_norm) DO UPDATE SET
           target_name = excluded.target_name,
           target_mbid = COALESCE(excluded.target_mbid, artist_similarities.target_mbid),
           target_deezer_id = COALESCE(excluded.target_deezer_id, artist_similarities.target_deezer_id),
           match_score = excluded.match_score,
           provider = excluded.provider,
           fetched_at = excluded.fetched_at`,
      );
      for (const it of list) {
        upsert.run(
          sourceNorm,
          it.targetArtistNorm,
          it.targetName,
          it.targetMbid,
          it.targetDeezerId,
          it.matchScore,
          it.provider,
          fetchedAt,
        );
      }
    }
    db.prepare(
      `INSERT INTO artist_enrichment_state (artist_norm, similarities_fetched_at)
       VALUES (?, ?)
       ON CONFLICT(artist_norm) DO UPDATE SET
         similarities_fetched_at = excluded.similarities_fetched_at`,
    ).run(sourceNorm, fetchedAt);
  });
  tx(items);
}

export function updateSimilarTargetDeezerId(
  targetArtistNorm: string,
  deezerId: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE artist_similarities SET target_deezer_id = ? WHERE target_artist_norm = ? AND target_deezer_id IS NULL",
  ).run(deezerId, targetArtistNorm);
}

export function getArtistRadioRow(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
): any {
  return db
    .prepare("SELECT * FROM artist_radios WHERE user_id = ? AND artist_id = ?")
    .get(userId, artistId);
}

export function getArtistSummaryById(
  artistId: string,
  db: Database.Database = getDb(),
):
  | {
      id: string;
      name: string;
      cover_path: string | null;
      mbid: string | null;
      deezer_id: number | null;
    }
  | undefined {
  return db
    .prepare(
      "SELECT id, name, cover_path, mbid, deezer_id FROM artists WHERE id = ?",
    )
    .get(artistId) as
    | {
        id: string;
        name: string;
        cover_path: string | null;
        mbid: string | null;
        deezer_id: number | null;
      }
    | undefined;
}

export function getReadyRadioTrackRows(
  radioId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT art.position, art.track_id, art.job_id, art.status AS slot_status,
              art.artist_name AS slot_artist_name, art.artist_name_norm, art.track_title,
              t.id, t.album_id, t.title, t.file_path, t.track_number, t.duration,
              t.isrc, t.cover_path, t.artist_name, t.origin,
              al.title AS album_title, al.year AS album_year, al.cover_path AS album_cover,
              al.artist_id AS track_artist_id, ar.name AS album_artist_name, ar.cover_path AS artist_cover
       FROM artist_radio_tracks art
       LEFT JOIN tracks t ON t.id = art.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE art.radio_id = ? AND art.status = 'ready' AND t.id IS NOT NULL AND t.file_path IS NOT NULL
       ORDER BY art.position ASC`,
    )
    .all(radioId) as any[];
}

export function getRadioSlotCounts(
  radioId: string,
  db: Database.Database = getDb(),
): SlotCountsRow {
  return db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_cnt,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt
       FROM artist_radio_tracks
       WHERE radio_id = ?`,
    )
    .get(radioId) as SlotCountsRow;
}

export function updateRadioCounters(
  radioId: string,
  total: number,
  ready: number,
  failed: number,
  status: "generating" | "ready" | "failed",
  updatedAt: number = nowSeconds(),
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE artist_radios
     SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(total, ready, failed, status, updatedAt, radioId);
}

export function findRadioSlotByJobId(
  jobId: string,
  db: Database.Database = getDb(),
): { radio_id: string; position: number } | undefined {
  return db
    .prepare(
      "SELECT radio_id, position FROM artist_radio_tracks WHERE job_id = ?",
    )
    .get(jobId) as { radio_id: string; position: number } | undefined;
}

export function markRadioSlotReady(
  radioId: string,
  position: number,
  trackId: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE artist_radio_tracks
     SET track_id = ?, status = 'ready'
     WHERE radio_id = ? AND position = ?`,
  ).run(trackId, radioId, position);
}

export function markRadioSlotFailed(
  radioId: string,
  position: number,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE artist_radio_tracks
     SET status = 'failed'
     WHERE radio_id = ? AND position = ?`,
  ).run(radioId, position);
}

export function getRadioHistoryRows(
  userId: string,
  contextKey: string,
  limit = 200,
  db: Database.Database = getDb(),
): Array<{ track_key: string; artist_name_norm: string; used_at: number }> {
  return db
    .prepare(
      `SELECT track_key, artist_name_norm, used_at
       FROM radio_history
       WHERE user_id = ? AND context_key = ?
       ORDER BY used_at DESC
       LIMIT ?`,
    )
    .all(userId, contextKey, limit) as Array<{
    track_key: string;
    artist_name_norm: string;
    used_at: number;
  }>;
}

export function listArtistTracksOnDisk(
  artistId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.id, t.title, t.duration, t.isrc, COALESCE(t.artist_name, ar.name) AS artist_name,
              al.title AS album_title, COALESCE(t.play_count, 0) AS play_count
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE al.artist_id = ? AND t.file_path IS NOT NULL`,
    )
    .all(artistId) as any[];
}

export function listLibraryArtistsBasic(
  db: Database.Database = getDb(),
): Array<{ id: string; name: string }> {
  return db
    .prepare("SELECT id, name FROM artists WHERE origin = 'library'")
    .all() as Array<{ id: string; name: string }>;
}

export function listAllDiskTrackKeysSummary(
  db: Database.Database = getDb(),
): Array<{ id: string; title: string; artist_name: string }> {
  return db
    .prepare(
      `SELECT t.id, t.title, COALESCE(t.artist_name, ar.name) AS artist_name
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL`,
    )
    .all() as Array<{ id: string; title: string; artist_name: string }>;
}

export function listArtistsWithTracksOnDisk(
  db: Database.Database = getDb(),
): Array<{ id: string; name: string }> {
  return db
    .prepare(
      `SELECT DISTINCT ar.id, ar.name
       FROM artists ar
       JOIN albums al ON al.artist_id = ar.id
       JOIN tracks t ON t.album_id = al.id
       WHERE t.file_path IS NOT NULL`,
    )
    .all() as Array<{ id: string; name: string }>;
}

export function saveArtistRadioAndSlots<T extends RadioSlotCandidateInput>(
  params: {
    radioId: string;
    existing: boolean;
    userId: string;
    artistId: string;
    contextKey: string;
    featuredArtists: string[];
    ordered: T[];
    now: number;
  },
  db: Database.Database = getDb(),
): Array<{ position: number; candidate: T }> {
  const pendingSlots: Array<{ position: number; candidate: T }> = [];

  const saveTx = db.transaction(() => {
    if (!params.existing) {
      db.prepare(
        `INSERT INTO artist_radios (
           id, user_id, artist_id, status, target_count, ready_count, failed_count,
           featured_artists_json, generated_at, updated_at
         ) VALUES (?, ?, ?, 'generating', ?, 0, 0, ?, ?, ?)`,
      ).run(
        params.radioId,
        params.userId,
        params.artistId,
        params.ordered.length,
        JSON.stringify(params.featuredArtists),
        params.now,
        params.now,
      );
    } else {
      db.prepare("DELETE FROM artist_radio_tracks WHERE radio_id = ?").run(
        params.radioId,
      );
      db.prepare(
        `UPDATE artist_radios
         SET status = 'generating', target_count = ?, ready_count = 0, failed_count = 0,
             featured_artists_json = ?, generated_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        params.ordered.length,
        JSON.stringify(params.featuredArtists),
        params.now,
        params.now,
        params.radioId,
      );
    }

    const insertSlot = db.prepare(
      `INSERT INTO artist_radio_tracks (
         radio_id, position, track_id, job_id, status, artist_name, artist_name_norm, track_title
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
          params.radioId,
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
          params.radioId,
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
  return pendingSlots;
}

export function setRadioSlotJobId(
  radioId: string,
  position: number,
  jobId: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE artist_radio_tracks SET job_id = ? WHERE radio_id = ? AND position = ?",
  ).run(jobId, radioId, position);
}

export function listReadyRadioTrackIds(
  radioId: string,
  db: Database.Database = getDb(),
): Array<{ track_id: string }> {
  return db
    .prepare(
      `SELECT art.track_id
       FROM artist_radio_tracks art
       JOIN tracks t ON t.id = art.track_id
       WHERE art.radio_id = ? AND art.status = 'ready' AND t.file_path IS NOT NULL
       ORDER BY art.position ASC`,
    )
    .all(radioId) as Array<{ track_id: string }>;
}

export function createPlaylistFromRadioTracks(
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

// --- Autoplay queries ---

export function listTrackTitlesAndArtistsByIds(
  ids: string[],
  db: Database.Database = getDb(),
): Array<{ title: string | null; artist_name: string | null }> {
  const rows: Array<{ title: string | null; artist_name: string | null }> = [];
  for (let i = 0; i < ids.length; i += AUTOPLAY_SQL_CHUNK) {
    const chunk = ids.slice(i, i + AUTOPLAY_SQL_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const part = db
      .prepare(
        `SELECT t.title, COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id IN (${placeholders})`,
      )
      .all(...chunk) as Array<{
      title: string | null;
      artist_name: string | null;
    }>;
    rows.push(...part);
  }
  return rows;
}

export function listSeedTrackArtistRows(
  seedTrackIds: string[],
  db: Database.Database = getDb(),
): Array<{
  id: string;
  album_id: string | null;
  artist_name: string | null;
  artist_id: string | null;
}> {
  const rows: Array<{
    id: string;
    album_id: string | null;
    artist_name: string | null;
    artist_id: string | null;
  }> = [];
  for (let i = 0; i < seedTrackIds.length; i += AUTOPLAY_SQL_CHUNK) {
    const chunk = seedTrackIds.slice(i, i + AUTOPLAY_SQL_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const part = db
      .prepare(
        `SELECT t.id, t.album_id, COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.id AS artist_id
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id IN (${placeholders})`,
      )
      .all(...chunk) as Array<{
      id: string;
      album_id: string | null;
      artist_name: string | null;
      artist_id: string | null;
    }>;
    rows.push(...part);
  }
  return rows;
}

export function listLocalArtistNamesOnDisk(
  db: Database.Database = getDb(),
): Array<{ name: string | null }> {
  return db
    .prepare(
      `SELECT DISTINCT COALESCE(t.artist_name, ar.name) AS name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL`,
    )
    .all() as Array<{ name: string | null }>;
}

export function listDirectSimilarities(
  seedNorms: string[],
  minFetchedAt: number,
  db: Database.Database = getDb(),
): Array<{
  source_artist_norm: string;
  target_artist_norm: string;
  target_name: string;
  target_mbid: string | null;
  target_deezer_id: number | null;
  match_score: number;
}> {
  if (seedNorms.length === 0) return [];
  const placeholders = seedNorms.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
       FROM artist_similarities
       WHERE source_artist_norm IN (${placeholders}) AND fetched_at >= ?
       ORDER BY match_score DESC`,
    )
    .all(...seedNorms, minFetchedAt) as any[];
}

export function listReverseSimilarities(
  seedNorms: string[],
  minFetchedAt: number,
  db: Database.Database = getDb(),
): Array<{
  source_artist_norm: string;
  target_artist_norm: string;
  target_name: string;
  target_mbid: string | null;
  target_deezer_id: number | null;
  match_score: number;
}> {
  if (seedNorms.length === 0) return [];
  const placeholders = seedNorms.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
       FROM artist_similarities
       WHERE target_artist_norm IN (${placeholders}) AND fetched_at >= ?
       ORDER BY match_score DESC`,
    )
    .all(...seedNorms, minFetchedAt) as any[];
}

export function listBridgeSimilaritiesForChunk(
  neighborNormsChunk: string[],
  minFetchedAt: number,
  db: Database.Database = getDb(),
): Array<{
  source_artist_norm: string;
  target_artist_norm: string;
  target_name: string;
  target_mbid: string | null;
  target_deezer_id: number | null;
  match_score: number;
}> {
  if (neighborNormsChunk.length === 0) return [];
  const ph = neighborNormsChunk.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
       FROM artist_similarities
       WHERE (target_artist_norm IN (${ph}) OR source_artist_norm IN (${ph}))
         AND fetched_at >= ?`,
    )
    .all(...neighborNormsChunk, ...neighborNormsChunk, minFetchedAt) as any[];
}

export function listAllTracksOnDiskForAutoplay(
  db: Database.Database = getDb(),
): AutoplayTrackDbRow[] {
  return db
    .prepare(
      `${AUTOPLAY_BASE_SELECT}
       WHERE t.file_path IS NOT NULL
       ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()`,
    )
    .all() as AutoplayTrackDbRow[];
}

export function listSameArtistTracksOnDiskForAutoplay(
  artistIds: string[],
  artistNamesLower: string[],
  db: Database.Database = getDb(),
): AutoplayTrackDbRow[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (artistIds.length > 0) {
    conditions.push(`ar.id IN (${artistIds.map(() => "?").join(", ")})`);
    params.push(...artistIds);
  }
  if (artistNamesLower.length > 0) {
    conditions.push(
      `LOWER(COALESCE(t.artist_name, ar.name)) IN (${artistNamesLower.map(() => "?").join(", ")})`,
    );
    params.push(...artistNamesLower);
  }
  if (conditions.length === 0) return [];

  return db
    .prepare(
      `${AUTOPLAY_BASE_SELECT}
       WHERE t.file_path IS NOT NULL
         AND (${conditions.join(" OR ")})
       ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()`,
    )
    .all(...params) as AutoplayTrackDbRow[];
}
