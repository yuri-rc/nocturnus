import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import {
  lrclibGetLyrics,
  mbLookupIsrcMetadata,
} from "../../infrastructure/providers/index.js";
import { config } from "../../config/index.js";
import type { DownloadAdapter } from "../contracts/download.js";
import type { StorageAdapter } from "../contracts/storage.js";
import type { Job } from "../types/domain.js";
import { isJobCancelledOrNotRunning } from "../../infrastructure/repositories/jobRepository.js";
import { DomainEventBus, domainEventBus } from "../events/eventBus.js";
import { extractPrimaryArtist } from "./artistName.js";
import { parseDiscNumber, readAudioDiscNumberFromFile } from "./discNumber.js";
import { ensureAlbumCover, ensureArtistCover } from "./coverArtService.js";
import {
  hydrateAlbumTracklist,
  fetchDeezerAlbumYear,
} from "./albumHydrationService.js";
import { verifyDownloadedAudio } from "./audioVerificationService.js";
import {
  findLinkedExistingAudio,
  resolveOrCreateArtist,
  findExistingAlbum,
  findExistingTrack,
} from "./trackIngestionResolvers.js";

export interface TrackIngestionDeps {
  db?: Database.Database;
  downloadAdapter?: DownloadAdapter;
  storageAdapter?: StorageAdapter;
  eventBus?: DomainEventBus;
  onProgress?: (percent: number) => void;
  lookupIsrc?: typeof mbLookupIsrcMetadata;
  verifyAudio?: typeof verifyDownloadedAudio;
  ensureAlbumCover?: typeof ensureAlbumCover;
  ensureArtistCover?: typeof ensureArtistCover;
  hydrateAlbum?: typeof hydrateAlbumTracklist;
  readDiscNumber?: typeof readAudioDiscNumberFromFile;
  fetchLyrics?: typeof lrclibGetLyrics;
  fetchAlbumYear?: (albumTitle: string, artistName: string) => Promise<number | null>;
}

