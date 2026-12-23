import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import {
  deezerGetArtistImage,
  searchAlbum,
  getAlbumTracks,
  lrclibGetLyrics,
  mbLookupIsrcMetadata,
} from "../../infrastructure/providers/index.js";
import {
  deezerSearchAlbums,
  deezerGetAlbumDetail,
} from "../../infrastructure/providers/deezer.js";
import { config } from "../../config/index.js";
import { parseDiscNumber } from "./discNumber.js";
import { extractPrimaryArtist } from "./artistName.js";
import { enqueueArtistMetadataWarmup } from "./radioService.js";
import { reconcileReleaseAfterTrackDownload } from "./releaseSyncService.js";
import {
  onRadioTrackReady,
  onRadioTrackFailed,
  promoteTrackToLibrary,
} from "./radioService.js";
import {
  onWeeklyDiscoveryTrackReady,
  onWeeklyDiscoveryTrackFailed,
} from "./weeklyDiscoveryService.js";
import { verifyDownloadedAudio } from "./audioVerificationService.js";
import type { Job } from "../types/domain.js";
import path from "path";
import fs from "fs";
import { execFile, execFileSync } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

let isWorkerRunning = false;
let currentJobId: string | null = null;
let currentProgress = 0;
let workerLoopActive = false;

export function getWorkerStatus() {
  return {
    running: isWorkerRunning,
    currentJobId,
    progress: currentProgress,
  };
}

export function enqueueJob(
  userId: string,
  type: "download" | "radio",
  payload: object,
): Job {
  const db = getDb();
  const id = generateId();
  db.prepare(
    "INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, type, JSON.stringify(payload), "pending", nowSeconds());
  return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Job;
}

export function getNextPendingJob(): Job | null {
  const job = getDb()
    .prepare(
      `SELECT * FROM jobs
       WHERE status = 'pending'
       ORDER BY CASE WHEN type = 'download' THEN 0 ELSE 1 END, created_at ASC
       LIMIT 1`,
    )
    .get() as Job | undefined;
  return job || null;
}

export function markJobRunning(id: string): void {
  getDb()
    .prepare("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?")
    .run(nowSeconds(), id);
}

export function markJobCompleted(id: string): void {
  getDb()
    .prepare(
      "UPDATE jobs SET status = 'completed', completed_at = ? WHERE id = ?",
    )
    .run(nowSeconds(), id);
}

export function markJobFailed(id: string, error: string): void {
  getDb()
    .prepare(
      "UPDATE jobs SET status = 'failed', error_message = ?, completed_at = ? WHERE id = ?",
    )
    .run(error, nowSeconds(), id);
}

export function cancelJob(id: string): boolean {
  const db = getDb();
  const job = db.prepare("SELECT status FROM jobs WHERE id = ?").get(id) as any;
  if (!job) return false;

  if (job.status === "running") {
    const adapter = getDownloadAdapter();
    if (adapter.cancel) {
      adapter
        .cancel(id)
        .catch((e: any) => console.warn("[queue] cancel failed:", e.message));
    }
  }

  db.prepare(
    "UPDATE jobs SET status = 'failed', error_message = 'Cancelled by user', completed_at = ? WHERE id = ?",
  ).run(nowSeconds(), id);
  return true;
}

export function retryJob(id: string): Job | null {
  const db = getDb();
  const job = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as
    Job | undefined;
  if (!job || (job.status !== "failed" && job.status !== "completed"))
    return null;
  db.prepare(
    "UPDATE jobs SET status = 'pending', retry_count = retry_count + 1, error_message = NULL, completed_at = NULL, started_at = NULL WHERE id = ?",
  ).run(id);
  return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Job;
}

export function startJobWorker(): void {
  if (workerLoopActive) return;
  workerLoopActive = true;
  runWorkerLoop().catch((err) => {
    console.error("[worker] Loop error:", err);
    workerLoopActive = false;
  });
}

async function runWorkerLoop(): Promise<void> {
  while (workerLoopActive) {
    const job = getNextPendingJob();
    if (!job) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      continue;
    }

    isWorkerRunning = true;
    currentJobId = job.id;
    currentProgress = 0;
    markJobRunning(job.id);

    try {
      await processJob(job);
      markJobCompleted(job.id);
    } catch (err: any) {
      console.error(`[worker] Job ${job.id} failed:`, err.message);
      markJobFailed(job.id, err.message || "Unknown error");
      if (job.type === "radio") {
        try {
          onRadioTrackFailed(job.id);
          onWeeklyDiscoveryTrackFailed(job.id);
        } catch (cbErr: any) {
          console.warn("[worker] onRadioTrackFailed error:", cbErr?.message || cbErr);
        }
      }
    } finally {
      isWorkerRunning = false;
      currentJobId = null;
      currentProgress = 0;
    }
  }
}

