import type Database from "better-sqlite3";
import { listDownloadedLocalAlbumsSummary } from "../../infrastructure/repositories/albumRepository.js";
import {
  listArtistExternalLinksWithFollowStatus,
  listLocalArtistsWithFollowStatus,
} from "../../infrastructure/repositories/artistRepository.js";
import { listDownloadJobsByStatuses } from "../../infrastructure/repositories/jobRepository.js";
import { findLocalDownloadedTracksByIsrcsOrTitles } from "../../infrastructure/repositories/trackRepository.js";
import {
  getProviderNameFromRef,
  normLoose as normLooseIdentity,
  stripProviderPrefix,
} from "./catalogIdentityService.js";

type ExternalDownloadStatus = "downloaded" | "downloading" | "queued";

const norm = (value?: string | null) =>
  String(value || "")
    .trim()
    .toLowerCase();

const normLoose = (value?: string | null) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function mergeActiveStatus(
  current: "downloading" | "queued" | undefined,
  incoming: "downloading" | "queued",
): "downloading" | "queued" {
  if (current === "downloading" || incoming === "downloading") {
    return "downloading";
  }
  return "queued";
}

export function enrichExternalResults(
  db: Database.Database,
  externalAlbums: any[],
  externalTracks: any[],
  options?: { matchTracksByAlbumTitle?: string },
) {
  const activeJobs = listDownloadJobsByStatuses(["pending", "running"], db);
  const activeAlbumStatus = new Map<string, "downloading" | "queued">();
  const activeTrackByIsrc = new Map<string, "downloading" | "queued">();
  const activeTrackByKey = new Map<string, "downloading" | "queued">();

  for (const job of activeJobs) {
    let payload: any;
    try {
      payload = JSON.parse(job.payload);
    } catch {
      continue;
    }
    const q = payload?.query;
    if (!q) continue;

    const jobStatus: "downloading" | "queued" =
      job.status === "running" ? "downloading" : "queued";

    const albumTitle = norm(q.album);
    const mainArtist = norm(q.artist);
    const trackArtist = norm(q.trackArtist || q.artist);
    const trackTitle = norm(q.title);
    const isrc = norm(q.isrc);

    if (albumTitle && mainArtist) {
      const key = `${mainArtist}::${albumTitle}`;
      activeAlbumStatus.set(
        key,
        mergeActiveStatus(activeAlbumStatus.get(key), jobStatus),
      );
    }
    if (isrc) {
      activeTrackByIsrc.set(
        isrc,
        mergeActiveStatus(activeTrackByIsrc.get(isrc), jobStatus),
      );
    }
    if (trackTitle && mainArtist) {
      const key = `${mainArtist}::${trackTitle}`;
      activeTrackByKey.set(
        key,
        mergeActiveStatus(activeTrackByKey.get(key), jobStatus),
      );
    }
    if (trackTitle && trackArtist && trackArtist !== mainArtist) {
      const key = `${trackArtist}::${trackTitle}`;
      activeTrackByKey.set(
        key,
        mergeActiveStatus(activeTrackByKey.get(key), jobStatus),
      );
    }
  }

  const localAlbumByKey = new Map<
    string,
    { id: string; downloadedCount: number; unplayableCount: number }
  >();
  const localAlbumByLooseKey = new Map<
    string,
    { id: string; downloadedCount: number; unplayableCount: number }
  >();
  if (externalAlbums.length > 0) {
    for (const row of listDownloadedLocalAlbumsSummary(db)) {
      const ref = {
        id: row.id,
        downloadedCount: Number(row.downloaded_count || 0),
        unplayableCount: Number(row.unplayable_count || 0),
      };
      localAlbumByKey.set(`${norm(row.artist_name)}::${norm(row.title)}`, ref);
      localAlbumByLooseKey.set(
        `${normLoose(row.artist_name)}::${normLoose(row.title)}`,
        ref,
      );
    }
  }

  const localTrackByIsrc = new Map<string, { id: string; albumId: string }>();
  const localTrackByKey = new Map<string, { id: string; albumId: string }>();
  const trackIsrcs = Array.from(
    new Set(externalTracks.map((t) => norm(t.isrc)).filter(Boolean)),
  );
  const trackTitles = Array.from(
    new Set(externalTracks.map((t) => norm(t.title)).filter(Boolean)),
  );

  if (trackIsrcs.length > 0 || trackTitles.length > 0) {
    const localTracks = findLocalDownloadedTracksByIsrcsOrTitles(
      trackIsrcs,
      trackTitles,
      db,
    );
    const targetAlbumNorm = options?.matchTracksByAlbumTitle
      ? normLoose(options.matchTracksByAlbumTitle)
      : null;

    for (const row of localTracks) {
      if (targetAlbumNorm && normLoose(row.album_title) !== targetAlbumNorm) {
        continue;
      }
      const ref = { id: row.id, albumId: row.album_id };
      if (row.isrc) localTrackByIsrc.set(norm(row.isrc), ref);
      localTrackByKey.set(`${norm(row.artist_name)}::${norm(row.title)}`, ref);
    }
  }

  const albums = externalAlbums.map((al) => {
    const key = `${norm(al.artist)}::${norm(al.title)}`;
    const looseKey = `${normLoose(al.artist)}::${normLoose(al.title)}`;
    const activeStatus = activeAlbumStatus.get(key);
    const localAlbum =
      localAlbumByKey.get(key) ?? localAlbumByLooseKey.get(looseKey);
    const expectedTracks = Number(al.totalTracks || al.trackCount || 0);
    const isFullyDownloaded =
      Boolean(localAlbum) &&
      localAlbum!.unplayableCount === 0 &&
      (expectedTracks <= 0 || localAlbum!.downloadedCount >= expectedTracks);

    let downloadStatus: ExternalDownloadStatus | undefined;
    if (activeStatus) {
      downloadStatus = activeStatus;
    } else if (isFullyDownloaded) {
      downloadStatus = "downloaded";
    }

    return {
      ...al,
      ...(downloadStatus ? { downloadStatus } : {}),
      ...(localAlbum?.id ? { localAlbumId: localAlbum.id } : {}),
    };
  });

  const tracks = externalTracks.map((t) => {
    const isrc = norm(t.isrc);
    const key = `${norm(t.artist)}::${norm(t.title)}`;
    const activeStatus =
      (isrc ? activeTrackByIsrc.get(isrc) : undefined) ||
      activeTrackByKey.get(key);
    const localMatch =
      (isrc ? localTrackByIsrc.get(isrc) : undefined) ||
      localTrackByKey.get(key);

    let downloadStatus: ExternalDownloadStatus | undefined;
    if (activeStatus) {
      downloadStatus = activeStatus;
    } else if (localMatch) {
      downloadStatus = "downloaded";
    }

    return {
      ...t,
      ...(downloadStatus ? { downloadStatus } : {}),
      ...(localMatch
        ? { localAlbumId: localMatch.albumId, localTrackId: localMatch.id }
        : {}),
    };
  });

  return { albums, tracks };
}

