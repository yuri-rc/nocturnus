import type Database from "better-sqlite3";
import { generateId, nowSeconds } from "../database/client.js";

export interface PendingReleaseRow {
  id: string;
  artist_id: string;
  title: string;
  normalized_title: string;
}

export interface ArtistDownloadedAlbumRow {
  id: string;
  title: string;
  track_count: number;
}

export interface ReleaseSyncArtistRow {
  id: string;
  name: string;
}

export interface ReleaseToInsert {
  externalId: string;
  title: string;
  normalizedTitle: string;
  releaseType: "album" | "ep" | "single";
  releaseDate: string;
  coverUrl?: string;
}

export interface ReleaseTrackToInsert {
  trackNumber: number;
  title: string;
  artistName?: string;
  duration?: number;
  isrc?: string;
  externalTrackId?: string;
}

export function deleteExpiredReleases(
  db: Database.Database,
  retentionCutoffIso: string,
): number {
  const res = db
    .prepare(
      `DELETE FROM releases
       WHERE release_date < ?
         AND status != 'downloading'`,
    )
    .run(retentionCutoffIso);
  return res.changes;
}

export function listPendingReleases(
  db: Database.Database,
): PendingReleaseRow[] {
  return db
    .prepare(
      `SELECT id, artist_id, title, normalized_title
       FROM releases
       WHERE status IN ('new', 'downloading')`,
    )
    .all() as PendingReleaseRow[];
}

export function listArtistDownloadedAlbums(
  db: Database.Database,
  artistId: string,
): ArtistDownloadedAlbumRow[] {
  return db
    .prepare(
      `SELECT al.id, al.title, COUNT(t.id) AS track_count
       FROM albums al
       JOIN tracks t ON t.album_id = al.id AND t.file_path IS NOT NULL
       WHERE al.artist_id = ?
       GROUP BY al.id
       HAVING COUNT(t.id) > 0`,
    )
    .all(artistId) as ArtistDownloadedAlbumRow[];
}

