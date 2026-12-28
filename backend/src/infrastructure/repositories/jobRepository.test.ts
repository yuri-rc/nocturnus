import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import {
  claimNextPendingJob,
  createJob,
  findJobById,
  findJobStatus,
  findNextPendingJob,
  isJobCancelledOrNotRunning,
  markJobRunning,
  markJobCompleted,
  markJobFailed,
  markJobCancelled,
  recoverStaleRunningJobs,
  resetJobForRetry,
} from "./jobRepository.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  db.prepare(
    "INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)",
  ).run("user-1", "Tester", 1000);
  return db;
}

describe("jobRepository", () => {
  it("creates and retrieves a job by id and status", () => {
    const db = createTestDb();
    const created = createJob("user-1", "download", { title: "Song A" }, db);

    assert.equal(created.user_id, "user-1");
    assert.equal(created.type, "download");
    assert.equal(created.status, "pending");
    assert.deepEqual(JSON.parse(created.payload), { title: "Song A" });

    assert.deepEqual(findJobById(created.id, db), created);
    assert.equal(findJobStatus(created.id, db), "pending");
    assert.equal(findJobById("missing-id", db), null);
    assert.equal(findJobStatus("missing-id", db), null);
  });

  it("prioritizes download jobs over older radio jobs and keeps FIFO within same type", () => {
    const db = createTestDb();

    const radioOld = createJob("user-1", "radio", { n: 1 }, db);
    const downloadFirst = createJob("user-1", "download", { n: 2 }, db);
    const downloadSecond = createJob("user-1", "download", { n: 3 }, db);
    const radioNew = createJob("user-1", "radio", { n: 4 }, db);

    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(100, radioOld.id);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(200, downloadFirst.id);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(300, downloadSecond.id);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(400, radioNew.id);

    const next1 = findNextPendingJob(db);
    assert.equal(next1?.id, downloadFirst.id);
    markJobRunning(next1!.id, db);
    markJobCompleted(next1!.id, db);

    const next2 = findNextPendingJob(db);
    assert.equal(next2?.id, downloadSecond.id);
    markJobRunning(next2!.id, db);
    markJobCompleted(next2!.id, db);

    const next3 = findNextPendingJob(db);
    assert.equal(next3?.id, radioOld.id);
    markJobRunning(next3!.id, db);
    markJobCompleted(next3!.id, db);

    const next4 = findNextPendingJob(db);
    assert.equal(next4?.id, radioNew.id);
    markJobRunning(next4!.id, db);
    markJobCompleted(next4!.id, db);

    assert.equal(findNextPendingJob(db), null);
  });

  it("handles running, completed, failed and cancelled state transitions", () => {
    const db = createTestDb();

    const j1 = createJob("user-1", "download", { id: 1 }, db);
    markJobRunning(j1.id, db);
    const running = findJobById(j1.id, db)!;
    assert.equal(running.status, "running");
    assert.ok(running.started_at);

    markJobCompleted(j1.id, db);
    const completed = findJobById(j1.id, db)!;
    assert.equal(completed.status, "completed");
    assert.ok(completed.completed_at);

    const j2 = createJob("user-1", "radio", { id: 2 }, db);
    markJobRunning(j2.id, db);
    markJobFailed(j2.id, "Network timeout", db);
    const failed = findJobById(j2.id, db)!;
    assert.equal(failed.status, "failed");
    assert.equal(failed.error_message, "Network timeout");
    assert.ok(failed.completed_at);

    const j3 = createJob("user-1", "download", { id: 3 }, db);
    markJobCancelled(j3.id, db);
    const cancelled = findJobById(j3.id, db)!;
    assert.equal(cancelled.status, "failed");
    assert.equal(cancelled.error_message, "Cancelled by user");
    assert.ok(cancelled.completed_at);
  });

  it("resets failed or completed jobs for retry and rejects pending or running jobs", () => {
    const db = createTestDb();

    const pending = createJob("user-1", "download", {}, db);
    assert.equal(resetJobForRetry(pending.id, db), null);

    markJobRunning(pending.id, db);
    assert.equal(resetJobForRetry(pending.id, db), null);

    markJobFailed(pending.id, "boom", db);
    const retriedFromFailed = resetJobForRetry(pending.id, db)!;
    assert.equal(retriedFromFailed.status, "pending");
    assert.equal(retriedFromFailed.retry_count, 1);
    assert.equal(retriedFromFailed.error_message, null);
    assert.equal(retriedFromFailed.started_at, null);
    assert.equal(retriedFromFailed.completed_at, null);

    markJobRunning(pending.id, db);
    markJobCompleted(pending.id, db);
    const retriedFromCompleted = resetJobForRetry(pending.id, db)!;
    assert.equal(retriedFromCompleted.status, "pending");
    assert.equal(retriedFromCompleted.retry_count, 2);
    assert.equal(retriedFromCompleted.error_message, null);
    assert.equal(retriedFromCompleted.started_at, null);
    assert.equal(retriedFromCompleted.completed_at, null);
  });

  it("atomically claims pending jobs prioritizing download over radio without duplicates", () => {
    const db = createTestDb();
    const r1 = createJob("user-1", "radio", { n: 1 }, db);
    const d1 = createJob("user-1", "download", { n: 2 }, db);
    const d2 = createJob("user-1", "download", { n: 3 }, db);

    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(10, r1.id);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(20, d1.id);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(30, d2.id);

    const c1 = claimNextPendingJob(db);
    const c2 = claimNextPendingJob(db);
    const c3 = claimNextPendingJob(db);
    const c4 = claimNextPendingJob(db);

    assert.equal(c1?.id, d1.id);
    assert.equal(c1?.status, "running");
    assert.ok(c1?.started_at);

    assert.equal(c2?.id, d2.id);
    assert.equal(c2?.status, "running");

    assert.equal(c3?.id, r1.id);
    assert.equal(c3?.status, "running");

    assert.equal(c4, null);
  });

  it("recovers stale running jobs back to pending on boot", () => {
    const db = createTestDb();
    const j1 = createJob("user-1", "download", { n: 1 }, db);
    const j2 = createJob("user-1", "radio", { n: 2 }, db);
    const j3 = createJob("user-1", "download", { n: 3 }, db);

    markJobRunning(j1.id, db);
    markJobRunning(j2.id, db);
    markJobRunning(j3.id, db);
    markJobCompleted(j3.id, db);

    const recovered = recoverStaleRunningJobs(db);
    assert.equal(recovered, 2);

    assert.equal(findJobStatus(j1.id, db), "pending");
    assert.equal(findJobById(j1.id, db)?.started_at, null);
    assert.equal(findJobStatus(j2.id, db), "pending");
    assert.equal(findJobStatus(j3.id, db), "completed");
  });

  it("does not overwrite a cancelled job with completed or failed", () => {
    const db = createTestDb();
    const j = createJob("user-1", "download", { n: 1 }, db);
    markJobRunning(j.id, db);
    assert.equal(isJobCancelledOrNotRunning(j.id, db), false);

    markJobCancelled(j.id, db);
    assert.equal(isJobCancelledOrNotRunning(j.id, db), true);

    assert.equal(markJobCompleted(j.id, db), false);
    assert.equal(markJobFailed(j.id, "late error", db), false);

    const row = findJobById(j.id, db)!;
    assert.equal(row.status, "failed");
    assert.equal(row.error_message, "Cancelled by user");
  });
});
