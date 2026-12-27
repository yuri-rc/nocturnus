import type Database from "better-sqlite3";
import { findAlbumSummaryByArtistAndTitle } from "../../infrastructure/repositories/albumRepository.js";
import { listDownloadJobsByReleaseId } from "../../infrastructure/repositories/jobRepository.js";
import { listOwnedTracksForAlbum } from "../../infrastructure/repositories/releaseRepository.js";

export type TrackJobStatus =
  | "idle"
  | "pending"
  | "running"
  | "completed"
  | "failed";

export function formatReleaseDto(row: any) {
  const year = parseInt(String(row.release_date || "").slice(0, 4), 10) || 0;
  return {
    id: row.id,
    artistId: row.artist_id,
    artistName: row.artist_name || "Desconhecido",
    artistCover: row.artist_cover || null,
    title: row.title,
    releaseType: row.release_type || "album",
    releaseDate: row.release_date,
    year,
    coverUrl: row.cover_url || null,
    trackCount: row.track_count || 0,
    status: row.status || "new",
    downloadedAlbumId: row.downloaded_album_id || null,
    isRelease: true as const,
    isSeen: Boolean(row.seen_at),
    isDismissed: Boolean(row.dismissed_at),
    detectedAt: row.detected_at,
  };
}

export function buildTrackDownloadStatusMap(
  db: Database.Database,
  releaseId: string,
  artistName: string,
  albumTitle: string,
): Map<string, TrackJobStatus> {
  const map = new Map<string, TrackJobStatus>();
  const existingAlbum = findAlbumSummaryByArtistAndTitle(
    artistName,
    albumTitle,
    db,
  );

  if (existingAlbum) {
    const ownedTracks = listOwnedTracksForAlbum(existingAlbum.id, db);
    for (const t of ownedTracks) {
      if (t.isrc) map.set(`isrc:${t.isrc}`, "completed");
      map.set(`title:${String(t.title || "").toLowerCase().trim()}`, "completed");
    }
  }

  const jobs = listDownloadJobsByReleaseId(releaseId, db);
  for (const j of jobs) {
    let p: any;
    try {
      p = JSON.parse(j.payload);
    } catch {
      continue;
    }
    const q = p?.query || {};
    const status = (
      j.status === "pending" ||
      j.status === "running" ||
      j.status === "completed" ||
      j.status === "failed"
        ? j.status
        : "idle"
    ) as TrackJobStatus;

    const isrcKey = q.isrc ? `isrc:${q.isrc}` : null;
    const titleKey = q.title
      ? `title:${String(q.title).toLowerCase().trim()}`
      : null;

    if (isrcKey && !map.has(isrcKey)) map.set(isrcKey, status);
    if (titleKey && !map.has(titleKey)) map.set(titleKey, status);
  }
  return map;
}
