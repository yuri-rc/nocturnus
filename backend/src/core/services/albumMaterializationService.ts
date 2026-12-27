import path from "path";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { nowSeconds } from "../../infrastructure/database/client.js";
import {
  findAlbumByArtistAndTitle,
  findAlbumByExternalId,
  findAlbumById,
  findArtistByNameInsensitive,
  findArtistOriginById,
  insertLibraryAlbum,
  insertLibraryArtist,
  insertPendingTrack,
  listAlbumTracksForMaterialization,
  listCatalogAlbumsByTitleNorm,
  promoteArtistToLibrary,
  updateAlbumMetadataAndPromote,
  updateTrackMetadataAndPromote,
} from "../../infrastructure/repositories/albumMaterializationRepository.js";
import { type DomainEventBus, domainEventBus } from "../events/eventBus.js";
import {
  ensureAlbumCoverCachedAsync,
  findMatchingTrack,
  type MaterializeAlbumInput,
  type MaterializeAlbumResult,
  type MaterializeAlbumTrackInput,
  type MaterializedTrackRef,
  type MaterializeSingleTrackInput,
} from "./albumMaterializationHelpers.js";
import { extractPrimaryArtist } from "./artistName.js";
import { materializeArtistForAction, normLoose } from "./catalogIdentityService.js";
import { parseDiscNumber } from "./discNumber.js";
import { getPersistentAlbumCatalog } from "./persistentCatalogService.js";

export {
  ensureAlbumCoverCachedAsync,
  type MaterializeAlbumInput,
  type MaterializeAlbumResult,
  type MaterializeAlbumTrackInput,
  type MaterializedTrackRef,
  type MaterializeSingleTrackInput,
};

export interface MaterializeAlbumOptions {
  eventBus?: Pick<DomainEventBus, "emit">;
}

export function materializeAlbumForDownload(
  db: Database.Database,
  params: MaterializeAlbumInput,
  options?: MaterializeAlbumOptions,
): MaterializeAlbumResult {
  const eventBus = options?.eventBus ?? domainEventBus;
  const primaryArtist = extractPrimaryArtist(params.artistName) || params.artistName.trim() || "Unknown";
  const albumTitle = params.albumTitle.trim() || "Unknown";
  const externalAlbumId = params.externalAlbumId?.trim() || null;
  const localAlbumIdInput = params.localAlbumId?.trim() || null;
  const artistExternalId = params.artistExternalId?.trim() || null;
  const now = nowSeconds();
  let warmupArtist: { name: string; id: string } | null = null;
  let needsCoverWarmup = false;

  const tx = db.transaction((): MaterializeAlbumResult => {
    let artistId: string;
    if (artistExternalId) {
      artistId = materializeArtistForAction(db, {
        externalId: artistExternalId,
        name: primaryArtist,
        imageUrl: params.artistImageUrl,
      });
      if (findArtistOriginById(db, artistId)?.origin === "radio") {
        promoteArtistToLibrary(db, artistId);
      }
    } else {
      const existingArtist = findArtistByNameInsensitive(db, primaryArtist);
      if (existingArtist) {
        artistId = existingArtist.id;
        if (existingArtist.origin === "radio") {
          promoteArtistToLibrary(db, artistId);
          warmupArtist = { name: primaryArtist, id: artistId };
        }
      } else {
        artistId = insertLibraryArtist(db, primaryArtist, now);
        warmupArtist = { name: primaryArtist, id: artistId };
      }
    }

    let albumRow = localAlbumIdInput ? findAlbumById(db, localAlbumIdInput) : undefined;
    if (!albumRow && externalAlbumId) albumRow = findAlbumByExternalId(db, externalAlbumId);
    if (!albumRow) albumRow = findAlbumByArtistAndTitle(db, artistId, albumTitle);

    let albumId: string;
    let existingAlbumCoverPath: string | null = null;
    if (!albumRow) {
      const folderPath = path.join(config.musicLibraryPath, primaryArtist, albumTitle);
      albumId = insertLibraryAlbum(db, {
        artistId, title: albumTitle, folderPath, year: params.year ?? null, externalId: externalAlbumId, createdAt: now,
      });
      needsCoverWarmup = Boolean(params.albumCoverUrl);
    } else {
      albumId = albumRow.id;
      existingAlbumCoverPath = albumRow.cover_path ?? null;
      updateAlbumMetadataAndPromote(db, { albumId, externalId: externalAlbumId, year: params.year ?? null });
      needsCoverWarmup = !existingAlbumCoverPath && Boolean(params.albumCoverUrl);
    }

    const existingTracks = listAlbumTracksForMaterialization(db, albumId);
    const materializedTracks: MaterializedTrackRef[] = [];

    for (let idx = 0; idx < params.tracks.length; idx += 1) {
      const t = params.tracks[idx];
      const discNumber = parseDiscNumber(t.discNumber);
      const trackNumber = typeof t.trackNumber === "number" && t.trackNumber > 0 ? t.trackNumber : idx + 1;
      const isrc = t.isrc?.trim() || null;
      const duration = typeof t.duration === "number" && Number.isFinite(t.duration) && t.duration > 0 ? Math.round(t.duration) : null;
      const matched = findMatchingTrack(existingTracks, t, discNumber, trackNumber);

      if (matched) {
        updateTrackMetadataAndPromote(db, { trackId: matched.id, isrc, duration, trackNumber, discNumber });
        materializedTracks.push({
          localTrackId: matched.id, externalId: t.externalId || undefined, title: t.title,
          discNumber, trackNumber, isrc: isrc || matched.isrc || undefined, filePath: matched.file_path ?? null,
        });
      } else {
        const localTrackId = insertPendingTrack(db, {
          albumId, title: t.title, discNumber, trackNumber, duration, isrc,
          coverPath: existingAlbumCoverPath, artistName: t.artist?.trim() || primaryArtist, createdAt: now,
        });
        existingTracks.push({
          id: localTrackId, title: t.title, isrc, disc_number: discNumber,
          track_number: trackNumber, duration, file_path: null, origin: "library",
        });
        materializedTracks.push({
          localTrackId, externalId: t.externalId || undefined, title: t.title,
          discNumber, trackNumber, isrc: isrc || undefined, filePath: null,
        });
      }
    }

    return { artistId, albumId, tracks: materializedTracks };
  });

  const result = tx();
  if (warmupArtist !== null) {
    const target = warmupArtist as { name: string; id: string };
    eventBus.emit("artist:library-ready", { artistId: target.id, artistName: target.name });
  }
  if (needsCoverWarmup && params.albumCoverUrl) {
    ensureAlbumCoverCachedAsync(db, result.albumId, params.albumCoverUrl);
  }
  return result;
}

