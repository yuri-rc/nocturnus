import type Database from "better-sqlite3";
import { listDownloadJobsByStatuses } from "../../infrastructure/repositories/jobRepository.js";
import { normLoose } from "./catalogIdentityService.js";

export type AlbumTrackJobStatus = "queued" | "downloading" | "failed";

export function getAlbumJobStatusMaps(db: Database.Database) {
  const jobs = listDownloadJobsByStatuses(["pending", "running", "failed"], db);
  const jobStatusByTrackId = new Map<string, AlbumTrackJobStatus>();
  const jobStatusByKey = new Map<string, AlbumTrackJobStatus>();

  for (const j of jobs) {
    let payload: any;
    try {
      payload = JSON.parse(j.payload);
    } catch {
      continue;
    }
    const mappedStatus: AlbumTrackJobStatus =
      j.status === "running"
        ? "downloading"
        : j.status === "pending"
          ? "queued"
          : "failed";

    const targetId =
      typeof payload?.targetTrackId === "string" ? payload.targetTrackId : null;
    if (targetId && !jobStatusByTrackId.has(targetId)) {
      jobStatusByTrackId.set(targetId, mappedStatus);
    }

    const title = String(payload?.query?.title || "").trim().toLowerCase();
    const album = String(payload?.query?.album || "").trim().toLowerCase();
    if (title && album) {
      const key = `${album}::${title}`;
      if (!jobStatusByKey.has(key)) {
        jobStatusByKey.set(key, mappedStatus);
      }
    }
  }

  return { jobStatusByTrackId, jobStatusByKey };
}

export function getActiveAlbumJobsMap(
  db: Database.Database,
): Map<string, "downloading" | "queued"> {
  const jobs = listDownloadJobsByStatuses(["pending", "running"], db);
  const map = new Map<string, "downloading" | "queued">();
  for (const job of jobs) {
    let payload: any;
    try {
      payload = JSON.parse(job.payload);
    } catch {
      continue;
    }
    const q = payload?.query;
    if (!q?.album || !q?.artist) continue;
    const status: "downloading" | "queued" =
      job.status === "running" ? "downloading" : "queued";
    const key = `${normLoose(q.artist)}::${normLoose(q.album)}`;
    if (map.get(key) !== "downloading") {
      map.set(key, status);
    }
  }
  return map;
}
