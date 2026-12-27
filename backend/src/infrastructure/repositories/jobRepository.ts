import type Database from "better-sqlite3";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../database/client.js";
import type { Job } from "../../core/types/domain.js";

export function createJob(
  userId: string,
  type: "download" | "radio",
  payload: object,
  db: Database.Database = getDb(),
): Job {
  const id = generateId();
  db.prepare(
    "INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, type, JSON.stringify(payload), "pending", nowSeconds());
  return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Job;
}

export function findJobById(
  id: string,
  db: Database.Database = getDb(),
): Job | null {
  const job = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as
    | Job
    | undefined;
  return job || null;
}

export function findJobStatus(
  id: string,
  db: Database.Database = getDb(),
): string | null {
  const row = db
    .prepare("SELECT status FROM jobs WHERE id = ?")
    .get(id) as { status: string } | undefined;
  return row ? row.status : null;
}

export function findNextPendingJob(
  db: Database.Database = getDb(),
): Job | null {
  const job = db
    .prepare(
      `SELECT * FROM jobs
       WHERE status = 'pending'
       ORDER BY CASE WHEN type = 'download' THEN 0 ELSE 1 END, created_at ASC
       LIMIT 1`,
    )
    .get() as Job | undefined;
  return job || null;
}

export function markJobRunning(
  id: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?",
  ).run(nowSeconds(), id);
}

export function markJobCompleted(
  id: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE jobs SET status = 'completed', completed_at = ? WHERE id = ?",
  ).run(nowSeconds(), id);
}

export function markJobFailed(
  id: string,
  error: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE jobs SET status = 'failed', error_message = ?, completed_at = ? WHERE id = ?",
  ).run(error, nowSeconds(), id);
}

export function markJobCancelled(
  id: string,
  db: Database.Database = getDb(),
): void {
  db.prepare(
    "UPDATE jobs SET status = 'failed', error_message = 'Cancelled by user', completed_at = ? WHERE id = ?",
  ).run(nowSeconds(), id);
}

export function resetJobForRetry(
  id: string,
  db: Database.Database = getDb(),
): Job | null {
  const job = findJobById(id, db);
  if (!job || (job.status !== "failed" && job.status !== "completed")) {
    return null;
  }
  db.prepare(
    "UPDATE jobs SET status = 'pending', retry_count = retry_count + 1, error_message = NULL, completed_at = NULL, started_at = NULL WHERE id = ?",
  ).run(id);
  return findJobById(id, db);
}
