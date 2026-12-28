import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import {
  getExternalAlbumCatalog,
  searchAlbum,
} from "../../infrastructure/providers/index.js";
import {
  findJobById,
  findJobByIdForUser,
  listAllDownloadJobs,
  listUserJobs,
  resetJobPayloadForRetry,
} from "../../infrastructure/repositories/jobRepository.js";
import {
  BadGatewayError,
  DomainError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  materializeAlbumForDownload,
  materializeSingleTrackForDownload,
} from "./albumMaterializationService.js";
import { buildDownloadSessions } from "./downloadSessionBuilder.js";
import {
  cancelJob,
  getWorkerStatus,
  retryJob,
  wakeJobWorker,
} from "./jobQueueService.js";
import { upsertTrackJob } from "./trackDownloadEnqueueService.js";

export async function enqueueSingleDownload(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
) {
  if (!body?.type || !body?.query) {
    throw new ValidationError("type and query are required");
  }
  if (body.type === "track") {
    const materialized = await materializeSingleTrackForDownload(db, {
      artist: String(body.query.artist || ""),
      trackArtist: body.query.trackArtist,
      title: String(body.query.title || ""),
      album: body.query.album,
      isrc: body.query.isrc,
      duration: body.query.duration,
      externalId: body.query.externalId,
      externalAlbumId: body.query.externalAlbumId,
      artistExternalId: body.query.artistExternalId,
      artistImageUrl: body.query.artistImageUrl,
      albumCoverUrl: body.query.albumCoverUrl,
      trackNumber: body.query.trackNumber,
      discNumber: body.query.discNumber,
      year: body.query.year,
    });
    const job = upsertTrackJob(
      userId,
      body.query,
      {
        targetTrackId: materialized.localTrackId,
        targetAlbumId: materialized.albumId,
      },
      db,
    );
    wakeJobWorker();
    return {
      ...job,
      localAlbumId: materialized.albumId,
      localTrackId: materialized.localTrackId,
    };
  }
  const job = upsertTrackJob(userId, body.query, {}, db);
  wakeJobWorker();
  return job;
}

export async function enqueueAlbumDownload(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
) {
  const rawExternalId =
    typeof body?.externalId === "string" ? body.externalId.trim() : "";
  const queryAlbum =
    typeof body?.query === "string"
      ? body.query.trim()
      : typeof body?.query?.album === "string"
        ? body.query.album.trim()
        : "";
  const queryArtist =
    typeof body?.query === "object" && typeof body?.query?.artist === "string"
      ? body.query.artist.trim()
      : undefined;

  if (!rawExternalId && !queryAlbum) {
    throw new ValidationError("externalId or query is required");
  }

  let albumTitle: string;
  let artistName: string;
  let artistExternalId: string | undefined;
  let resolvedExternalAlbumId: string | undefined = rawExternalId || undefined;
  let year: number | undefined;
  let artistImageUrl: string | undefined;
  let albumCoverUrl: string | undefined;
  let tracks: Array<{
    title: string;
    artist: string;
    duration?: number;
    isrc?: string;
    externalId?: string;
    trackNumber?: number;
    discNumber?: number;
  }>;

  try {
    let bestFallback: any;
    let targetExternalId = rawExternalId;
    if (!targetExternalId) {
      const found = await searchAlbum(queryAlbum, queryArtist);
      bestFallback = found.find((a) => a.externalId) || found[0];
      if (!bestFallback?.externalId) {
        throw new NotFoundError("Album not found in catalog");
      }
      targetExternalId = bestFallback.externalId;
    }
    const cat = await getExternalAlbumCatalog(targetExternalId);
    albumTitle = cat.album.title || bestFallback?.title;
    artistName = cat.album.artist || bestFallback?.artist || queryArtist || "";
    artistExternalId = cat.album.artistExternalId;
    resolvedExternalAlbumId =
      cat.album.externalId || bestFallback?.externalId || resolvedExternalAlbumId;
    year = cat.album.year ?? bestFallback?.year;
    artistImageUrl = cat.album.artistImage;
    albumCoverUrl = cat.album.image || bestFallback?.image;
    tracks = cat.tracks.map((t) => ({
      title: t.title,
      artist: t.artist || artistName,
      duration: t.duration,
      isrc: t.isrc,
      externalId: t.externalId,
      trackNumber: t.trackNumber,
      discNumber: t.discNumber,
    }));
  } catch (err: any) {
    if (err instanceof DomainError) throw err;
    throw new BadGatewayError(`Catalog query error: ${err.message}`);
  }

  if (!tracks.length) {
    throw new NotFoundError("Could not fetch album tracks");
  }

  const materialized = materializeAlbumForDownload(db, {
    externalAlbumId: resolvedExternalAlbumId,
    artistName,
    artistExternalId,
    artistImageUrl,
    albumTitle,
    year,
    albumCoverUrl,
    tracks,
  });

  const missingPairs = tracks
    .map((t, idx) => ({ input: t, ref: materialized.tracks[idx] }))
    .filter(({ ref }) => !ref?.filePath);
  const skipped = tracks.length - missingPairs.length;

  const jobs = missingPairs.map(({ input: t, ref }) =>
    upsertTrackJob(
      userId,
      {
        artist: artistName,
        trackArtist: t.artist || artistName,
        title: t.title,
        album: albumTitle,
        isrc: t.isrc,
        externalId: t.externalId,
        externalAlbumId: resolvedExternalAlbumId,
        duration: t.duration,
        trackNumber: t.trackNumber,
        discNumber: t.discNumber ?? 1,
        year,
        artistImageUrl,
        albumCoverUrl,
      },
      { targetTrackId: ref.localTrackId, targetAlbumId: materialized.albumId },
      db,
    ),
  );

  if (jobs.length > 0) wakeJobWorker();

  return {
    localAlbumId: materialized.albumId,
    albumId: materialized.albumId,
    album: albumTitle,
    artist: artistName,
    jobsCreated: jobs.length,
    totalTracks: tracks.length,
    skipped,
    jobs,
  };
}

