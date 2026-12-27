import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export interface RetrospectiveSnapshotRow {
  period_type: string;
  period_key: string;
  payload_json: string;
  generated_at: number;
  seen_at: number | null;
}

export function listUserRetrospectiveSnapshots(
  userId: string,
  db: Database.Database = getDb(),
): RetrospectiveSnapshotRow[] {
  return db
    .prepare(
      `SELECT period_type, period_key, payload_json, generated_at, seen_at
       FROM retrospective_snapshots
       WHERE user_id = ?
       ORDER BY generated_at DESC`,
    )
    .all(userId) as RetrospectiveSnapshotRow[];
}

export function findUserRetrospectiveSnapshot(
  userId: string,
  periodType: string,
  periodKey: string,
  db: Database.Database = getDb(),
): { payload_json: string; seen_at: number | null } | null {
  const row = db
    .prepare(
      `SELECT payload_json, seen_at
       FROM retrospective_snapshots
       WHERE user_id = ? AND period_type = ? AND period_key = ?`,
    )
    .get(userId, periodType, periodKey) as
    | { payload_json: string; seen_at: number | null }
    | undefined;
  return row || null;
}

export function markRetrospectiveSnapshotSeen(
  userId: string,
  periodType: string,
  periodKey: string,
  seenAt: number,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare(
      `UPDATE retrospective_snapshots
       SET seen_at = COALESCE(seen_at, ?)
       WHERE user_id = ? AND period_type = ? AND period_key = ?`,
    )
    .run(seenAt, userId, periodType, periodKey);
  return result.changes > 0;
}
