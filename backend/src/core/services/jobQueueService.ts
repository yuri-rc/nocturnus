import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import {
  claimNextPendingJob,
  createJob,
  findJobStatus,
  findNextPendingJob,
  markJobRunning as repoMarkJobRunning,
  markJobCompleted as repoMarkJobCompleted,
  markJobFailed as repoMarkJobFailed,
  markJobCancelled,
  recoverStaleRunningJobs,
  resetJobForRetry,
} from "../../infrastructure/repositories/jobRepository.js";
import { domainEventBus } from "../events/eventBus.js";
import { processTrackJob } from "./trackIngestionService.js";
import type { Job } from "../types/domain.js";

export interface ActiveDownloadJob {
  jobId: string;
  title: string;
  artist: string;
  album?: string;
  type: "download" | "radio";
  progress: number;
}

interface ActiveJobState extends ActiveDownloadJob {
  startedAt: number;
}

export interface WorkerStatus {
  running: boolean;
  currentJobId: string | null;
  currentTitle: string | null;
  progress: number;
  runningCount: number;
  concurrency: number;
  activeJobs: ActiveDownloadJob[];
}

export interface WorkerStartOptions {
  concurrency?: number;
  pollIntervalMs?: number;
  db?: Database.Database;
  executor?: (
    job: Job,
    opts: { onProgress: (percent: number) => void },
  ) => Promise<unknown>;
  onCancelRunning?: (jobId: string) => void;
}

const activeJobsMap = new Map<string, ActiveJobState>();
const inFlight = new Map<string, Promise<void>>();
let workerLoopActive = false;
let currentConcurrency = config.downloadConcurrency;
let currentDbProvider: () => Database.Database | undefined = () => undefined;
let currentOnCancelRunning: ((jobId: string) => void) | null = null;
let wakeResolver: (() => void) | null = null;

function extractJobMetadata(job: Job): {
  title: string;
  artist: string;
  album?: string;
} {
  try {
    const parsed = JSON.parse(job.payload || "{}");
    const q = parsed?.query || {};
    const title = String(q.title || "").trim();
    const artist = String(q.artist || "").trim();
    const album = String(q.album || "").trim() || undefined;
    return { title, artist, album };
  } catch {
    return { title: "", artist: "" };
  }
}

function formatCurrentTitle(job: ActiveDownloadJob | null): string | null {
  if (!job) return null;
  if (job.artist && job.title) return `${job.artist} - ${job.title}`;
  return job.title || job.artist || null;
}

function waitForWakeOrTimeout(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (wakeResolver === onWake) wakeResolver = null;
      resolve();
    }, timeoutMs);
    const onWake = () => {
      clearTimeout(timer);
      if (wakeResolver === onWake) wakeResolver = null;
      resolve();
    };
    wakeResolver = onWake;
  });
}

export function wakeJobWorker(): void {
  const resolve = wakeResolver;
  if (resolve) {
    wakeResolver = null;
    resolve();
  }
}

export function getWorkerStatus(): WorkerStatus {
  const sorted = Array.from(activeJobsMap.values()).sort(
    (a, b) => a.startedAt - b.startedAt,
  );
  const first = sorted[0] ?? null;
  return {
    running: sorted.length > 0,
    currentJobId: first?.jobId ?? null,
    currentTitle: formatCurrentTitle(first),
    progress: first?.progress ?? 0,
    runningCount: sorted.length,
    concurrency: currentConcurrency,
    activeJobs: sorted.map(({ startedAt: _startedAt, ...item }) => item),
  };
}

export function enqueueJob(
  userId: string,
  type: "download" | "radio",
  payload: object,
): Job {
  const job = createJob(userId, type, payload);
  wakeJobWorker();
  return job;
}

export function getNextPendingJob(): Job | null {
  return findNextPendingJob();
}

export function markJobRunning(id: string): void {
  repoMarkJobRunning(id);
}

export function markJobCompleted(id: string): boolean {
  return repoMarkJobCompleted(id);
}