export function listDownloadSessions(db: Database.Database = getDb()) {
  const rows = listAllDownloadJobs(db);
  return { sessions: buildDownloadSessions(db, rows) };
}

export function getEnrichedWorkerStatus(db: Database.Database = getDb()) {
  const st = getWorkerStatus();
  if (st.currentJobId && !st.currentTitle) {
    const j = findJobById(st.currentJobId, db);
    if (j) {
      try {
        const p = JSON.parse(j.payload);
        return {
          ...st,
          currentTitle: `${p.query?.artist ? p.query.artist + " - " : ""}${p.query?.title || ""}`,
        };
      } catch {}
    }
  }
  return st;
}

export function listUserDownloadJobs(
  userId: string,
  query: { status?: string; limit?: string; offset?: string },
  db: Database.Database = getDb(),
) {
  const limit = Math.min(parseInt(String(query.limit ?? "20"), 10) || 20, 100);
  const offset = parseInt(String(query.offset ?? "0"), 10) || 0;
  return {
    jobs: listUserJobs({ userId, status: query.status, limit, offset }, db),
  };
}

export function getUserJobById(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const job = findJobByIdForUser(id, userId, db);
  if (!job) throw new NotFoundError("Not Found");
  return job;
}

export function cancelDownloadJob(id: string, db: Database.Database = getDb()) {
  if (!findJobById(id, db)) throw new NotFoundError("Not Found");
  if (!cancelJob(id)) throw new DomainError("Failed to cancel", 500);
  return { success: true };
}

export function deleteUserJob(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  if (!findJobByIdForUser(id, userId, db)) throw new NotFoundError("Not Found");
  if (!cancelJob(id)) throw new DomainError("Failed to cancel", 500);
}

export function retryDownloadJob(id: string, db: Database.Database = getDb()) {
  if (!findJobById(id, db)) throw new NotFoundError("Not Found");
  const job = retryJob(id);
  if (!job) {
    throw new ValidationError("Can only retry failed or completed jobs");
  }
  return job;
}

export function retryJobsWithLink(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
) {
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length) throw new ValidationError("items is required");
  const created: any[] = [];
  const urlRe = /^https?:\/\/.+/i;
  for (const it of items) {
    const sourceUrl = String(it?.sourceUrl || "").trim();
    if (!sourceUrl || !urlRe.test(sourceUrl) || !it?.query) continue;
    if (it.jobId) {
      const existing = findJobById(it.jobId, db);
      if (!existing) continue;
      const merged = {
        ...JSON.parse(existing.payload),
        query: it.query,
        sourceUrl,
      };
      const updated = resetJobPayloadForRetry(existing.id, merged, db);
      if (updated) created.push(updated);
    } else {
      created.push(upsertTrackJob(userId, it.query, { sourceUrl }, db));
    }
  }
  if (created.length > 0) wakeJobWorker();
  return { jobs: created };
}
