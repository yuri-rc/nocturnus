import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import { TidalRateLimitError } from "../../infrastructure/providers/tidal.js";
import { findAlbumByTitleAndArtistId } from "../../infrastructure/repositories/albumRepository.js";
import {
  countUnseenReleases,
  findReleaseCoreById,
  findReleaseTrackById,
  findReleaseWithArtistById,
  listOwnedTracksForAlbum,
  listReleasesByFilter,
  listReleaseTracks,
  markAllActiveReleasesSeen,
  releaseExistsById,
  updateReleaseDownloadStatus,
  upsertReleaseDismissed,
  upsertReleaseSeen,
} from "../../infrastructure/repositories/releaseRepository.js";
import {
  ConflictError,
  DomainError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  buildTrackDownloadStatusMap,
  formatReleaseDto,
} from "./releaseDtoHelpers.js";
import {
  isArtistReleaseSyncRunning,
  isoDateDaysAgo,
  isReleaseSyncRunning,
  syncReleases,
  syncSingleArtistReleases,
} from "./releaseSyncService.js";
import { upsertTrackJob } from "./trackDownloadEnqueueService.js";

export function listReleases(
  userId: string,
  query: {
    scope?: string;
    artistId?: string;
    includeSeen?: string;
    includeDismissed?: string;
  },
  db: Database.Database = getDb(),
) {
  const scope = query.scope || "home";
  const artistId = query.artistId ? String(query.artistId) : undefined;
  const includeSeen =
    query.includeSeen !== undefined
      ? String(query.includeSeen) === "true"
      : Boolean(artistId);
  const includeDismissed = String(query.includeDismissed) === "true";
  const windowCutoff = isoDateDaysAgo(config.releasesWindowDays);

  const rows = listReleasesByFilter(
    { userId, windowCutoff, scope, artistId, includeSeen, includeDismissed },
    db,
  );
  const unseenCount = countUnseenReleases(userId, windowCutoff, db);
  return { releases: rows.map(formatReleaseDto), unseenCount };
}

export function markAllReleasesSeen(
  userId: string,
  db: Database.Database = getDb(),
) {
  const windowCutoff = isoDateDaysAgo(config.releasesWindowDays);
  const updatedCount = markAllActiveReleasesSeen(
    userId,
    windowCutoff,
    nowSeconds(),
    db,
  );
  return { success: true, updatedCount };
}

export async function triggerGlobalReleaseSync(db: Database.Database = getDb()) {
  if (isReleaseSyncRunning()) {
    throw new ConflictError("Release sync already in progress");
  }
  try {
    return await syncReleases(db);
  } catch (err: any) {
    if (err?.message === "RELEASE_SYNC_IN_PROGRESS") {
      throw new ConflictError("Release sync already in progress");
    }
    throw new DomainError(err?.message || "Sync failed", 500);
  }
}

export async function triggerArtistReleaseSync(
  artistId: string,
  db: Database.Database = getDb(),
) {
  const id = String(artistId || "").trim();
  if (!id) throw new ValidationError("artistId is required");
  if (isArtistReleaseSyncRunning(id)) {
    throw new ConflictError("Artist release sync already in progress");
  }
  try {
    return await syncSingleArtistReleases(db, id);
  } catch (err: any) {
    if (err?.message === "ARTIST_NOT_FOUND") {
      throw new NotFoundError("Artist not found");
    }
    if (err?.message === "ARTIST_SYNC_IN_PROGRESS") {
      throw new ConflictError("Artist release sync already in progress");
    }
    if (
      err instanceof TidalRateLimitError ||
      String(err?.message).includes("429")
    ) {
      throw new RateLimitError(
        err instanceof TidalRateLimitError ? err.retryAfterSec : 60,
      );
    }
    throw new DomainError(err?.message || "Artist sync failed", 500);
  }
}

