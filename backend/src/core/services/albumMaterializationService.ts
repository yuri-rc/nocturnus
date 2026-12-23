import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { generateId, nowSeconds } from "../../infrastructure/database/client.js";
import { extractPrimaryArtist } from "./artistName.js";
import {
  materializeArtistForAction,
  normLoose,
} from "./catalogIdentityService.js";
import { parseDiscNumber } from "./discNumber.js";
import { getPersistentAlbumCatalog } from "./persistentCatalogService.js";
import { enqueueArtistMetadataWarmup } from "./radioService.js";

export interface MaterializeAlbumTrackInput {
  title: string;
  artist?: string | null;
  duration?: number | null;
  isrc?: string | null;
  externalId?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
}

export interface MaterializeAlbumInput {
  externalAlbumId?: string | null;
  localAlbumId?: string | null;
  artistName: string;
  artistExternalId?: string | null;
  artistImageUrl?: string | null;
  albumTitle: string;
  year?: number | null;
  albumCoverUrl?: string | null;
  tracks: MaterializeAlbumTrackInput[];
}

export interface MaterializedTrackRef {
  localTrackId: string;
  externalId?: string;
  title: string;
  discNumber: number;
  trackNumber: number;
  isrc?: string;
  filePath: string | null;
}

export interface MaterializeAlbumResult {
  artistId: string;
  albumId: string;
  tracks: MaterializedTrackRef[];
}

export interface MaterializeSingleTrackInput {
  artist: string;
  trackArtist?: string | null;
  title: string;
  album?: string | null;
  isrc?: string | null;
  duration?: number | null;
  externalId?: string | null;
  externalAlbumId?: string | null;
  artistExternalId?: string | null;
  artistImageUrl?: string | null;
  albumCoverUrl?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  year?: number | null;
}

interface ExistingTrackRow {
  id: string;
  title: string;
  isrc: string | null;
  disc_number: number | null;
  track_number: number | null;
  duration: number | null;
  file_path: string | null;
  origin: string | null;
}

function findMatchingTrack(
  existingTracks: ExistingTrackRow[],
  input: MaterializeAlbumTrackInput,
  discNumber: number,
  trackNumber: number,
): ExistingTrackRow | undefined {
  const inputIsrc = input.isrc ? String(input.isrc).trim().toLowerCase() : "";
  if (inputIsrc) {
    const byIsrc = existingTracks.find(
      (row) => row.isrc && String(row.isrc).trim().toLowerCase() === inputIsrc,
    );
    if (byIsrc) return byIsrc;
  }

  if (trackNumber > 0) {
    const byPosition = existingTracks.find(
      (row) =>
        parseDiscNumber(row.disc_number) === discNumber &&
        Number(row.track_number || 0) === trackNumber,
    );
    if (byPosition) return byPosition;
  }

  const inputTitleNorm = normLoose(input.title);
  if (inputTitleNorm) {
    const byTitleAndDisc = existingTracks.find(
      (row) =>
        parseDiscNumber(row.disc_number) === discNumber &&
        normLoose(row.title) === inputTitleNorm,
    );
    if (byTitleAndDisc) return byTitleAndDisc;

    const byTitle = existingTracks.find(
      (row) => normLoose(row.title) === inputTitleNorm,
    );
    if (byTitle) return byTitle;
  }

  return undefined;
}

