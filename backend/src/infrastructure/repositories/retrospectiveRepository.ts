import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";
import type {
  PeriodType,
  RetrospectivePayload,
} from "../../core/types/retrospective.js";
import { findUserRetrospectiveSnapshot } from "./retrospectiveSnapshotRepository.js";

export function fetchRawPlaysForRange(
  userId: string,
  startEpoch: number,
  endEpoch: number,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT p.*,
              COALESCE(t.cover_path, alb.cover_path) as cover_path,
              ar.cover_path as artist_cover_path,
              alb.cover_path as album_cover_path
       FROM plays p
       LEFT JOIN tracks t ON p.track_id = t.id
       LEFT JOIN albums alb ON p.album_id = alb.id
       LEFT JOIN artists ar ON p.artist_id = ar.id
       WHERE p.user_id = ? AND p.played_at >= ? AND p.played_at <= ?
       ORDER BY p.played_at ASC`,
    )
    .all(userId, startEpoch, endEpoch) as any[];
}

export function getPreviousSnapshotTotalSeconds(
  userId: string,
  periodType: PeriodType,
  prevKey: string,
  db: Database.Database = getDb(),
): number | null {
  const prevRow = findUserRetrospectiveSnapshot(userId, periodType, prevKey, db);
  if (!prevRow) return null;
  const prevPayload = JSON.parse(prevRow.payload_json) as RetrospectivePayload;
  return prevPayload.totals.totalSeconds;
}

export function countAlbumTracksById(
  albumIds: string[],
  db: Database.Database = getDb(),
): Map<string, number> {
  const map = new Map<string, number>();
  const stmt = db.prepare(
    `SELECT COUNT(*) as total_tracks FROM tracks WHERE album_id = ?`,
  );
  for (const albumId of albumIds) {
    if (!albumId || map.has(albumId)) continue;
    const row = stmt.get(albumId) as { total_tracks?: number } | undefined;
    if (row?.total_tracks && row.total_tracks > 0) {
      map.set(albumId, row.total_tracks);
    }
  }
  return map;
}

export function fetchMonthlyPlaysForArtists(
  userId: string,
  artistNames: string[],
  ranges: Array<{ month: string; startEpoch: number; endEpoch: number }>,
  db: Database.Database = getDb(),
): Array<{ month: string; plays: Array<{ artist_name: string; listened_seconds: number }> }> {
  if (artistNames.length === 0) return [];
  const placeholders = artistNames.map(() => "?").join(",");
  const monthStmt = db.prepare(`
    SELECT artist_name, listened_seconds FROM plays
    WHERE user_id = ? AND played_at >= ? AND played_at <= ? AND artist_name IN (${placeholders})
  `);

  return ranges.map((r) => ({
    month: r.month,
    plays: monthStmt.all(userId, r.startEpoch, r.endEpoch, ...artistNames) as Array<{
      artist_name: string;
      listened_seconds: number;
    }>,
  }));
}

export function insertRetrospectiveSnapshot(
  userId: string,
  periodType: PeriodType,
  periodKey: string,
  payload: RetrospectivePayload,
  generatedAt: number = Date.now(),
  db: Database.Database = getDb(),
): void {
  const id = `retro_${userId}_${periodType}_${periodKey}`;
  const payloadJson = JSON.stringify(payload);
  db.prepare(
    `INSERT INTO retrospective_snapshots (id, user_id, period_type, period_key, payload_json, generated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, period_type, period_key) DO NOTHING`,
  ).run(id, userId, periodType, periodKey, payloadJson, generatedAt);
}

export function updateArtistCoverPath(
  artistId: string,
  coverPath: string,
  db: Database.Database = getDb(),
): void {
  db.prepare("UPDATE artists SET cover_path = ? WHERE id = ?").run(
    coverPath,
    artistId,
  );
}

export function fetchDebugMockTracks(
  limit = 120,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      `SELECT t.id, t.title, a.id as artist_id, a.name as artist_name, a.cover_path as artist_cover_path,
              alb.id as album_id, alb.title as album_title, alb.year as album_year, alb.cover_path as album_cover_path,
              t.duration, COALESCE(t.cover_path, alb.cover_path) as cover_path
       FROM tracks t
       JOIN albums alb ON t.album_id = alb.id
       JOIN artists a ON alb.artist_id = a.id
       WHERE t.file_path IS NOT NULL
       ORDER BY a.id, alb.id, t.id
       LIMIT ?`,
    )
    .all(limit) as any[];
}
