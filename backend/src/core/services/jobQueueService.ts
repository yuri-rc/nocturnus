import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import {
  deezerGetArtistImage,
  spotifySearchArtist,
  spotifySearchAlbum,
  lrclibGetLyrics,
  mbLookupIsrcMetadata,
} from "../../infrastructure/providers/index.js";
import { config } from "../../config/index.js";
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
import { execFileSync } from "child_process";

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

    const file = result.files[0];
    const isRadioJob = job.type === "radio" || payload.origin === "radio";
    const entityOrigin: "library" | "radio" = isRadioJob ? "radio" : "library";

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

  let artist = db
    .prepare("SELECT id, origin FROM artists WHERE name = ? COLLATE NOCASE")
    .get(query.artist) as any;
  if (!artist) {
    const artistId = generateId();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run(artistId, query.artist, entityOrigin, nowSeconds());
    artist = { id: artistId, origin: entityOrigin };
  } else if (!isRadioJob && artist.origin === "radio") {
    db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(artist.id);
  }

  const albumTitle = query.album || "Unknown";
  let album = db
    .prepare("SELECT id, origin FROM albums WHERE title = ? AND artist_id = ?")
    .get(albumTitle, artist.id) as any;

  const relAlbumDir = path.join(query.artist, albumTitle);
  const mountAlbumFolder = path.join(config.musicLibraryPath, relAlbumDir);

  if (!album) {
    const albumId = generateId();
    let albumYear = query.year ?? null;
    if (!albumYear) {
      try {
        const sp = await spotifySearchAlbum(albumTitle, query.artist);
        if (sp?.[0]?.release_date) {
          albumYear = parseInt(sp[0].release_date.slice(0, 4), 10) || null;
        }
      } catch {}
    }

    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
      albumId,
      artist.id,
      albumTitle,
      mountAlbumFolder,
      albumYear,
      entityOrigin,
      nowSeconds(),
    );
    album = { id: albumId, origin: entityOrigin };
  } else if (!isRadioJob && album.origin === "radio") {
    db.prepare("UPDATE albums SET origin = 'library' WHERE id = ?").run(album.id);
  }

  const destinationRelPath = path.join(relAlbumDir, path.basename(file.path));
  await storageAdapter.saveTrack(destinationRelPath, file.path);

  // 1. Extrai ou obtém a capa do álbum/faixa localmente antes de limpar o outDir
  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }

  const albumCoverFileName = `album__${album.id}.jpg`;
  const albumCoverPath = path.join(config.coversCacheDir, albumCoverFileName);

  if (!fs.existsSync(albumCoverPath) || fs.statSync(albumCoverPath).size === 0) {
    // 1. Prioridade máxima: Capa oficial 1:1 do Spotify vinda do payload
    let imgUrl = query.albumCoverUrl || query.albumImage || query.coverUrl;

    // 2. Se não veio no payload, busca a capa oficial do álbum no Spotify
    if (!imgUrl && albumTitle && albumTitle !== "Unknown") {
      try {
        const sp = await spotifySearchAlbum(albumTitle, query.artist);
        imgUrl = sp?.[0]?.images?.[0]?.url;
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
    if (!fs.existsSync(albumCoverPath) || fs.statSync(albumCoverPath).size === 0) {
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
      let artistImgUrl = await deezerGetArtistImage(query.artist);
      if (!artistImgUrl) {
        const sp = await spotifySearchArtist(query.artist);
        artistImgUrl = sp?.[0]?.images?.[0]?.url;
      }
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

  const existingTrack = db
    .prepare(
      "SELECT id, origin FROM tracks WHERE album_id = ? AND LOWER(title) = LOWER(?)",
    )
    .get(album.id, query.title || "") as any;

  let trackId = existingTrack?.id;
  const trackArtistName = query.trackArtist || query.artist || artist.name || null;
  const finalMountPath = path.join(
    mountAlbumFolder,
    path.basename(file.path),
  );

  if (!existingTrack) {
    trackId = generateId();
    db.prepare(
      `
      INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, isrc, cover_path, artist_name, origin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      trackId,
      album.id,
      query.title,
      finalMountPath,
      query.trackNumber ?? null,
      query.duration ?? null,
      query.isrc ?? null,
      albumCoverUrl,
      trackArtistName,
      entityOrigin,
      nowSeconds(),
    );
  } else {
    db.prepare(
      "UPDATE tracks SET file_path = ?, cover_path = COALESCE(?, cover_path), artist_name = COALESCE(?, artist_name) WHERE id = ?",
    ).run(finalMountPath, albumCoverUrl, trackArtistName, trackId);
    if (!isRadioJob && existingTrack.origin === "radio") {
      promoteTrackToLibrary(trackId);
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