export function markJobFailed(id: string, error: string): boolean {
  return repoMarkJobFailed(id, error);
}

export function cancelJob(id: string): boolean {
  const db = currentDbProvider();
  const status = findJobStatus(id, db);
  if (!status) return false;

  const wasActiveInMemory = activeJobsMap.has(id);
  activeJobsMap.delete(id);

  if (status === "running" || wasActiveInMemory) {
    if (currentOnCancelRunning) {
      currentOnCancelRunning(id);
    } else {
      const adapter = getDownloadAdapter();
      if (adapter.cancel) {
        adapter
          .cancel(id)
          .catch((e: any) => console.warn("[queue] cancel failed:", e.message));
      }
    }
  }

  markJobCancelled(id, db);
  wakeJobWorker();
  return true;
}

export function retryJob(id: string): Job | null {
  const job = resetJobForRetry(id);
  if (job) wakeJobWorker();
  return job;
}

export function startJobWorker(opts: WorkerStartOptions = {}): void {
  if (workerLoopActive) return;

  const concurrency = Math.max(
    1,
    Math.floor(opts.concurrency ?? config.downloadConcurrency) || 1,
  );
  const pollIntervalMs = Math.max(20, opts.pollIntervalMs ?? 2000);
  const db = opts.db;
  const executor =
    opts.executor ??
    ((job: Job, execOpts: { onProgress: (percent: number) => void }) =>
      processTrackJob(job, { db, onProgress: execOpts.onProgress }));

  currentConcurrency = concurrency;
  currentDbProvider = () => db;
  currentOnCancelRunning = opts.onCancelRunning ?? null;

  const recovered = recoverStaleRunningJobs(db);
  if (recovered > 0) {
    console.warn(`[worker] Recovered ${recovered} stale running job(s) to pending`);
  }

  workerLoopActive = true;
  runWorkerLoop(concurrency, pollIntervalMs, db, executor).catch((err) => {
    console.error("[worker] Loop error:", err);
    workerLoopActive = false;
  });
}

export function stopJobWorker(): void {
  workerLoopActive = false;
  wakeJobWorker();
}

export async function drainActiveWorkerJobs(): Promise<void> {
  if (inFlight.size === 0) return;
  await Promise.allSettled(Array.from(inFlight.values()));
}

async function runSingleJob(
  job: Job,
  db: Database.Database | undefined,
  executor: (
    job: Job,
    opts: { onProgress: (percent: number) => void },
  ) => Promise<unknown>,
): Promise<void> {
  try {
    await executor(job, {
      onProgress: (p) => {
        const entry = activeJobsMap.get(job.id);
        if (entry) entry.progress = p;
      },
    });
    repoMarkJobCompleted(job.id, db);
  } catch (err: any) {
    const errorMessage = err?.message || "Unknown error";
    const updated = repoMarkJobFailed(job.id, errorMessage, db);
    if (updated) {
      console.error(`[worker] Job ${job.id} failed:`, errorMessage);
      domainEventBus.emit("job:failed", {
        jobId: job.id,
        jobType: job.type,
        error: errorMessage,
      });
    }
  }
}

async function runWorkerLoop(
  concurrency: number,
  pollIntervalMs: number,
  db: Database.Database | undefined,
  executor: (
    job: Job,
    opts: { onProgress: (percent: number) => void },
  ) => Promise<unknown>,
): Promise<void> {
  while (workerLoopActive) {
    while (workerLoopActive && inFlight.size < concurrency) {
      const job = claimNextPendingJob(db);
      if (!job) break;

      const meta = extractJobMetadata(job);
      activeJobsMap.set(job.id, {
        jobId: job.id,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        type: job.type,
        progress: 0,
        startedAt: Date.now(),
      });

      const task = runSingleJob(job, db, executor).finally(() => {
        activeJobsMap.delete(job.id);
        inFlight.delete(job.id);
        wakeJobWorker();
      });
      inFlight.set(job.id, task);
    }

    if (!workerLoopActive) break;
    await waitForWakeOrTimeout(pollIntervalMs);
  }
}