export function ensureAlbumCoverCachedAsync(
  db: Database.Database,
  albumId: string,
  coverUrl: string,
): void {
  const trimmedUrl = String(coverUrl || "").trim();
  if (!albumId || !trimmedUrl || !/^https?:\/\//i.test(trimmedUrl)) {
    return;
  }

  void (async () => {
    try {
      if (!fs.existsSync(config.coversCacheDir)) {
        fs.mkdirSync(config.coversCacheDir, { recursive: true });
      }
      const fileName = `album__${albumId}.jpg`;
      const destPath = path.join(config.coversCacheDir, fileName);
      if (!fs.existsSync(destPath) || fs.statSync(destPath).size === 0) {
        const res = await fetch(trimmedUrl, {
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return;
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length === 0) return;
        fs.writeFileSync(destPath, buffer);
      }

      const publicPath = `/covers/${fileName}`;
      db.prepare(
        "UPDATE albums SET cover_path = ? WHERE id = ? AND cover_path IS NULL",
      ).run(publicPath, albumId);
      db.prepare(
        "UPDATE tracks SET cover_path = COALESCE(cover_path, ?) WHERE album_id = ?",
      ).run(publicPath, albumId);
    } catch {
      // Non-blocking best-effort cache warmup.
    }
  })();
}

export function materializeAlbumForDownload(
  db: Database.Database,
  params: MaterializeAlbumInput,
): MaterializeAlbumResult {
  const primaryArtist =
    extractPrimaryArtist(params.artistName) || params.artistName.trim() || "Unknown";
  const albumTitle = params.albumTitle.trim() || "Unknown";
  const externalAlbumId = params.externalAlbumId?.trim() || null;
  const localAlbumIdInput = params.localAlbumId?.trim() || null;
  const artistExternalId = params.artistExternalId?.trim() || null;
  const now = nowSeconds();
  let warmupArtist: { name: string; id: string } | null = null;
  let needsCoverWarmup = false;

  const tx = db.transaction((): MaterializeAlbumResult => {
    // 1. Guarantee artist exists (promote radio -> library when applicable)
    let artistId: string;
    if (artistExternalId) {
      artistId = materializeArtistForAction(db, {
        externalId: artistExternalId,
        name: primaryArtist,
        imageUrl: params.artistImageUrl,
      });
      const row = db
        .prepare("SELECT origin FROM artists WHERE id = ?")
        .get(artistId) as { origin?: string | null } | undefined;
      if (row?.origin === "radio") {
        db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(
          artistId,
        );
      }
    } else {
      const existingArtist = db
        .prepare("SELECT id, origin FROM artists WHERE name = ? COLLATE NOCASE")
        .get(primaryArtist) as { id: string; origin?: string | null } | undefined;
      if (existingArtist) {
        artistId = existingArtist.id;
        if (existingArtist.origin === "radio") {
          db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(
            artistId,
          );
          warmupArtist = { name: primaryArtist, id: artistId };
        }
      } else {
        artistId = generateId();
        db.prepare(
          "INSERT INTO artists (id, name, cover_path, origin, created_at) VALUES (?, ?, NULL, 'library', ?)",
        ).run(artistId, primaryArtist, now);
        warmupArtist = { name: primaryArtist, id: artistId };
      }
    }

    // 2. Guarantee album exists in deterministic priority order
    let albumRow:
      | {
          id: string;
          origin?: string | null;
          external_id?: string | null;
          year?: number | null;
          cover_path?: string | null;
        }
      | undefined;

    if (localAlbumIdInput) {
      albumRow = db
        .prepare(
          "SELECT id, origin, external_id, year, cover_path FROM albums WHERE id = ? LIMIT 1",
        )
        .get(localAlbumIdInput) as any;
    }
    if (!albumRow && externalAlbumId) {
      albumRow = db
        .prepare(
          "SELECT id, origin, external_id, year, cover_path FROM albums WHERE external_id = ? LIMIT 1",
        )
        .get(externalAlbumId) as any;
    }
    if (!albumRow) {
      albumRow = db
        .prepare(
          "SELECT id, origin, external_id, year, cover_path FROM albums WHERE artist_id = ? AND title = ? COLLATE NOCASE LIMIT 1",
        )
        .get(artistId, albumTitle) as any;
    }

    let albumId: string;
    let existingAlbumCoverPath: string | null = null;
    if (!albumRow) {
      albumId = generateId();
      const folderPath = path.join(config.musicLibraryPath, primaryArtist, albumTitle);
      db.prepare(
        `INSERT INTO albums (id, artist_id, title, folder_path, year, origin, external_id, created_at)
         VALUES (?, ?, ?, ?, ?, 'library', ?, ?)`,
      ).run(
        albumId,
        artistId,
        albumTitle,
        folderPath,
        params.year ?? null,
        externalAlbumId,
        now,
      );
      needsCoverWarmup = Boolean(params.albumCoverUrl);
    } else {
      albumId = albumRow.id;
      existingAlbumCoverPath = albumRow.cover_path ?? null;
      db.prepare(
        `UPDATE albums
         SET external_id = COALESCE(external_id, ?),
             year = COALESCE(year, ?),
             origin = CASE WHEN origin = 'radio' THEN 'library' ELSE origin END
         WHERE id = ?`,
      ).run(externalAlbumId, params.year ?? null, albumId);
      needsCoverWarmup = !existingAlbumCoverPath && Boolean(params.albumCoverUrl);
    }

    // 3. Guarantee full tracklist exists with file_path = NULL when missing
    const existingTracks = db
      .prepare(
        `SELECT id, title, isrc, disc_number, track_number, duration, file_path, origin
         FROM tracks
         WHERE album_id = ?`,
      )
      .all(albumId) as ExistingTrackRow[];

    const updateTrackStmt = db.prepare(
      `UPDATE tracks
       SET isrc = COALESCE(isrc, ?),
           duration = COALESCE(duration, ?),
           track_number = COALESCE(track_number, ?),
           disc_number = COALESCE(disc_number, ?),
           origin = CASE WHEN origin = 'radio' THEN 'library' ELSE origin END
       WHERE id = ?`,
    );
    const insertTrackStmt = db.prepare(
      `INSERT INTO tracks (
         id, album_id, title, file_path, disc_number, track_number, duration,
         isrc, cover_path, artist_name, origin, created_at
       ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'library', ?)`,
    );

    const materializedTracks: MaterializedTrackRef[] = [];

    for (let idx = 0; idx < params.tracks.length; idx += 1) {
      const t = params.tracks[idx];
      const discNumber = parseDiscNumber(t.discNumber);
      const trackNumber =
        typeof t.trackNumber === "number" && t.trackNumber > 0
          ? t.trackNumber
          : idx + 1;
      const isrc = t.isrc?.trim() || null;
      const duration =
        typeof t.duration === "number" && Number.isFinite(t.duration) && t.duration > 0
          ? Math.round(t.duration)
          : null;
      const matched = findMatchingTrack(existingTracks, t, discNumber, trackNumber);

      if (matched) {
        updateTrackStmt.run(isrc, duration, trackNumber, discNumber, matched.id);
        materializedTracks.push({
          localTrackId: matched.id,
          externalId: t.externalId || undefined,
          title: t.title,
          discNumber,
          trackNumber,
          isrc: isrc || matched.isrc || undefined,
          filePath: matched.file_path ?? null,
        });
      } else {
        const localTrackId = generateId();
        const trackArtist = t.artist?.trim() || primaryArtist;
        insertTrackStmt.run(
          localTrackId,
          albumId,
          t.title,
          discNumber,
          trackNumber,
          duration,
          isrc,
          existingAlbumCoverPath,
          trackArtist,
          now,
        );
        existingTracks.push({
          id: localTrackId,
          title: t.title,
          isrc,
          disc_number: discNumber,
          track_number: trackNumber,
          duration,
          file_path: null,
          origin: "library",
        });
        materializedTracks.push({
          localTrackId,
          externalId: t.externalId || undefined,
          title: t.title,
          discNumber,
          trackNumber,
          isrc: isrc || undefined,
          filePath: null,
        });
      }
    }

    return {
      artistId,
      albumId,
      tracks: materializedTracks,
    };
  });

  const result = tx();

  if (warmupArtist !== null) {
    const target = warmupArtist as { name: string; id: string };
    enqueueArtistMetadataWarmup(target.name, target.id);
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
    const candidates = db
      .prepare(
        "SELECT external_id, artist_name FROM catalog_albums WHERE title_norm = ?",
      )
      .all(normLoose(albumTitle)) as Array<{
      external_id: string;
      artist_name: string;
    }>;
    const artistNorm = normLoose(artistName);
    const hit = candidates.find((c) => normLoose(c.artist_name) === artistNorm);
    if (hit) {
      externalAlbumId = hit.external_id;
    }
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
    title: params.title,
    artist: params.trackArtist || artistName,
    duration: params.duration ?? null,
    isrc: params.isrc ?? null,
    externalId: params.externalId ?? null,
    trackNumber: params.trackNumber ?? null,
    discNumber: params.discNumber ?? 1,
  };

  if (catalog && catalog.tracks.length > 0) {
    const tracksForMaterialization: MaterializeAlbumTrackInput[] = catalog.tracks.map(
      (t) => ({
        title: t.title,
        artist: t.artist || artistName,
        duration: t.duration ?? null,
        isrc: t.isrc ?? null,
        externalId: t.externalId ?? null,
        trackNumber: t.trackNumber ?? null,
        discNumber: t.discNumber ?? 1,
      }),
    );

    const materialized = materializeAlbumForDownload(db, {
      externalAlbumId: catalog.album.externalId || externalAlbumId,
      artistName: catalog.album.artist || artistName,
      artistExternalId:
        catalog.album.artistExternalId || params.artistExternalId || null,
      artistImageUrl:
        catalog.album.artistImage || params.artistImageUrl || null,
      albumTitle: catalog.album.title || albumTitle,
      year: catalog.album.year ?? params.year ?? null,
      albumCoverUrl: catalog.album.image || params.albumCoverUrl || null,
      tracks: tracksForMaterialization,
    });

    const targetExtId = params.externalId?.trim() || "";
    const targetIsrc = params.isrc?.trim().toLowerCase() || "";
    const targetTitleNorm = normLoose(params.title);

    const matched =
      (targetExtId
        ? materialized.tracks.find((t) => t.externalId === targetExtId)
        : undefined) ||
      (targetIsrc
        ? materialized.tracks.find(
            (t) => t.isrc && t.isrc.toLowerCase() === targetIsrc,
          )
        : undefined) ||
      (targetTitleNorm
        ? materialized.tracks.find(
            (t) => normLoose(t.title) === targetTitleNorm,
          )
        : undefined);

    if (matched) {
      return {
        artistId: materialized.artistId,
        albumId: materialized.albumId,
        localTrackId: matched.localTrackId,
      };
    }

    const appended = materializeAlbumForDownload(db, {
      localAlbumId: materialized.albumId,
      externalAlbumId: catalog.album.externalId || externalAlbumId,
      artistName: catalog.album.artist || artistName,
      artistExternalId:
        catalog.album.artistExternalId || params.artistExternalId || null,
      albumTitle: catalog.album.title || albumTitle,
      year: catalog.album.year ?? params.year ?? null,
      albumCoverUrl: catalog.album.image || params.albumCoverUrl || null,
      tracks: [singleTrack],
    });
    return {
      artistId: appended.artistId,
      albumId: appended.albumId,
      localTrackId: appended.tracks[0].localTrackId,
    };
  }

  const fallback = materializeAlbumForDownload(db, {
    externalAlbumId,
    artistName,
    artistExternalId: params.artistExternalId || null,
    artistImageUrl: params.artistImageUrl || null,
    albumTitle,
    year: params.year ?? null,
    albumCoverUrl: params.albumCoverUrl || null,
    tracks: [singleTrack],
  });

  return {
    artistId: fallback.artistId,
    albumId: fallback.albumId,
    localTrackId: fallback.tracks[0].localTrackId,
  };
}
