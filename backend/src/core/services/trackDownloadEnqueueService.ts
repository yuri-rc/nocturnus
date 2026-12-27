import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import {
  findActiveTrackJobForUser,
  insertJob,
  resetFailedTrackJobPayload,
} from "../../infrastructure/repositories/jobRepository.js";

export function upsertTrackJob(
  userId: string,
  query: any,
  extra: {
    sourceUrl?: string;
    releaseId?: string;
    targetTrackId?: string;
    targetAlbumId?: string;
  } = {},
  db: Database.Database = getDb(),
): any {
  const existing = findActiveTrackJobForUser(
    userId,
    query,
    extra.targetTrackId,
    db,
  );
  const payload: any = { type: "track", query };
  if (extra.sourceUrl) payload.sourceUrl = extra.sourceUrl;
  if (extra.releaseId) payload.releaseId = extra.releaseId;
  if (extra.targetTrackId) payload.targetTrackId = extra.targetTrackId;
  if (extra.targetAlbumId) payload.targetAlbumId = extra.targetAlbumId;

  if (existing) {
    if (existing.status === "failed") {
      const merged = { ...JSON.parse(existing.payload), ...payload };
      return resetFailedTrackJobPayload(existing.id, merged, db);
    }
    return existing;
  }

  return insertJob(userId, "download", payload, db);
}
