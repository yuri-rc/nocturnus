import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface PlayTrackMetadataRow {
  id: string;
  duration: number | null;
  title: string | null;
  album_id: string | null;
  album_title: string | null;
  album_year: number | null;
  artist_id: string | null;
  artist_name: string | null;
}

export function findTrackMetadataForPlay(
  trackId: string,
  db: Database.Database = getDb(),
): PlayTrackMetadataRow | null {
  const row = db
    .prepare(
      `SELECT t.id, t.duration, t.title, t.album_id,
              al.title as album_title, al.year as album_year, al.artist_id,
              ar.name as artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(trackId) as PlayTrackMetadataRow | undefined;
  return row || null;
}

export function findPlayIdByClientEventId(
  userId: string,
  clientEventId: string,
  db: Database.Database = getDb(),
): string | null {
  const row = db
    .prepare("SELECT id FROM plays WHERE user_id = ? AND client_event_id = ?")
    .get(userId, clientEventId) as { id: string } | undefined;
  return row?.id || null;
}

export function findPlayIdByPlayInstanceId(
  userId: string,
  playInstanceId: string,
  db: Database.Database = getDb(),
): string | null {
  const row = db
    .prepare("SELECT id FROM plays WHERE user_id = ? AND play_instance_id = ?")
    .get(userId, playInstanceId) as { id: string } | undefined;
  return row?.id || null;
}

export function findLatestPlayForTrack(
  userId: string,
  trackId: string,
  db: Database.Database = getDb(),
): { id: string; started_at: number; played_at: number } | null {
  const row = db
    .prepare(
      `SELECT id, started_at, played_at
       FROM plays
       WHERE user_id = ? AND track_id = ?
       ORDER BY played_at DESC
       LIMIT 1`,
    )
    .get(userId, trackId) as
    | { id: string; started_at: number; played_at: number }
    | undefined;
  return row || null;
}

export function mergePlayRecord(
  params: {
    id: string;
    listenedSeconds: number;
    completed: number;
    playedAt: number;
    startedAt: number;
  },
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `UPDATE plays
     SET listened_seconds = MAX(listened_seconds, ?),
         completed = MAX(completed, ?),
         played_at = MAX(played_at, ?),
         started_at = MIN(started_at, ?)
     WHERE id = ?`,
  ).run(
    params.listenedSeconds,
    params.completed,
    params.playedAt,
    params.startedAt,
    params.id,
  );
}

export function insertPlayAndIncrementTrack(
  params: {
    id: string;
    userId: string;
    trackId: string;
    deviceId: string | null;
    startedAt: number;
    playedAt: number;
    duration: number;
    listenedSeconds: number;
    completed: number;
    sourceType: string | null;
    playInstanceId: string | null;
    clientEventId: string | null;
    trackTitle: string;
    artistName: string;
    albumTitle: string;
    albumYear: number | null;
    albumId: string | null;
    artistId: string | null;
  },
  db: Database.Database = getDb(),
): void {
  db.prepare(
    `INSERT INTO plays (
      id, user_id, track_id, device_id, started_at, played_at,
      duration, listened_seconds, completed, source_type,
      play_instance_id, client_event_id,
      track_title, artist_name, album_title, album_year, album_id, artist_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.id,
    params.userId,
    params.trackId,
    params.deviceId,
    params.startedAt,
    params.playedAt,
    params.duration,
    params.listenedSeconds,
    params.completed,
    params.sourceType,
    params.playInstanceId,
    params.clientEventId,
    params.trackTitle,
    params.artistName,
    params.albumTitle,
    params.albumYear,
    params.albumId,
    params.artistId,
  );

  db.prepare(
    "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
  ).run(params.playedAt, params.trackId);
}

export function listUserPlays(
  userId: string,
  limit: number,
  offset: number,
  db: Database.Database = getDb(),
): { plays: any[]; total: number } {
  const plays = db
    .prepare(
      `SELECT p.*,
              COALESCE(t.title, p.track_title) as track_title,
              COALESCE(t.duration, p.duration) as track_duration
       FROM plays p
       LEFT JOIN tracks t ON t.id = p.track_id
       WHERE p.user_id = ?
       ORDER BY p.played_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(userId, limit, offset) as any[];
  const row = db
    .prepare("SELECT COUNT(*) as total FROM plays WHERE user_id = ?")
    .get(userId) as { total: number };
  return { plays, total: row.total };
}

export function getUserPlayStats(
  userId: string,
  db: Database.Database = getDb(),
): { totalPlays: number; totalTimeSeconds: number; topTracks: any[] } {
  const totalRow = db
    .prepare("SELECT COUNT(*) as count FROM plays WHERE user_id = ?")
    .get(userId) as { count: number };
  const timeRow = db
    .prepare(
      "SELECT SUM(listened_seconds) as total FROM plays WHERE user_id = ?",
    )
    .get(userId) as { total: number | null };
  const topTracks = db
    .prepare(
      `SELECT COALESCE(t.id, p.track_id) as id,
              COALESCE(t.title, p.track_title) as title,
              COUNT(p.id) as play_count,
              SUM(p.listened_seconds) as total_time
       FROM plays p
       LEFT JOIN tracks t ON t.id = p.track_id
       WHERE p.user_id = ?
       GROUP BY COALESCE(p.track_id, p.track_title || '::' || p.artist_name)
       ORDER BY play_count DESC
       LIMIT 10`,
    )
    .all(userId) as any[];

  return {
    totalPlays: totalRow.count,
    totalTimeSeconds: timeRow.total ?? 0,
    topTracks,
  };
}
