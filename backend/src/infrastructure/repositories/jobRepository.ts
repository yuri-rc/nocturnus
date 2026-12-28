import type Database from "better-sqlite3";
import { generateId, getDb, nowSeconds } from "../database/client.js";
import type { Job } from "../../core/types/domain.js";

export type DownloadJobStatus = "pending" | "running" | "failed";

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

export { createJob as insertJob };

export function listDownloadJobsByStatuses(
  statuses: DownloadJobStatus[],
  db: Database.Database = getDb(),
): Array<{ status: string; payload: string }> {
  if (statuses.length === 0) return [];
  const placeholders = statuses.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT status, payload
       FROM jobs
       WHERE type = 'download'
         AND status IN (${placeholders})
       ORDER BY created_at DESC`,
    )
    .all(...statuses) as Array<{ status: string; payload: string }>;
}

export function listAllDownloadJobs(db: Database.Database = getDb()): Job[] {
  return db
    .prepare("SELECT * FROM jobs WHERE type = 'download' ORDER BY created_at DESC")
    .all() as Job[];
}

export function listUserJobs(
  params: { userId: string; status?: string; limit: number; offset: number },
  db: Database.Database = getDb(),
): Job[] {
  let sql = "SELECT * FROM jobs WHERE user_id = ?";
  const values: unknown[] = [params.userId];
  if (params.status) {
    sql += " AND status = ?";
    values.push(params.status);
  }
  sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  values.push(params.limit, params.offset);
  return db.prepare(sql).all(...values) as Job[];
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

export function findJobByIdForUser(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): Job | null {
  const job = db
    .prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?")
    .get(id, userId) as Job | undefined;
  return job || null;
}

export function listDownloadJobsByReleaseId(
  releaseId: string,
  db: Database.Database = getDb(),
): Array<{ status: string; payload: string }> {
  return db
    .prepare(
      `SELECT status, payload
       FROM jobs
       WHERE type = 'download'
         AND json_extract(payload, '$.releaseId') = ?
       ORDER BY created_at DESC`,
    )
    .all(releaseId) as Array<{ status: string; payload: string }>;
}

export function findActiveTrackJobByTargetTrackId(
  trackId: string,
  db: Database.Database = getDb(),
): Job | null {
  const job = db
    .prepare(
      `SELECT * FROM jobs
       WHERE type = 'download'
         AND status IN ('pending', 'running')
         AND json_extract(payload, '$.targetTrackId') = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(trackId) as Job | undefined;
  return job || null;
}

export function findActiveTrackJobForUser(
  userId: string,
  query: { artist?: string; title?: string; isrc?: string },
  targetTrackId?: string,
  db: Database.Database = getDb(),
): Job | null {
  const cleanTargetId = targetTrackId ? String(targetTrackId).trim() : "";
  if (cleanTargetId) {
    const byTarget = db
      .prepare(
        "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND json_extract(payload,'$.targetTrackId') = ?",
      )
      .get(userId, cleanTargetId) as Job | undefined;
    if (byTarget) return byTarget;
  }
  const isrc = query?.isrc ? String(query.isrc).trim() : "";
  if (isrc) {
    const byIsrc = db
      .prepare(
        "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND json_extract(payload,'$.query.isrc') = ?",
      )
      .get(userId, isrc) as Job | undefined;
    if (byIsrc) return byIsrc;
  }
  const artist = String(query?.artist || "")
    .toLowerCase()
    .trim();
  const title = String(query?.title || "")
    .toLowerCase()
    .trim();
  if (!artist || !title) return null;
  const byArtistTitle = db
    .prepare(
      "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND lower(json_extract(payload,'$.query.artist')) = ? AND lower(json_extract(payload,'$.query.title')) = ?",
    )
    .get(userId, artist, title) as Job | undefined;
  return byArtistTitle || null;
}

export function resetFailedTrackJobPayload(
  id: string,
  mergedPayload: Record<string, unknown>,
  db: Database.Database = getDb(),
): Job | null {
  db.prepare(
    "UPDATE jobs SET payload = ?, status = 'pending', retry_count = retry_count + 1, error_message = NULL, completed_at = NULL, started_at = NULL WHERE id = ?",
  ).run(JSON.stringify(mergedPayload), id);
  const job = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as
    | Job
    | undefined;
  return job || null;
}

export function resetJobPayloadForRetry(
  id: string,
  mergedPayload: Record<string, unknown>,
  db: Database.Database = getDb(),
): Job | null {
  return resetFailedTrackJobPayload(id, mergedPayload, db);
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

export function claimNextPendingJob(
  db: Database.Database = getDb(),
): Job | null {
  const tx = db.transaction((): Job | null => {
    const job = db
      .prepare(
        `SELECT * FROM jobs
         WHERE status = 'pending'
         ORDER BY CASE WHEN type = 'download' THEN 0 ELSE 1 END, created_at ASC
         LIMIT 1`,
      )
      .get() as Job | undefined;
    if (!job) return null;

    const startedAt = nowSeconds();
    const result = db
      .prepare(
        "UPDATE jobs SET status = 'running', started_at = ? WHERE id = ? AND status = 'pending'",
      )
      .run(startedAt, job.id);
    if (result.changes === 0) return null;

    return { ...job, status: "running", started_at: startedAt };
  });
  return tx();
}

export function recoverStaleRunningJobs(
  db: Database.Database = getDb(),
): number {
  const result = db
    .prepare(
      "UPDATE jobs SET status = 'pending', started_at = NULL WHERE status = 'running'",
    )
    .run();
  return result.changes;
}

export function isJobCancelledOrNotRunning(
  id: string,
  db: Database.Database = getDb(),
): boolean {
  const row = db
    .prepare("SELECT status FROM jobs WHERE id = ?")
    .get(id) as { status: string } | undefined;
  return !row || row.status !== "running";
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
): boolean {
  const result = db
    .prepare(
      "UPDATE jobs SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'running'",
    )
    .run(nowSeconds(), id);
  return result.changes > 0;
}

export function markJobFailed(
  id: string,
  error: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare(
      "UPDATE jobs SET status = 'failed', error_message = ?, completed_at = ? WHERE id = ? AND status = 'running'",
    )
    .run(error, nowSeconds(), id);
  return result.changes > 0;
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
