import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import {
  getAlbumTrackStats,
  listAlbumTracksWithMeta,
  listSavedAlbums as querySavedAlbums,
} from "../../infrastructure/repositories/albumRepository.js";
import { BadGatewayError, NotFoundError } from "../errors/domainErrors.js";
import { materializeAlbumForDownload } from "./albumMaterializationService.js";
import {
  computeAlbumAvailability,
  mergeAlbumTracklist,
  resolveAlbumRef,
} from "./catalogIdentityService.js";
import { parseDiscNumber } from "./discNumber.js";
import { getAlbumJobStatusMaps } from "./downloadJobStatusMapper.js";
import { deleteAlbum } from "./libraryService.js";
import { getPersistentAlbumCatalog } from "./persistentCatalogService.js";
import {
  getAlbumSavedStatus,
  saveAlbumForUser,
  unsaveAlbumForUser,
} from "./personalLibraryService.js";
import { upsertTrackJob } from "./trackDownloadEnqueueService.js";

async function loadAlbumCatalog(
  db: Database.Database,
  externalId: string | null,
  forceRefresh: boolean,
  shouldThrow: boolean,
  errorMessage: string,
) {
  if (!externalId) return null;
  try {
    return await getPersistentAlbumCatalog(db, externalId, { forceRefresh });
  } catch {
    if (shouldThrow) throw new BadGatewayError(errorMessage);
    return null;
  }
}

export function listSavedAlbums(
  userId: string,
  query: { search?: string; artistId?: string; limit?: string; offset?: string },
  db: Database.Database = getDb(),
) {
  const limit = Math.min(parseInt(query.limit || "20", 10) || 20, 1000);
  const offset = parseInt(query.offset || "0", 10) || 0;
  const { rows, total } = querySavedAlbums(
    { userId, search: query.search, artistId: query.artistId, limit, offset },
    db,
  );
  return { albums: rows, total, limit, offset };
}

export async function getAlbumDetail(
  userId: string,
  id: string,
  opts: { forceRefresh: boolean },
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  if (!resolved.localAlbumId && !resolved.externalId) {
    throw new NotFoundError("Not Found");
  }

  const localStats = resolved.localAlbumId
    ? getAlbumTrackStats(resolved.localAlbumId, db)
    : {
        total_tracks: 0,
        downloaded_tracks: 0,
        unplayable_tracks: 0,
        disc_count: 1,
      };

  const catalog = await loadAlbumCatalog(db, resolved.externalId, opts.forceRefresh, !resolved.albumRow, "Failed to load external album");

  const expectedTracks = Math.max(
    catalog?.tracks.length || 0,
    catalog?.album.totalTracks || 0,
    localStats.total_tracks,
  );
  const availability = computeAlbumAvailability({
    downloadedTracks: localStats.downloaded_tracks,
    unplayableTracks: localStats.unplayable_tracks,
    expectedTracks,
  });
  const missingTracksCount = Math.max(
    0,
    expectedTracks - localStats.downloaded_tracks,
  );
  const maxDiscFromCatalog = catalog?.tracks.reduce(
    (max, t) => Math.max(max, parseDiscNumber(t.discNumber)),
    1,
  );
  const saved = resolved.localAlbumId
    ? getAlbumSavedStatus(userId, resolved.localAlbumId, db)
    : { isSaved: false, savedAt: null };

  return {
    ...(resolved.albumRow || {}),
    id: resolved.localAlbumId || resolved.externalId,
    local_album_id: resolved.localAlbumId,
    external_id: resolved.externalId || resolved.albumRow?.external_id || null,
    artist_id:
      resolved.albumRow?.artist_id || catalog?.album.artistExternalId || null,
    artist_external_id: catalog?.album.artistExternalId || null,
    artist_name: resolved.albumRow?.artist_name || catalog?.album.artist || "",
    artist_cover: resolved.albumRow?.artist_cover || null,
    artist_image: catalog?.album.artistImage || null,
    title: resolved.albumRow?.title || catalog?.album.title || "",
    year: resolved.albumRow?.year ?? catalog?.album.year ?? null,
    release_date: catalog?.album.releaseDate || null,
    album_type: catalog?.album.albumType || "album",
    cover_path: resolved.albumRow?.cover_path || null,
    image: catalog?.album.image || null,
    total_tracks: expectedTracks,
    downloaded_tracks: localStats.downloaded_tracks,
    disc_count: Math.max(localStats.disc_count, maxDiscFromCatalog || 1),
    availability,
    missing_tracks_count: missingTracksCount,
    is_saved: saved.isSaved,
    saved_at: saved.savedAt,
  };
}

export function saveAlbum(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  const targetId = resolved.localAlbumId || id;
  const result = saveAlbumForUser(userId, targetId, db);
  if (!result) throw new NotFoundError("Album not found");
  return result;
}

