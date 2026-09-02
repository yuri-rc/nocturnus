import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import { config } from "../../config/index.js";
import type { Job } from "../types/domain.js";
import path from "path";
import fs from "fs";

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
      "SELECT * FROM jobs WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1",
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

  const result = await downloadAdapter.download(
    {
      jobId: job.id,
      type: payload.type || "track",
      query: payload.query || {},
      outputDir: outDir,
      format: "mp3",
    },
    (p) => {
      currentProgress = p.percent || 0;
    },
  );

  if (result.status === "failed" || result.files.length === 0) {
    throw new Error(result.errors.join("; ") || "Download failed");
  }

  const query = payload.query || {};
  const file = result.files[0];

  let artist = db
    .prepare("SELECT id FROM artists WHERE name = ? COLLATE NOCASE")
    .get(query.artist) as any;
  if (!artist) {
    const artistId = generateId();
    db.prepare(
      "INSERT INTO artists (id, name, created_at) VALUES (?, ?, ?)",
    ).run(artistId, query.artist, nowSeconds());
    artist = { id: artistId };
  }

  const albumTitle = query.album || "Unknown";
  let album = db
    .prepare("SELECT id FROM albums WHERE title = ? AND artist_id = ?")
    .get(albumTitle, artist.id) as any;

  const relAlbumDir = path.join(query.artist, albumTitle);
  const mountAlbumFolder = path.join(config.musicLibraryPath, relAlbumDir);

  if (!album) {
    const albumId = generateId();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(
      albumId,
      artist.id,
      albumTitle,
      mountAlbumFolder,
      query.year ?? null,
      nowSeconds(),
    );
    album = { id: albumId };
  }

  const destinationRelPath = path.join(relAlbumDir, path.basename(file.path));
  await storageAdapter.saveTrack(destinationRelPath, file.path);

  const existingTrack = db
    .prepare(
      "SELECT id FROM tracks WHERE album_id = ? AND LOWER(title) = LOWER(?)",
    )
    .get(album.id, query.title || "") as any;

  if (!existingTrack) {
    const trackId = generateId();
    const finalMountPath = path.join(
      mountAlbumFolder,
      path.basename(file.path),
    );
    db.prepare(
      `
      INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, isrc, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      trackId,
      album.id,
      query.title,
      finalMountPath,
      query.trackNumber ?? null,
      query.duration ?? null,
      query.isrc ?? null,
      nowSeconds(),
    );
  }

  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch (e) {}
}