async function processJob(job: Job): Promise<void> {
  const payload = JSON.parse(job.payload);
  const downloadAdapter = getDownloadAdapter();
  const storageAdapter = getStorageAdapter();
  const db = getDb();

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
      ? (db
          .prepare(
            `SELECT t.file_path, t.duration
             FROM tracks t
             JOIN albums al ON al.id = t.album_id
             JOIN artists ar ON ar.id = al.artist_id
             WHERE t.file_path IS NOT NULL
               AND (
                 (? IS NOT NULL AND LOWER(TRIM(t.isrc)) = LOWER(TRIM(?)))
                 OR (
                   LOWER(TRIM(COALESCE(t.artist_name, ar.name))) IN (LOWER(TRIM(?)), LOWER(TRIM(?)))
                   AND LOWER(TRIM(t.title)) = LOWER(TRIM(?))
                 )
               )
             ORDER BY CASE WHEN t.origin = 'library' THEN 0 ELSE 1 END
             LIMIT 1`,
          )
          .get(
            query.isrc || null,
            query.isrc || null,
            query.artist || "",
            query.trackArtist || query.artist || "",
            query.title || "",
          ) as { file_path: string; duration?: number | null } | undefined)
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
        mbMeta = await mbLookupIsrcMetadata(query.isrc);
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
        (p) => {
          currentProgress = p.percent || 0;
        },
      );

      if (result.status === "failed" || result.files.length === 0) {
        throw new Error(result.errors.join("; ") || "Download failed");
      }

      file = result.files[0];

      if (!sourceUrl) {
        const verification = await verifyDownloadedAudio(file.path, {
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
  let artist = db
    .prepare("SELECT id, origin FROM artists WHERE name = ? COLLATE NOCASE")
    .get(primaryArtist) as any;
  if (!artist) {
    const artistId = generateId();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run(artistId, primaryArtist, entityOrigin, nowSeconds());
    artist = { id: artistId, origin: entityOrigin };
    if (!isRadioJob) {
      enqueueArtistMetadataWarmup(primaryArtist, artistId);
    }
  } else if (!isRadioJob && artist.origin === "radio") {
    db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(artist.id);
    enqueueArtistMetadataWarmup(primaryArtist, artist.id);
  }

  const albumTitle = query.album || "Unknown";
  const externalAlbumIdHint =
    typeof query.externalAlbumId === "string" && query.externalAlbumId.trim()
      ? query.externalAlbumId.trim()
      : null;

  let album: { id: string; artist_id?: string; origin: string } | undefined;
  if (typeof payload.targetAlbumId === "string" && payload.targetAlbumId.trim()) {
    album = db
      .prepare("SELECT id, artist_id, origin FROM albums WHERE id = ? LIMIT 1")
      .get(payload.targetAlbumId.trim()) as any;
  }
  if (!album && typeof payload.targetTrackId === "string" && payload.targetTrackId.trim()) {
    const hintedTrack = db
      .prepare("SELECT album_id FROM tracks WHERE id = ? LIMIT 1")
      .get(payload.targetTrackId.trim()) as { album_id?: string } | undefined;
    if (hintedTrack?.album_id) {
      album = db
        .prepare("SELECT id, artist_id, origin FROM albums WHERE id = ? LIMIT 1")
        .get(hintedTrack.album_id) as any;
    }
  }
  if (!album && externalAlbumIdHint) {
    album = db
      .prepare("SELECT id, artist_id, origin FROM albums WHERE external_id = ? LIMIT 1")
      .get(externalAlbumIdHint) as any;
  }
  if (!album) {
    album = db
      .prepare(
        "SELECT id, artist_id, origin FROM albums WHERE title = ? COLLATE NOCASE AND artist_id = ?",
      )
      .get(albumTitle, artist.id) as any;
  }

  const relAlbumDir = path.join(primaryArtist, albumTitle);
  const mountAlbumFolder = path.join(config.musicLibraryPath, relAlbumDir);

  if (!album) {
    const albumId = generateId();
    let albumYear = query.year ?? null;
    if (!albumYear && albumTitle && albumTitle !== "Unknown") {
      try {
        const dz = await deezerSearchAlbums(
          `${albumTitle} ${query.artist || ""}`.trim(),
          5,
        );
        if (dz?.[0]?.id) {
          const detail = await deezerGetAlbumDetail(String(dz[0].id));
          if (detail?.release_date) {
            albumYear =
              parseInt(String(detail.release_date).slice(0, 4), 10) || null;
          }
        }
      } catch {}
    }

    const externalAlbumId =
      typeof query.externalAlbumId === "string" && query.externalAlbumId.trim()
        ? query.externalAlbumId.trim()
        : null;

    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, external_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      albumId,
      artist.id,
      albumTitle,
      mountAlbumFolder,
      albumYear,
      entityOrigin,
      externalAlbumId,
      nowSeconds(),
    );
    album = { id: albumId, origin: entityOrigin };
  } else {
    const externalAlbumId =
      typeof query.externalAlbumId === "string" && query.externalAlbumId.trim()
        ? query.externalAlbumId.trim()
        : null;
    if (externalAlbumId) {
      db.prepare(
        "UPDATE albums SET external_id = COALESCE(external_id, ?) WHERE id = ?",
      ).run(externalAlbumId, album.id);
    }
    if (!isRadioJob && album.origin === "radio") {
      db.prepare("UPDATE albums SET origin = 'library' WHERE id = ?").run(album.id);
    }
  }

  if (!linkedFilePath && file) {
    const destinationRelPath = path.join(relAlbumDir, path.basename(file.path));
    await storageAdapter.saveTrack(destinationRelPath, file.path);
  }

  // 1. Extrai ou obtém a capa do álbum/faixa localmente antes de limpar o outDir
  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }

  const albumCoverFileName = `album__${album.id}.jpg`;
  const albumCoverPath = path.join(config.coversCacheDir, albumCoverFileName);

  if (!fs.existsSync(albumCoverPath) || fs.statSync(albumCoverPath).size === 0) {
    // 1. Prioridade máxima: Capa oficial vinda do payload
    let imgUrl = query.albumCoverUrl || query.albumImage || query.coverUrl;

    // 2. Se não veio no payload, busca capa oficial no Deezer
    if (!imgUrl && albumTitle && albumTitle !== "Unknown") {
      try {
        const dz = await deezerSearchAlbums(
          `${albumTitle} ${query.artist || ""}`.trim(),
          5,
        );
        imgUrl =
          dz?.[0]?.cover_xl ||
          dz?.[0]?.cover_big ||
          dz?.[0]?.cover_medium ||
          undefined;
      } catch {}
    }

    if (imgUrl) {
      try {
        const res = await fetch(imgUrl);
        if (res.ok) {
          const buffer = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(albumCoverPath, buffer);
        }
      } catch {}
    }

    // 3. Fallback final: se não achou capa oficial em lugar nenhum, tenta extrair a embutida do arquivo via ffmpeg
    if (
      !linkedFilePath &&
      file &&
      (!fs.existsSync(albumCoverPath) || fs.statSync(albumCoverPath).size === 0)
    ) {
      try {
        execFileSync(
          "ffmpeg",
          ["-y", "-i", file.path, "-an", "-vcodec", "copy", albumCoverPath],
          { timeout: 15000 },
        );
      } catch {}
    }
  }

  const albumCoverUrl =
    fs.existsSync(albumCoverPath) && fs.statSync(albumCoverPath).size > 0
      ? `/covers/${albumCoverFileName}`
      : null;

  if (albumCoverUrl) {
    db.prepare("UPDATE albums SET cover_path = ? WHERE id = ?").run(
      albumCoverUrl,
      album.id,
    );
  }

  // 2. Garante a foto oficial do artista se ainda não tiver
  const currentArtist = db
    .prepare("SELECT cover_path FROM artists WHERE id = ?")
    .get(artist.id) as any;

  if (!currentArtist?.cover_path) {
    const artistCoverFileName = `artist__${artist.id}.jpg`;
    const artistCoverPath = path.join(config.coversCacheDir, artistCoverFileName);
    try {
      // Deezer é prioridade para foto de artista (atualizada); TIDAL (payload.artistImageUrl) entra como fallback
      const deezerImgUrl = await deezerGetArtistImage(query.artist);
      const fallbackImgUrl =
        typeof payload.artistImageUrl === "string" && payload.artistImageUrl.trim()
          ? payload.artistImageUrl.trim()
          : undefined;
      const artistImgUrl = deezerImgUrl || fallbackImgUrl;
      if (artistImgUrl) {
        const res = await fetch(artistImgUrl);
        if (res.ok) {
          const buffer = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(artistCoverPath, buffer);
          const artistCoverUrl = `/covers/${artistCoverFileName}`;
          db.prepare("UPDATE artists SET cover_path = ? WHERE id = ?").run(
            artistCoverUrl,
            artist.id,
          );
        }
      }
    } catch (err: any) {
      console.warn(`[worker] Falha ao buscar imagem do artista:`, err.message);
    }
  }

  let resolvedDiscNumber = parseDiscNumber(query.discNumber ?? query.disc_number);
  if (resolvedDiscNumber <= 1 && !linkedFilePath && file) {
    const tagDisc = await readAudioDiscNumberFromFile(file.path);
    if (tagDisc && tagDisc > 1) {
      resolvedDiscNumber = tagDisc;
    }
  }

  let existingTrack: { id: string; origin: string; disc_number?: number | null } | undefined;
  if (typeof payload.targetTrackId === "string" && payload.targetTrackId.trim()) {
    existingTrack = db
      .prepare("SELECT id, origin, disc_number FROM tracks WHERE id = ?")
      .get(payload.targetTrackId.trim()) as any;
  }
  if (!existingTrack && query.isrc) {
    existingTrack = db
      .prepare(
        `SELECT id, origin, disc_number FROM tracks
         WHERE album_id = ? AND isrc = ?
         LIMIT 1`,
      )
      .get(album.id, query.isrc) as any;
  }
  if (!existingTrack && typeof query.trackNumber === "number" && query.trackNumber > 0) {
    existingTrack = db
      .prepare(
        `SELECT id, origin, disc_number FROM tracks
         WHERE album_id = ? AND COALESCE(disc_number, 1) = ? AND track_number = ?
         LIMIT 1`,
      )
      .get(album.id, resolvedDiscNumber, query.trackNumber) as any;
  }
  if (!existingTrack) {
    existingTrack = db
      .prepare(
        `SELECT id, origin, disc_number FROM tracks
         WHERE album_id = ? AND LOWER(title) = LOWER(?) AND COALESCE(disc_number, 1) = ?
         LIMIT 1`,
      )
      .get(album.id, query.title || "", resolvedDiscNumber) as any;
  }
  if (!existingTrack) {
    existingTrack = db
      .prepare(
        "SELECT id, origin, disc_number FROM tracks WHERE album_id = ? AND LOWER(title) = LOWER(?) LIMIT 1",
      )
      .get(album.id, query.title || "") as any;
  }

  let trackId = existingTrack?.id;
  const trackArtistName = query.trackArtist || query.artist || artist.name || null;
  const finalMountPath =
    linkedFilePath ||
    path.join(mountAlbumFolder, path.basename(file!.path));

  if (!existingTrack) {
    trackId = generateId();
    db.prepare(
      `
      INSERT INTO tracks (id, album_id, title, file_path, disc_number, track_number, duration, isrc, cover_path, artist_name, origin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      trackId,
      album.id,
      query.title,
      finalMountPath,
      resolvedDiscNumber,
      query.trackNumber ?? null,
      query.duration ?? null,
      query.isrc ?? null,
      albumCoverUrl,
      trackArtistName,
      entityOrigin,
      nowSeconds(),
    );
  } else {
    const preservedDisc =
      existingTrack.disc_number && existingTrack.disc_number > 1
        ? existingTrack.disc_number
        : resolvedDiscNumber;
    db.prepare(
      `UPDATE tracks
       SET file_path = ?,
           disc_number = ?,
           duration = COALESCE(?, duration),
           isrc = COALESCE(?, isrc),
           cover_path = COALESCE(?, cover_path),
           artist_name = COALESCE(?, artist_name)
       WHERE id = ?`,
    ).run(
      finalMountPath,
      preservedDisc,
      query.duration ?? null,
      query.isrc ?? null,
      albumCoverUrl,
      trackArtistName,
      trackId,
    );
    if (!isRadioJob && existingTrack.origin === "radio") {
      promoteTrackToLibrary(trackId!);
    }
  }

  // Hidrata tracklist completa do álbum com file_path = NULL para faixas faltantes
  if (albumTitle && albumTitle !== "Unknown" && albumTitle !== "Single") {
    try {
      await hydrateAlbumTracklist(db, {
        albumId: album.id,
        albumTitle,
        artistName: query.artist || artist.name,
        externalAlbumId: query.externalAlbumId,
        albumCoverUrl,
        entityOrigin,
      });
    } catch (err: any) {
      console.warn(
        `[worker] Falha ao hidratar álbum completo "${albumTitle}":`,
        err?.message || err,
      );
    }
  }

  // 3. Busca e persiste letra automaticamente (com feats e sync)
  try {
    const l = await lrclibGetLyrics(
      query.title,
      trackArtistName || artist.name || "",
      albumTitle !== "Unknown" ? albumTitle : undefined,
      query.duration || undefined,
    );
    const text = l.synced || l.plain;
    if (text) {
      db.prepare(
        "UPDATE tracks SET lyrics = ?, lyrics_synced = ? WHERE id = ?",
      ).run(text, l.isSynced ? 1 : 0, trackId);
    }
  } catch (err: any) {
    console.warn(`[worker] Letra não encontrada para ${query.title}:`, err.message);
  }

  if (payload.releaseId) {
    try {
      reconcileReleaseAfterTrackDownload(db, String(payload.releaseId), album.id, job.id);
    } catch (err: any) {
      console.warn("[worker] Falha ao reconciliar lançamento:", err?.message || err);
    }
  }
  if (isRadioJob && trackId) {
    try {
      if (payload.weeklyDiscoveryId) {
        onWeeklyDiscoveryTrackReady(job.id, trackId);
      } else {
        onRadioTrackReady(job.id, trackId);
      }
    } catch (err: any) {
      console.warn("[worker] Falha ao vincular faixa na rádio:", err?.message || err);
    }
  }
  } finally {
    try {
      fs.rmSync(outDir, { recursive: true, force: true });
    } catch (e) {}
  }
}

export async function readAudioDiscNumberFromFile(
  filePath: string,
): Promise<number | null> {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_entries",
        "format_tags=disc,DISC,TPOS,DISCNUMBER,discnumber",
        filePath,
      ],
      { timeout: 5000 },
    );
    const parsed = JSON.parse(stdout || "{}");
    const tags = parsed?.format?.tags || {};
    const raw =
      tags.disc ??
      tags.DISC ??
      tags.TPOS ??
      tags.DISCNUMBER ??
      tags.discnumber;
    if (raw === undefined || raw === null || String(raw).trim() === "") {
      return null;
    }
    return parseDiscNumber(raw);
  } catch {
    return null;
  }
}

function normalizeSimpleTitle(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchDeezerAlbumTracksForHydration(
  albumTitle: string,
  artistName: string,
): Promise<{
  year: number | null;
  tracks: Array<{
    title: string;
    artist: string;
    duration?: number;
    isrc?: string;
    trackNumber?: number;
    discNumber: number;
  }>;
}> {
  const candidates = await deezerSearchAlbums(
    `${albumTitle} ${artistName}`.trim(),
    10,
  );
  if (!candidates.length) return { year: null, tracks: [] };
  const normTarget = normalizeSimpleTitle(albumTitle);
  const normArtist = normalizeSimpleTitle(artistName);
  const best =
    candidates.find(
      (c: any) =>
        normalizeSimpleTitle(String(c.title || "")) === normTarget &&
        normalizeSimpleTitle(String(c.artist?.name || "")) === normArtist,
    ) ||
    candidates.find(
      (c: any) => normalizeSimpleTitle(String(c.title || "")) === normTarget,
    ) ||
    candidates[0];
  if (!best?.id) return { year: null, tracks: [] };

  const detail = await deezerGetAlbumDetail(String(best.id));
  const year = detail?.release_date
    ? parseInt(String(detail.release_date).slice(0, 4), 10) || null
    : null;
  const rawTracks = Array.isArray(detail?.tracks?.data) ? detail.tracks.data : [];
  return {
    year,
    tracks: rawTracks.map((t: any, idx: number) => ({
      title: String(t.title || ""),
      artist: String(t.artist?.name || detail?.artist?.name || artistName),
      duration: Number(t.duration) || undefined,
      isrc: t.isrc || undefined,
      trackNumber: Number(t.track_position) || idx + 1,
      discNumber: parseDiscNumber(t.disk_number),
    })),
  };
}

export async function hydrateAlbumTracklist(
  db: ReturnType<typeof getDb>,
  opts: {
    albumId: string;
    albumTitle: string;
    artistName: string;
    externalAlbumId?: string;
    albumCoverUrl?: string | null;
    entityOrigin?: "library" | "radio";
    preferDeezer?: boolean;
  },
): Promise<{ inserted: number; updated: number }> {
  let resolvedYear: number | null = null;
  let extTracks: Array<{
    title: string;
    artist: string;
    duration?: number;
    isrc?: string;
    trackNumber?: number;
    discNumber?: number;
  }> = [];

  if (opts.preferDeezer) {
    try {
      const dz = await fetchDeezerAlbumTracksForHydration(
        opts.albumTitle,
        opts.artistName,
      );
      extTracks = dz.tracks;
      resolvedYear = dz.year;
    } catch {}
  }

  if (!extTracks.length) {
    try {
      let extAlbumId = opts.externalAlbumId;
      if (!extAlbumId) {
        const candidates = await searchAlbum(opts.albumTitle, opts.artistName);
        const normTarget = normalizeSimpleTitle(opts.albumTitle);
        const best =
          candidates.find((c) => normalizeSimpleTitle(c.title) === normTarget) ||
          candidates[0];
        extAlbumId = best?.externalId;
        if (best?.year && !resolvedYear) {
          resolvedYear = best.year;
        }
      }
      if (extAlbumId) {
        extTracks = await getAlbumTracks(extAlbumId);
      }
    } catch (err: any) {
      console.warn(
        `[hydrate] Falha ao buscar faixas no provedor primário para "${opts.albumTitle}", tentando Deezer:`,
        err?.message || err,
      );
    }
  }

  if (!extTracks.length && !opts.preferDeezer) {
    try {
      const dz = await fetchDeezerAlbumTracksForHydration(
        opts.albumTitle,
        opts.artistName,
      );
      extTracks = dz.tracks;
      if (!resolvedYear) resolvedYear = dz.year;
    } catch {}
  }

  if (resolvedYear) {
    db.prepare("UPDATE albums SET year = COALESCE(year, ?) WHERE id = ?").run(
      resolvedYear,
      opts.albumId,
    );
  }

  if (!extTracks.length) return { inserted: 0, updated: 0 };

  const origin = opts.entityOrigin || "library";
  let inserted = 0;
  let updated = 0;

  const tx = db.transaction(() => {
    const existingRows = db
      .prepare(
        "SELECT id, title, disc_number, track_number, isrc, file_path FROM tracks WHERE album_id = ?",
      )
      .all(opts.albumId) as Array<{
      id: string;
      title: string;
      disc_number: number | null;
      track_number: number | null;
      isrc: string | null;
      file_path: string | null;
    }>;

    for (const ext of extTracks) {
      const disc = parseDiscNumber(ext.discNumber);
      const normExtTitle = normalizeSimpleTitle(ext.title);

      const match = existingRows.find(
        (r) =>
          (ext.isrc && r.isrc === ext.isrc) ||
          (ext.trackNumber &&
            r.track_number === ext.trackNumber &&
            normalizeSimpleTitle(r.title) === normExtTitle) ||
          (normalizeSimpleTitle(r.title) === normExtTitle &&
            (r.disc_number ?? 1) === disc),
      );

      if (match) {
        const nextDisc =
          match.disc_number && match.disc_number > 1 ? match.disc_number : disc;
        const nextTrackNumber = match.track_number ?? ext.trackNumber ?? null;
        const needsUpdate =
          nextDisc !== (match.disc_number ?? 1) ||
          (!match.track_number && Boolean(ext.trackNumber)) ||
          (!match.isrc && Boolean(ext.isrc));
        if (needsUpdate) {
          db.prepare(
            `UPDATE tracks
             SET disc_number = ?,
                 track_number = COALESCE(track_number, ?),
                 isrc = COALESCE(isrc, ?),
                 duration = COALESCE(duration, ?)
             WHERE id = ?`,
          ).run(
            nextDisc,
            ext.trackNumber ?? null,
            ext.isrc ?? null,
            ext.duration ?? null,
            match.id,
          );
          match.disc_number = nextDisc;
          match.track_number = nextTrackNumber;
          updated++;
        }
      } else {
        const newId = generateId();
        db.prepare(
          `INSERT INTO tracks (id, album_id, title, file_path, disc_number, track_number, duration, isrc, cover_path, artist_name, origin, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          newId,
          opts.albumId,
          ext.title,
          disc,
          ext.trackNumber ?? null,
          ext.duration ?? null,
          ext.isrc ?? null,
          opts.albumCoverUrl ?? null,
          ext.artist || opts.artistName,
          origin,
          nowSeconds(),
        );
        existingRows.push({
          id: newId,
          title: ext.title,
          disc_number: disc,
          track_number: ext.trackNumber ?? null,
          isrc: ext.isrc ?? null,
          file_path: null,
        });
        inserted++;
      }
    }
  });

  tx();
  return { inserted, updated };
}