export function enrichExternalArtists(
  db: Database.Database,
  externalArtists: any[],
  userId: string,
) {
  if (externalArtists.length === 0) return [];

  const localArtists = listLocalArtistsWithFollowStatus(userId, db);
  const extLinks = listArtistExternalLinksWithFollowStatus(userId, db);

  const byExtKey = new Map<string, { id: string; isFollowed: boolean }>();
  for (const link of extLinks) {
    byExtKey.set(`${link.provider}:${link.external_artist_id}`, {
      id: link.artist_id,
      isFollowed: Boolean(link.is_followed),
    });
  }

  const byNormName = new Map<string, { id: string; isFollowed: boolean }>();
  for (const ar of localArtists) {
    const k = normLooseIdentity(ar.name);
    if (k && !byNormName.has(k)) {
      byNormName.set(k, { id: ar.id, isFollowed: Boolean(ar.is_followed) });
    }
  }

  return externalArtists.map((a) => {
    let match: { id: string; isFollowed: boolean } | undefined;
    if (a.externalId) {
      const provider = getProviderNameFromRef(a.externalId);
      const rawId = stripProviderPrefix(a.externalId);
      match =
        byExtKey.get(`${provider}:${rawId}`) ||
        byExtKey.get(`${provider}:${a.externalId}`);
    }
    if (!match && a.name) {
      match = byNormName.get(normLooseIdentity(a.name));
    }
    return {
      ...a,
      externalId: a.externalId,
      ...(match
        ? {
            localArtistId: match.id,
            isFollowed: match.isFollowed,
            is_followed: match.isFollowed,
          }
        : {}),
    };
  });
}