export async function processTrackJob(
  job: Job,
  deps: TrackIngestionDeps = {},
): Promise<{ trackId: string; albumId: string; artistId: string }> {
  const payload = JSON.parse(job.payload);
  const db = deps.db ?? getDb();
  const downloadAdapter = deps.downloadAdapter ?? getDownloadAdapter();
  const storageAdapter = deps.storageAdapter ?? getStorageAdapter();
  const eventBus = deps.eventBus ?? domainEventBus;
  const lookupIsrc = deps.lookupIsrc ?? mbLookupIsrcMetadata;
  const verifyAudio = deps.verifyAudio ?? verifyDownloadedAudio;
  const runEnsureAlbumCover = deps.ensureAlbumCover ?? ensureAlbumCover;
  const runEnsureArtistCover = deps.ensureArtistCover ?? ensureArtistCover;
  const hydrateAlbum = deps.hydrateAlbum ?? hydrateAlbumTracklist;
  const readDiscNumber = deps.readDiscNumber ?? readAudioDiscNumberFromFile;
  const fetchLyrics = deps.fetchLyrics ?? lrclibGetLyrics;
  const fetchAlbumYear = deps.fetchAlbumYear ?? fetchDeezerAlbumYear;

  const outDir = path.join(config.downloadsPath, job.id);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  try {
    const query = payload.query || {};
    const sourceUrl =
      typeof payload.sourceUrl === "string" && payload.sourceUrl.trim()
        ? payload.sourceUrl.trim()
        : undefined;
    const isRadioJob = job.type === "radio" || payload.origin === "radio";
    const entityOrigin: "library" | "radio" = isRadioJob ? "radio" : "library";

    const linkedExisting = !sourceUrl
      ? findLinkedExistingAudio(db, query)
      : undefined;
    let file: { path: string } | null = null;
    const linkedFilePath = linkedExisting?.file_path || null;

    if (!linkedFilePath) {
      let mbMeta: { recordingIds: string[]; titles: string[] } = {
        recordingIds: [],
        titles: [],
      };
      let alternateTitles: string[] = [];

      if (!sourceUrl && typeof query.isrc === "string" && query.isrc.trim()) {
        mbMeta = await lookupIsrc(query.isrc);
        const primaryNormalized = (query.title || "").trim().toLowerCase();
        alternateTitles = mbMeta.titles.filter(
          (t) => t.trim().toLowerCase() !== primaryNormalized,
        );
      }

      const enrichedQuery =
        alternateTitles.length > 0 ? { ...query, alternateTitles } : query;
      const result = await downloadAdapter.download(
        {
          jobId: job.id,
          type: payload.type || "track",
          query: enrichedQuery,
          outputDir: outDir,
          format: "mp3",
          ...(sourceUrl ? { sourceUrl } : {}),
        },
        (p) => deps.onProgress?.(p.percent || 0),
      );

      if (result.status === "failed" || result.files.length === 0) {
        throw new Error(result.errors.join("; ") || "Download failed");
      }
      file = result.files[0];

      if (!sourceUrl) {
        const verification = await verifyAudio(file.path, {
          title: query.title || "",
          artist: query.artist || "",
          trackArtist: query.trackArtist,
          alternateTitles,
          recordingIds: mbMeta.recordingIds,
          duration: query.duration,
        });
        if (verification.verdict === "mismatch") {
          console.warn(
            `[worker] Veto acústico para job ${job.id}: esperado="${query.title}", detectado="${verification.detectedTitle || "unknown"}" (artista="${verification.detectedArtist || "unknown"}", score=${verification.score?.toFixed(2) ?? "?"})`,
          );
          throw new Error(
            `Audio mismatch detected: expected "${query.title}", got "${verification.detectedTitle || "unknown"}" (score ${verification.score?.toFixed(2) ?? "?"})`,
          );
        }
      }
    } else {
      console.log(
        `[worker] Reaproveitando áudio existente para "${query.title}": ${linkedFilePath}`,
      );
    }

    const primaryArtist = extractPrimaryArtist(query.artist) || query.artist;
    const albumTitle = query.album || "Unknown";
    const relAlbumDir = path.join(primaryArtist, albumTitle);
    const mountAlbumFolder = path.join(config.musicLibraryPath, relAlbumDir);
    const externalAlbumId =
      typeof query.externalAlbumId === "string" && query.externalAlbumId.trim()
        ? query.externalAlbumId.trim()
        : null;

    if (isJobCancelledOrNotRunning(job.id, db)) {
      throw new Error("Cancelled by user");
    }

    let prefetchedAlbumYear: number | null = query.year ?? null;
    if (!prefetchedAlbumYear && albumTitle && albumTitle !== "Unknown") {
      try {
        prefetchedAlbumYear = await fetchAlbumYear(albumTitle, query.artist || "");
      } catch {}
    }

    if (isJobCancelledOrNotRunning(job.id, db)) {
      throw new Error("Cancelled by user");
    }

    const resolveArtistAndAlbumTx = db.transaction(() => {
      const resolvedArtist = resolveOrCreateArtist(
        db,
        primaryArtist,
        entityOrigin,
        isRadioJob,
        eventBus,
      );
      let resolvedAlbum = findExistingAlbum(
        db,
        payload,
        query,
        albumTitle,
        resolvedArtist.id,
      );

      if (!resolvedAlbum) {
        const albumId = generateId();
        db.prepare(
          "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, external_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(
          albumId,
          resolvedArtist.id,
          albumTitle,
          mountAlbumFolder,
          prefetchedAlbumYear,
          entityOrigin,
          externalAlbumId,
          nowSeconds(),
        );
        resolvedAlbum = { id: albumId, origin: entityOrigin };
      } else {
        if (externalAlbumId) {
          db.prepare(
            "UPDATE albums SET external_id = COALESCE(external_id, ?) WHERE id = ?",
          ).run(externalAlbumId, resolvedAlbum.id);
        }
        if (!isRadioJob && resolvedAlbum.origin === "radio") {
          db.prepare("UPDATE albums SET origin = 'library' WHERE id = ?").run(
            resolvedAlbum.id,
          );
        }
      }

      return { artist: resolvedArtist, album: resolvedAlbum };
    });

    const { artist, album } = resolveArtistAndAlbumTx();

    if (!linkedFilePath && file) {
      if (isJobCancelledOrNotRunning(job.id, db)) {
        throw new Error("Cancelled by user");
      }
      await storageAdapter.saveTrack(path.join(relAlbumDir, path.basename(file.path)), file.path);
    }

    const albumCoverUrl = await runEnsureAlbumCover(db, {
      albumId: album.id,
      albumTitle,
      artistName: query.artist || "",
      coverHints: [query.albumCoverUrl, query.albumImage, query.coverUrl],
      downloadedFilePath: !linkedFilePath && file ? file.path : null,
    });
    await runEnsureArtistCover(db, {
      artistId: artist.id,
      artistName: query.artist || primaryArtist,
      fallbackImageUrl:
        typeof payload.artistImageUrl === "string" ? payload.artistImageUrl : null,
    });

    let resolvedDiscNumber = parseDiscNumber(query.discNumber ?? query.disc_number);
    if (resolvedDiscNumber <= 1 && !linkedFilePath && file) {
      const tagDisc = await readDiscNumber(file.path);
      if (tagDisc && tagDisc > 1) resolvedDiscNumber = tagDisc;
    }

    if (isJobCancelledOrNotRunning(job.id, db)) {
      throw new Error("Cancelled by user");
    }

    const persistTrackTx = db.transaction(() => {
      const existing = findExistingTrack(db, payload, query, album.id, resolvedDiscNumber);
      let resolvedTrackId = existing?.id;
      const resolvedTrackArtist = query.trackArtist || query.artist || artist.name || null;
      const finalMountPath =
        linkedFilePath || path.join(mountAlbumFolder, path.basename(file!.path));

      if (!existing) {
        resolvedTrackId = generateId();
        db.prepare(
          `INSERT INTO tracks (id, album_id, title, file_path, disc_number, track_number, duration, isrc, cover_path, artist_name, origin, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          resolvedTrackId, album.id, query.title, finalMountPath, resolvedDiscNumber,
          query.trackNumber ?? null, query.duration ?? null, query.isrc ?? null,
          albumCoverUrl, resolvedTrackArtist, entityOrigin, nowSeconds(),
        );
      } else {
        const preservedDisc =
          existing.disc_number && existing.disc_number > 1
            ? existing.disc_number
            : resolvedDiscNumber;
        db.prepare(
          `UPDATE tracks
           SET file_path = ?, disc_number = ?, duration = COALESCE(?, duration),
               isrc = COALESCE(?, isrc), cover_path = COALESCE(?, cover_path),
               artist_name = COALESCE(?, artist_name)
           WHERE id = ?`,
        ).run(
          finalMountPath, preservedDisc, query.duration ?? null,
          query.isrc ?? null, albumCoverUrl, resolvedTrackArtist, resolvedTrackId,
        );
      }

      return {
        existingTrack: existing,
        trackId: resolvedTrackId!,
        trackArtistName: resolvedTrackArtist,
      };
    });

    const { existingTrack, trackId, trackArtistName } = persistTrackTx();

    if (albumTitle && albumTitle !== "Unknown" && albumTitle !== "Single") {
      try {
        await hydrateAlbum(db, {
          albumId: album.id, albumTitle,
          artistName: query.artist || primaryArtist,
          externalAlbumId: query.externalAlbumId,
          albumCoverUrl, entityOrigin,
        });
      } catch (err: any) {
        console.warn(`[worker] Falha ao hidratar álbum completo "${albumTitle}":`, err?.message || err);
      }
    }

    try {
      const l = await fetchLyrics(
        query.title, trackArtistName || primaryArtist || "",
        albumTitle !== "Unknown" ? albumTitle : undefined,
        query.duration || undefined,
      );
      const text = l.synced || l.plain;
      if (text) {
        db.prepare("UPDATE tracks SET lyrics = ?, lyrics_synced = ? WHERE id = ?")
          .run(text, l.isSynced ? 1 : 0, trackId);
      }
    } catch (err: any) {
      console.warn(`[worker] Letra não encontrada para ${query.title}:`, err.message);
    }

    eventBus.emit("track:ingested", {
      jobId: job.id,
      jobType: job.type,
      trackId: trackId!,
      albumId: album.id,
      artistId: artist.id,
      isRadioJob,
      existingTrackOrigin: existingTrack?.origin,
      releaseId: payload.releaseId ? String(payload.releaseId) : undefined,
      weeklyDiscoveryId: payload.weeklyDiscoveryId
        ? String(payload.weeklyDiscoveryId)
        : undefined,
    });

    return { trackId: trackId!, albumId: album.id, artistId: artist.id };
  } finally {
    try {
      fs.rmSync(outDir, { recursive: true, force: true });
    } catch {}
  }
}