export async function materializeSingleTrackForDownload(
  db: Database.Database,
  params: MaterializeSingleTrackInput,
): Promise<{ artistId: string; albumId: string; localTrackId: string }> {
  const artistName = params.artist.trim() || "Unknown";
  const albumTitle = params.album?.trim() || "Unknown";
  let externalAlbumId = params.externalAlbumId?.trim() || null;

  if (!externalAlbumId && albumTitle && albumTitle !== "Unknown") {
    const candidates = listCatalogAlbumsByTitleNorm(db, normLoose(albumTitle));
    const artistNorm = normLoose(artistName);
    const hit = candidates.find((c) => normLoose(c.artist_name) === artistNorm);
    if (hit) externalAlbumId = hit.external_id;
  }

  let catalog: Awaited<ReturnType<typeof getPersistentAlbumCatalog>> | null = null;
  if (externalAlbumId) {
    try {
      catalog = await getPersistentAlbumCatalog(db, externalAlbumId);
    } catch {
      catalog = null;
    }
  }

  const singleTrack: MaterializeAlbumTrackInput = {
    title: params.title, artist: params.trackArtist || artistName, duration: params.duration ?? null,
    isrc: params.isrc ?? null, externalId: params.externalId ?? null,
    trackNumber: params.trackNumber ?? null, discNumber: params.discNumber ?? 1,
  };

  if (catalog && catalog.tracks.length > 0) {
    const tracksForMaterialization: MaterializeAlbumTrackInput[] = catalog.tracks.map((t) => ({
      title: t.title, artist: t.artist || artistName, duration: t.duration ?? null,
      isrc: t.isrc ?? null, externalId: t.externalId ?? null,
      trackNumber: t.trackNumber ?? null, discNumber: t.discNumber ?? 1,
    }));

    const materialized = materializeAlbumForDownload(db, {
      externalAlbumId: catalog.album.externalId || externalAlbumId,
      artistName: catalog.album.artist || artistName,
      artistExternalId: catalog.album.artistExternalId || params.artistExternalId || null,
      artistImageUrl: catalog.album.artistImage || params.artistImageUrl || null,
      albumTitle: catalog.album.title || albumTitle,
      year: catalog.album.year ?? params.year ?? null,
      albumCoverUrl: catalog.album.image || params.albumCoverUrl || null,
      tracks: tracksForMaterialization,
    });

    const targetExtId = params.externalId?.trim() || "";
    const targetIsrc = params.isrc?.trim().toLowerCase() || "";
    const targetTitleNorm = normLoose(params.title);
    const matched =
      (targetExtId ? materialized.tracks.find((t) => t.externalId === targetExtId) : undefined) ||
      (targetIsrc ? materialized.tracks.find((t) => t.isrc && t.isrc.toLowerCase() === targetIsrc) : undefined) ||
      (targetTitleNorm ? materialized.tracks.find((t) => normLoose(t.title) === targetTitleNorm) : undefined);

    if (matched) {
      return { artistId: materialized.artistId, albumId: materialized.albumId, localTrackId: matched.localTrackId };
    }

    const appended = materializeAlbumForDownload(db, {
      localAlbumId: materialized.albumId,
      externalAlbumId: catalog.album.externalId || externalAlbumId,
      artistName: catalog.album.artist || artistName,
      artistExternalId: catalog.album.artistExternalId || params.artistExternalId || null,
      albumTitle: catalog.album.title || albumTitle,
      year: catalog.album.year ?? params.year ?? null,
      albumCoverUrl: catalog.album.image || params.albumCoverUrl || null,
      tracks: [singleTrack],
    });
    return { artistId: appended.artistId, albumId: appended.albumId, localTrackId: appended.tracks[0].localTrackId };
  }

  const fallback = materializeAlbumForDownload(db, {
    externalAlbumId, artistName, artistExternalId: params.artistExternalId || null,
    artistImageUrl: params.artistImageUrl || null, albumTitle, year: params.year ?? null,
    albumCoverUrl: params.albumCoverUrl || null, tracks: [singleTrack],
  });
  return { artistId: fallback.artistId, albumId: fallback.albumId, localTrackId: fallback.tracks[0].localTrackId };
}
