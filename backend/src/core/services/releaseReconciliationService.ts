import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { nowSeconds } from "../../infrastructure/database/client.js";
import {
  countActiveDownloadJobsForRelease,
  countDownloadedTracksInAlbum,
  deleteExpiredReleases,
  findReleaseStatusById,
  listArtistDownloadedAlbums,
  listPendingReleases,
  markReleaseDownloaded,
} from "../../infrastructure/repositories/releaseSyncRepository.js";

export function normalizeReleaseTitle(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(
      /\s*[\(\[]\s*(deluxe|explicit|clean|remaster(?:ed)?|expanded|bonus(?:\s+track)?|special|anniversary|collector'?s?)[^\)\]]*[\)\]]/gi,
      "",
    )
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isoDateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function purgeExpiredReleases(
  db: Database.Database,
  retentionDays: number = config.releasesRetentionDays,
): number {
  const retentionCutoff = isoDateDaysAgo(retentionDays);
  return deleteExpiredReleases(db, retentionCutoff);
}

export function reconcileReleasesWithLibrary(db: Database.Database): number {
  const pendingReleases = listPendingReleases(db);
  if (!pendingReleases.length) return 0;

  let reconciled = 0;
  const now = nowSeconds();

  for (const rel of pendingReleases) {
    const activeJobs = countActiveDownloadJobsForRelease(db, rel.id);
    if (activeJobs > 0) continue;

    const artistAlbums = listArtistDownloadedAlbums(db, rel.artist_id);
    const match = artistAlbums.find(
      (al) =>
        al.title.toLowerCase().trim() === rel.title.toLowerCase().trim() ||
        normalizeReleaseTitle(al.title) === rel.normalized_title,
    );

    if (match) {
      markReleaseDownloaded(db, rel.id, match.id, now);
      reconciled++;
    }
  }

  return reconciled;
}

export function reconcileReleaseAfterTrackDownload(
  db: Database.Database,
  releaseId: string | undefined,
  albumId: string | undefined,
  completedJobId?: string,
): void {
  if (!releaseId || !albumId) return;

  const rel = findReleaseStatusById(db, releaseId);
  if (!rel || rel.status === "downloaded") return;

  const activeJobs = countActiveDownloadJobsForRelease(
    db,
    releaseId,
    completedJobId,
  );
  if (activeJobs > 0) return;

  const albumTracksCount = countDownloadedTracksInAlbum(db, albumId);
  if (albumTracksCount >= Math.max(1, rel.track_count)) {
    markReleaseDownloaded(db, releaseId, albumId, nowSeconds());
  }
}
