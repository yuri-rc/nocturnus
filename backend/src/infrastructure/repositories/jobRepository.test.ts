import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import {
  createJob,
  findJobById,
  findJobStatus,
  findNextPendingJob,
  markJobRunning,
  markJobCompleted,
  markJobFailed,
  markJobCancelled,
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
    markJobCompleted(next1!.id, db);

    const next2 = findNextPendingJob(db);
    assert.equal(next2?.id, downloadSecond.id);
    markJobCompleted(next2!.id, db);

    const next3 = findNextPendingJob(db);
    assert.equal(next3?.id, radioOld.id);
    markJobCompleted(next3!.id, db);

    const next4 = findNextPendingJob(db);
    assert.equal(next4?.id, radioNew.id);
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
});