const BACKFILL_KEY = "backfill_disc_number_v3";
let backfillRunning = false;

export async function runDiscNumberBackfill(opts?: {
  force?: boolean;
}): Promise<{ processedAlbums: number; updatedTracks: number; insertedTracks: number }> {
  if (backfillRunning) {
    return { processedAlbums: 0, updatedTracks: 0, insertedTracks: 0 };
  }
  backfillRunning = true;
  let processedAlbums = 0;
  let updatedTracks = 0;
  let insertedTracks = 0;

  try {
    const db = getDb();
    if (!opts?.force) {
      const done = db
        .prepare("SELECT 1 FROM __migrations WHERE name = ?")
        .get(BACKFILL_KEY);
      if (done) {
        return { processedAlbums: 0, updatedTracks: 0, insertedTracks: 0 };
      }
    }

    // Prioridade 1: álbuns com colisão de track_number ou faixas com track_number NULL
    const priority1 = db
      .prepare(
        `SELECT DISTINCT album_id
         FROM tracks
         WHERE track_number IS NOT NULL
         GROUP BY album_id, track_number
         HAVING COUNT(*) > 1
         UNION
         SELECT DISTINCT album_id
         FROM tracks
         WHERE track_number IS NULL`,
      )
      .all() as Array<{ album_id: string }>;

    // Prioridade 2: álbuns com apenas disc_number = 1, incompletos (<= 2 faixas), sem faixas hidratadas ou sem ano
    const priority2 = db
      .prepare(
        `SELECT al.id AS album_id
         FROM albums al
         JOIN tracks t ON t.album_id = al.id
         WHERE al.title NOT IN ('Unknown', 'Single')
         GROUP BY al.id
         HAVING MAX(COALESCE(t.disc_number, 1)) = 1
             OR COUNT(*) <= 2
             OR SUM(CASE WHEN t.file_path IS NULL THEN 1 ELSE 0 END) = 0
             OR al.year IS NULL`,
      )
      .all() as Array<{ album_id: string }>;

    const seen = new Set<string>();
    const candidateIds: string[] = [];
    for (const row of [...priority1, ...priority2]) {
      if (!seen.has(row.album_id)) {
        seen.add(row.album_id);
        candidateIds.push(row.album_id);
      }
    }

    for (const albumId of candidateIds) {
      try {
        const album = db
          .prepare(
            `SELECT al.id, al.title, al.cover_path, al.year, al.origin, ar.name AS artist_name
             FROM albums al
             JOIN artists ar ON ar.id = al.artist_id
             WHERE al.id = ?`,
          )
          .get(albumId) as
          | {
              id: string;
              title: string;
              cover_path: string | null;
              year: number | null;
              origin: "library" | "radio";
              artist_name: string;
            }
          | undefined;
        if (!album) continue;

        // Camada 1: leitura de tags locais (zero rede)
        const localTracks = db
          .prepare(
            "SELECT id, file_path, disc_number FROM tracks WHERE album_id = ? AND file_path IS NOT NULL",
          )
          .all(albumId) as Array<{
          id: string;
          file_path: string;
          disc_number: number | null;
        }>;

        const tagUpdates: Array<{ id: string; disc: number }> = [];
        for (const t of localTracks) {
          const disc = await readAudioDiscNumberFromFile(t.file_path);
          if (disc && disc > 1 && disc !== (t.disc_number ?? 1)) {
            tagUpdates.push({ id: t.id, disc });
          }
        }
        if (tagUpdates.length > 0) {
          db.transaction(() => {
            const stmt = db.prepare(
              "UPDATE tracks SET disc_number = ? WHERE id = ? AND COALESCE(disc_number, 1) <= 1",
            );
            for (const u of tagUpdates) {
              const res = stmt.run(u.disc, u.id);
              updatedTracks += res.changes;
            }
          })();
        }

        // Camada 2: provedor externo se ainda há colisão ou tracklist incompleta
        const hasCollision = Boolean(
          db
            .prepare(
              `SELECT 1 FROM tracks
               WHERE album_id = ? AND track_number IS NOT NULL
               GROUP BY disc_number, track_number
               HAVING COUNT(*) > 1
               LIMIT 1`,
            )
            .get(albumId),
        );
        const hasNullTrackNumber = Boolean(
          db
            .prepare(
              "SELECT 1 FROM tracks WHERE album_id = ? AND track_number IS NULL LIMIT 1",
            )
            .get(albumId),
        );
        const trackCountRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    SUM(CASE WHEN file_path IS NULL THEN 1 ELSE 0 END) AS unhydrated_cnt
             FROM tracks WHERE album_id = ?`,
          )
          .get(albumId) as { cnt: number; unhydrated_cnt: number };
        const hasNoHydratedTracks = (trackCountRow.unhydrated_cnt ?? 0) === 0;

        if (
          (hasCollision ||
            hasNullTrackNumber ||
            hasNoHydratedTracks ||
            !album.year ||
            trackCountRow.cnt <= 2) &&
          album.title &&
          album.title !== "Unknown" &&
          album.title !== "Single"
        ) {
          const res = await hydrateAlbumTracklist(db, {
            albumId: album.id,
            albumTitle: album.title,
            artistName: album.artist_name,
            albumCoverUrl: album.cover_path,
            entityOrigin: album.origin || "library",
            preferDeezer: true,
          });
          updatedTracks += res.updated;
          insertedTracks += res.inserted;
          // Rate-limit gentil entre consultas externas
          await new Promise((r) => setTimeout(r, 800));
        }

        processedAlbums++;
      } catch (err: any) {
        console.warn(
          `[backfill] Erro no álbum ${albumId}:`,
          err?.message || err,
        );
      }
    }

    db.prepare(
      "INSERT OR IGNORE INTO __migrations (name, applied_at) VALUES (?, strftime('%s','now'))",
    ).run(BACKFILL_KEY);

    if (updatedTracks > 0 || insertedTracks > 0) {
      console.log(
        `[backfill] Concluído: ${processedAlbums} álbuns, ${updatedTracks} faixas atualizadas, ${insertedTracks} faixas hidratadas.`,
      );
    }
    return { processedAlbums, updatedTracks, insertedTracks };
  } finally {
    backfillRunning = false;
  }
}

export function scheduleDiscNumberBackfill(): void {
  const timer = setTimeout(() => {
    runDiscNumberBackfill().catch((err) => {
      console.warn("[backfill] Erro no backfill de disc_number:", err?.message || err);
    });
  }, 5000);
  timer.unref?.();
}