export function getReleaseDetail(
  userId: string,
  releaseId: string,
  db: Database.Database = getDb(),
) {
  const row = findReleaseWithArtistById(releaseId, userId, db);
  if (!row) throw new NotFoundError("Release not found");

  const rawTracks = listReleaseTracks(releaseId, db);
  const statusMap = buildTrackDownloadStatusMap(
    db,
    releaseId,
    row.artist_name || "",
    row.title || "",
  );

  const tracks = rawTracks.map((t) => {
    const byIsrc = t.isrc ? statusMap.get(`isrc:${t.isrc}`) : undefined;
    const byTitle = statusMap.get(
      `title:${String(t.title || "").toLowerCase().trim()}`,
    );
    return {
      id: t.id,
      releaseId: t.release_id,
      trackNumber: t.track_number,
      title: t.title,
      artistName: t.artist_name || row.artist_name || "Desconhecido",
      duration: t.duration || 0,
      isrc: t.isrc || null,
      downloadStatus: byIsrc || byTitle || "idle",
    };
  });

  return { ...formatReleaseDto(row), tracks };
}

export function markReleaseSeen(
  userId: string,
  releaseId: string,
  db: Database.Database = getDb(),
) {
  if (!releaseExistsById(releaseId, db)) {
    throw new NotFoundError("Release not found");
  }
  const seenAt = nowSeconds();
  upsertReleaseSeen(userId, releaseId, seenAt, db);
  return { success: true, seenAt };
}

export function dismissRelease(
  userId: string,
  releaseId: string,
  db: Database.Database = getDb(),
) {
  if (!releaseExistsById(releaseId, db)) {
    throw new NotFoundError("Release not found");
  }
  const dismissedAt = nowSeconds();
  upsertReleaseDismissed(userId, releaseId, dismissedAt, db);
  return { success: true, dismissedAt };
}

function buildReleaseTrackQuery(release: any, track: any) {
  const year =
    parseInt(String(release.release_date || "").slice(0, 4), 10) || undefined;
  return {
    artist: release.artist_name,
    trackArtist: track.artist_name || release.artist_name,
    title: track.title,
    album: release.title,
    isrc: track.isrc || undefined,
    duration: track.duration || undefined,
    trackNumber: track.track_number,
    year,
    albumCoverUrl: release.cover_url || undefined,
  };
}

export function downloadRelease(
  userId: string,
  releaseId: string,
  db: Database.Database = getDb(),
) {
  const release = findReleaseCoreById(releaseId, db);
  if (!release) throw new NotFoundError("Release not found");

  let tracks = listReleaseTracks(releaseId, db);
  if (!tracks.length) throw new NotFoundError("Release has no tracks");

  const totalTracks = tracks.length;
  let skipped = 0;
  const albumRow = findAlbumByTitleAndArtistId(
    release.title,
    release.artist_id,
    db,
  );

  if (albumRow) {
    const existing = listOwnedTracksForAlbum(albumRow.id, db);
    const titles = new Set(
      existing.map((r) => String(r.title || "").toLowerCase().trim()),
    );
    const isrcs = new Set(
      existing.map((r) => (r.isrc ? String(r.isrc) : "")).filter(Boolean),
    );
    const before = tracks.length;
    tracks = tracks.filter((t) => {
      const norm = String(t.title || "").toLowerCase().trim();
      if (titles.has(norm)) return false;
      if (t.isrc && isrcs.has(t.isrc)) return false;
      return true;
    });
    skipped = before - tracks.length;
  }

  const now = nowSeconds();
  const jobs = tracks.map((t) =>
    upsertTrackJob(userId, buildReleaseTrackQuery(release, t), { releaseId: release.id }, db),
  );

  const nextStatus =
    jobs.length === 0 && albumRow ? "downloaded" : "downloading";
  updateReleaseDownloadStatus(
    release.id,
    nextStatus,
    nextStatus === "downloaded" ? albumRow?.id || null : null,
    now,
    db,
  );
  upsertReleaseSeen(userId, release.id, now, db);

  return { releaseId: release.id, status: nextStatus, jobsCreated: jobs.length, skipped, totalTracks };
}

export function downloadReleaseTrack(
  userId: string,
  releaseId: string,
  trackId: string,
  db: Database.Database = getDb(),
) {
  const release = findReleaseCoreById(releaseId, db);
  if (!release) throw new NotFoundError("Release not found");

  const track = findReleaseTrackById(releaseId, trackId, db);
  if (!track) throw new NotFoundError("Release track not found");

  const job = upsertTrackJob(
    userId,
    buildReleaseTrackQuery(release, track),
    { releaseId: release.id },
    db,
  );
  upsertReleaseSeen(userId, release.id, nowSeconds(), db);
  return { releaseId: release.id, trackId: track.id, jobId: job.id, status: job.status };
}
