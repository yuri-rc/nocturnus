import { getDownloadAdapter } from "../../infrastructure/download/index.js";
import {
  createJob,
  findJobStatus,
  findNextPendingJob,
  markJobRunning as repoMarkJobRunning,
  markJobCompleted as repoMarkJobCompleted,
  markJobFailed as repoMarkJobFailed,
  markJobCancelled,
  resetJobForRetry,
} from "../../infrastructure/repositories/jobRepository.js";
import { domainEventBus } from "../events/eventBus.js";
import { processTrackJob } from "./trackIngestionService.js";
import type { Job } from "../types/domain.js";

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
  return createJob(userId, type, payload);
}

export function getNextPendingJob(): Job | null {
  return findNextPendingJob();
}

export function markJobRunning(id: string): void {
  repoMarkJobRunning(id);
}

export function markJobCompleted(id: string): void {
  repoMarkJobCompleted(id);
}

export function markJobFailed(id: string, error: string): void {
  repoMarkJobFailed(id, error);
}

export function cancelJob(id: string): boolean {
  const status = findJobStatus(id);
  if (!status) return false;

  if (status === "running") {
    const adapter = getDownloadAdapter();
    if (adapter.cancel) {
      adapter
        .cancel(id)
        .catch((e: any) => console.warn("[queue] cancel failed:", e.message));
    }
  }

  markJobCancelled(id);
  return true;
}

export function retryJob(id: string): Job | null {
  return resetJobForRetry(id);
}

export function startJobWorker(): void {
  if (workerLoopActive) return;
  workerLoopActive = true;
  runWorkerLoop().catch((err) => {
    console.error("[worker] Loop error:", err);
    workerLoopActive = false;
  });
}

export function stopJobWorker(): void {
  workerLoopActive = false;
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
      await processTrackJob(job, {
        onProgress: (p) => {
          currentProgress = p;
        },
      });
      markJobCompleted(job.id);
    } catch (err: any) {
      const errorMessage = err?.message || "Unknown error";
      console.error(`[worker] Job ${job.id} failed:`, errorMessage);
      markJobFailed(job.id, errorMessage);
      domainEventBus.emit("job:failed", {
        jobId: job.id,
        jobType: job.type,
        error: errorMessage,
      });
    } finally {
      isWorkerRunning = false;
      currentJobId = null;
      currentProgress = 0;
    }
  }
}