export function countActiveDownloadJobsForRelease(
  db: Database.Database,
  releaseId: string,
  excludeJobId?: string,
): number {
  if (excludeJobId !== undefined) {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM jobs
         WHERE type = 'download'
           AND status IN ('pending', 'running')
           AND (? IS NULL OR id != ?)
           AND json_extract(payload, '$.releaseId') = ?`,
      )
      .get(excludeJobId, excludeJobId, releaseId) as
      | { cnt: number }
      | undefined;
    return row?.cnt || 0;
  }
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM jobs
       WHERE type = 'download'
         AND status IN ('pending', 'running')
         AND json_extract(payload, '$.releaseId') = ?`,
    )
    .get(releaseId) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function markReleaseDownloaded(
  db: Database.Database,
  releaseId: string,
  albumId: string,
  updatedAt: number = nowSeconds(),
): void {
  db.prepare(
    `UPDATE releases
     SET status = 'downloaded', downloaded_album_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(albumId, updatedAt, releaseId);
}

export function findReleaseStatusById(
  db: Database.Database,
  releaseId: string,
): { id: string; track_count: number; status: string } | undefined {
  return db
    .prepare(`SELECT id, track_count, status FROM releases WHERE id = ?`)
    .get(releaseId) as
    | { id: string; track_count: number; status: string }
    | undefined;
}

export function countDownloadedTracksInAlbum(
  db: Database.Database,
  albumId: string,
): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM tracks
       WHERE album_id = ? AND file_path IS NOT NULL`,
    )
    .get(albumId) as { cnt: number } | undefined;
  return row?.cnt || 0;
}

export function listSavedArtistsForReleaseSync(
  db: Database.Database,
  providerName: string,
): ReleaseSyncArtistRow[] {
  return db
    .prepare(
      `SELECT DISTINCT a.id, a.name
       FROM artists a
       JOIN user_saved_artists usa ON usa.artist_id = a.id
       LEFT JOIN artist_external_ids aei
         ON aei.artist_id = a.id AND aei.provider = ?
       ORDER BY COALESCE(aei.last_checked_at, 0) ASC, a.name ASC`,
    )
    .all(providerName) as ReleaseSyncArtistRow[];
}

export function findArtistForReleaseSync(
  db: Database.Database,
  artistId: string,
): ReleaseSyncArtistRow | undefined {
  return db
    .prepare(`SELECT id, name FROM artists WHERE id = ?`)
    .get(artistId) as ReleaseSyncArtistRow | undefined;
}

export function getCachedExternalArtistId(
  db: Database.Database,
  artistId: string,
  providerName: string,
): string | null {
  const row = db
    .prepare(
      `SELECT external_artist_id
       FROM artist_external_ids
       WHERE artist_id = ? AND provider = ?`,
    )
    .get(artistId, providerName) as { external_artist_id: string } | undefined;
  return row ? row.external_artist_id : null;
}

export function upsertExternalArtistId(
  db: Database.Database,
  params: {
    artistId: string;
    provider: string;
    externalArtistId: string;
    matchedName: string;
    timestamp?: number;
  },
): void {
  const ts = params.timestamp ?? nowSeconds();
  db.prepare(
    `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at, last_checked_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(artist_id, provider) DO UPDATE SET
       external_artist_id = excluded.external_artist_id,
       matched_name = excluded.matched_name,
       updated_at = excluded.updated_at,
       last_checked_at = excluded.last_checked_at`,
  ).run(
    params.artistId,
    params.provider,
    params.externalArtistId,
    params.matchedName,
    ts,
    ts,
  );
}

export function touchExternalArtistLastChecked(
  db: Database.Database,
  artistId: string,
  provider: string,
  checkedAt: number = nowSeconds(),
): void {
  db.prepare(
    `UPDATE artist_external_ids
     SET last_checked_at = ?
     WHERE artist_id = ? AND provider = ?`,
  ).run(checkedAt, artistId, provider);
}

export function releaseExists(
  db: Database.Database,
  provider: string,
  externalId: string,
): boolean {
  const row = db
    .prepare(`SELECT id FROM releases WHERE provider = ? AND external_id = ?`)
    .get(provider, externalId);
  return Boolean(row);
}

export function listArtistAlbumTitles(
  db: Database.Database,
  artistId: string,
): string[] {
  const rows = db
    .prepare(`SELECT title FROM albums WHERE artist_id = ?`)
    .all(artistId) as Array<{ title: string }>;
  return rows.map((r) => r.title);
}

export function insertReleaseWithTracks(
  db: Database.Database,
  params: {
    artistId: string;
    provider: string;
    release: ReleaseToInsert;
    tracks: ReleaseTrackToInsert[];
  },
): string {
  const tx = db.transaction((): string => {
    const releaseId = generateId();
    const now = nowSeconds();
    db.prepare(
      `INSERT INTO releases (
         id, artist_id, provider, external_id, title, normalized_title,
         release_type, release_date, cover_url, track_count, status,
         detected_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    ).run(
      releaseId,
      params.artistId,
      params.provider,
      params.release.externalId,
      params.release.title,
      params.release.normalizedTitle,
      params.release.releaseType,
      params.release.releaseDate,
      params.release.coverUrl || null,
      params.tracks.length,
      now,
      now,
    );

    const insertTrackStmt = db.prepare(
      `INSERT INTO release_tracks (
         id, release_id, track_number, title, artist_name, duration, isrc, external_track_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const tr of params.tracks) {
      insertTrackStmt.run(
        generateId(),
        releaseId,
        tr.trackNumber,
        tr.title,
        tr.artistName || null,
        tr.duration ?? null,
        tr.isrc || null,
        tr.externalTrackId || null,
      );
    }

    return releaseId;
  });

  return tx();
}
