import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import {
  createJob,
  findJobById,
} from "../../infrastructure/repositories/jobRepository.js";
import {
  cancelJob,
  drainActiveWorkerJobs,
  getWorkerStatus,
  startJobWorker,
  stopJobWorker,
  wakeJobWorker,
} from "./jobQueueService.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  db.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)").run(
    "user-1",
    "Tester",
    1000,
  );
  return db;
}

describe("jobQueueService parallel worker pool", () => {
  it("runs up to configured concurrency simultaneously and exposes multi-job status", async () => {
    const db = createTestDb();
    for (let i = 1; i <= 5; i++) {
      createJob(
        "user-1",
        "download",
        {
          type: "track",
          query: { title: `Track ${i}`, artist: `Artist ${i}`, album: "Album" },
        },
        db,
      );
    }

    let active = 0;
    let peak = 0;
    const resolvers = new Map<string, () => void>();
    const startedIds: string[] = [];

    startJobWorker({
      db,
      concurrency: 4,
      pollIntervalMs: 50,
      executor: async (job, { onProgress }) => {
        startedIds.push(job.id);
        active += 1;
        peak = Math.max(peak, active);
        onProgress(50);
        await new Promise<void>((resolve) => {
          resolvers.set(job.id, resolve);
        });
        active -= 1;
      },
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 60));

      assert.equal(startedIds.length, 4);
      assert.equal(peak, 4);

      const status = getWorkerStatus();
      assert.equal(status.running, true);
      assert.equal(status.runningCount, 4);
      assert.equal(status.concurrency, 4);
      assert.equal(status.activeJobs.length, 4);
      assert.equal(status.currentJobId, startedIds[0]);
      assert.equal(status.currentTitle, "Artist 1 - Track 1");
      assert.equal(status.progress, 50);

      // Finish one slot and ensure the 5th job starts immediately
      resolvers.get(startedIds[0])!();
      wakeJobWorker();
      await new Promise((resolve) => setTimeout(resolve, 60));

      assert.equal(startedIds.length, 5);
      for (const id of startedIds.slice(1)) {
        resolvers.get(id)?.();
      }
      await drainActiveWorkerJobs();

      const finalStatus = getWorkerStatus();
      assert.equal(finalStatus.running, false);
      assert.equal(finalStatus.runningCount, 0);
      assert.equal(finalStatus.activeJobs.length, 0);
      assert.equal(finalStatus.currentJobId, null);
    } finally {
      stopJobWorker();
      for (const resolve of resolvers.values()) resolve();
      await drainActiveWorkerJobs();
    }
  });

  it("cancels only the targeted job without aborting parallel siblings", async () => {
    const db = createTestDb();
    const j1 = createJob(
      "user-1",
      "download",
      { type: "track", query: { title: "One", artist: "A" } },
      db,
    );
    const j2 = createJob(
      "user-1",
      "download",
      { type: "track", query: { title: "Two", artist: "B" } },
      db,
    );

    const cancelledSignals: string[] = [];
    const resolvers = new Map<string, () => void>();

    startJobWorker({
      db,
      concurrency: 2,
      pollIntervalMs: 50,
      onCancelRunning: (jobId) => cancelledSignals.push(jobId),
      executor: async (job) => {
        await new Promise<void>((resolve) => {
          resolvers.set(job.id, resolve);
        });
      },
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.equal(getWorkerStatus().runningCount, 2);

      const cancelled = cancelJob(j1.id);
      assert.equal(cancelled, true);
      assert.deepEqual(cancelledSignals, [j1.id]);
      assert.equal(getWorkerStatus().runningCount, 1);
      assert.equal(getWorkerStatus().currentJobId, j2.id);

      // Even if j1 finishes executing later, its cancelled status must NOT be overwritten
      resolvers.get(j1.id)?.();
      resolvers.get(j2.id)?.();
      await drainActiveWorkerJobs();

      const after1 = findJobById(j1.id, db)!;
      const after2 = findJobById(j2.id, db)!;
      assert.equal(after1.status, "failed");
      assert.equal(after1.error_message, "Cancelled by user");
      assert.equal(after2.status, "completed");
    } finally {
      stopJobWorker();
      for (const resolve of resolvers.values()) resolve();
      await drainActiveWorkerJobs();
    }
  });
});