export function unsaveAlbum(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  const targetId = resolved.localAlbumId || id;
  unsaveAlbumForUser(userId, targetId, db);
}

export async function getAlbumTracks(
  id: string,
  opts: { forceRefresh: boolean },
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  if (!resolved.localAlbumId && !resolved.externalId) {
    throw new NotFoundError("Not Found");
  }

  const localRows = resolved.localAlbumId
    ? listAlbumTracksWithMeta(resolved.localAlbumId, { ordered: true }, db)
    : [];

  const catalog = await loadAlbumCatalog(db, resolved.externalId, opts.forceRefresh, !resolved.localAlbumId, "Failed to load external album tracks");

  const { jobStatusByTrackId, jobStatusByKey } = getAlbumJobStatusMaps(db);
  const tracks = mergeAlbumTracklist({
    albumRef: resolved.localAlbumId || resolved.externalId || id,
    albumTitle: resolved.albumRow?.title || catalog?.album.title || "",
    artistId:
      resolved.albumRow?.artist_id || catalog?.album.artistExternalId || null,
    artistName: resolved.albumRow?.artist_name || catalog?.album.artist || "",
    localTracks: localRows,
    catalogTracks: catalog?.tracks || [],
    jobStatusByTrackId,
    jobStatusByKey,
  });

  return { tracks };
}

export async function downloadMissingAlbumTracks(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  if (!resolved.localAlbumId && !resolved.externalId) {
    throw new NotFoundError("Album not found");
  }

  const localRows = resolved.localAlbumId
    ? listAlbumTracksWithMeta(resolved.localAlbumId, { ordered: false }, db)
    : [];

  const catalog = await loadAlbumCatalog(db, resolved.externalId, false, !resolved.localAlbumId, "Failed to load external album tracks");

  const albumTitle = resolved.albumRow?.title || catalog?.album.title || "";
  const artistName =
    resolved.albumRow?.artist_name || catalog?.album.artist || "";
  const { jobStatusByTrackId, jobStatusByKey } = getAlbumJobStatusMaps(db);

  const unifiedTracks = mergeAlbumTracklist({
    albumRef: resolved.localAlbumId || resolved.externalId || id,
    albumTitle,
    artistId:
      resolved.albumRow?.artist_id || catalog?.album.artistExternalId || null,
    artistName,
    localTracks: localRows,
    catalogTracks: catalog?.tracks || [],
    jobStatusByTrackId,
    jobStatusByKey,
  });

  const materialized = materializeAlbumForDownload(db, {
    externalAlbumId: resolved.externalId || undefined,
    localAlbumId: resolved.localAlbumId || undefined,
    artistName,
    artistExternalId: catalog?.album.artistExternalId || undefined,
    artistImageUrl: catalog?.album.artistImage || undefined,
    albumTitle,
    year: resolved.albumRow?.year ?? catalog?.album.year ?? undefined,
    albumCoverUrl: catalog?.album.image || undefined,
    tracks: unifiedTracks.map((t) => ({
      title: t.title,
      artist: t.artist_name || artistName,
      duration: t.duration || undefined,
      isrc: t.isrc || undefined,
      externalId: t.external_track_id || undefined,
      trackNumber: t.track_number,
      discNumber: t.disc_number,
    })),
  });

  const missingPairs = unifiedTracks
    .map((t, idx) => ({ track: t, ref: materialized.tracks[idx] }))
    .filter(
      ({ track: t }) =>
        !t.is_downloaded &&
        !t.file_path &&
        t.download_status !== "queued" &&
        t.download_status !== "downloading",
    );

  const jobs = missingPairs.map(({ track: t, ref }) =>
    upsertTrackJob(
      userId,
      {
        artist: artistName,
        trackArtist: t.artist_name || artistName,
        title: t.title,
        album: albumTitle,
        isrc: t.isrc || undefined,
        externalId: t.external_track_id || undefined,
        externalAlbumId: resolved.externalId || undefined,
        duration: t.duration || undefined,
        trackNumber: t.track_number,
        discNumber: t.disc_number,
        year: resolved.albumRow?.year ?? catalog?.album.year ?? undefined,
        artistImageUrl: catalog?.album.artistImage || undefined,
        albumCoverUrl: catalog?.album.image || undefined,
      },
      {
        targetTrackId: ref?.localTrackId,
        targetAlbumId: materialized.albumId,
      },
      db,
    ),
  );

  return {
    localAlbumId: materialized.albumId,
    albumId: materialized.albumId,
    jobsCreated: jobs.length,
    jobs,
  };
}

export async function deleteAlbumByRef(
  id: string,
  db: Database.Database = getDb(),
) {
  const resolved = resolveAlbumRef(db, id);
  const targetId = resolved.localAlbumId || id;
  try {
    await deleteAlbum(targetId);
    return { success: true, message: "Album deleted successfully" };
  } catch (err: any) {
    throw new NotFoundError(err?.message || "Album not found");
  }
}
