import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import { lrclibGetLyrics } from "../../infrastructure/providers/lrclib.js";
import {
  findActiveTrackJobByTargetTrackId,
  insertJob,
} from "../../infrastructure/repositories/jobRepository.js";
import {
  findTrackForDownloadById,
  findTrackForLyricsById,
  findTrackForStreamById,
  findTrackPreviewById,
  findTracksByIds,
  findTrackWithMetaById,
  listDownloadedTracks,
  updateTrackLyrics,
} from "../../infrastructure/repositories/trackRepository.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import {
  ConflictError,
  NotFoundError,
  RangeNotSatisfiableError,
} from "../errors/domainErrors.js";
import { parseDiscNumber } from "./discNumber.js";

export function listTracks(
  query: {
    search?: string;
    albumId?: string;
    artistId?: string;
    limit?: string;
    offset?: string;
  },
  db: Database.Database = getDb(),
) {
  const limit = Math.min(parseInt(query.limit || "20", 10) || 20, 100);
  const offset = parseInt(query.offset || "0", 10) || 0;
  const { tracks, total } = listDownloadedTracks(
    {
      search: query.search,
      albumId: query.albumId,
      artistId: query.artistId,
      limit,
      offset,
    },
    db,
  );
  return { tracks, total, limit, offset };
}

export function getTracksBatch(
  rawIds: unknown,
  db: Database.Database = getDb(),
) {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return { tracks: [] };
  }
  const uniqueIds = Array.from(
    new Set(
      rawIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      ),
    ),
  ).slice(0, 200);
  if (uniqueIds.length === 0) {
    return { tracks: [] };
  }
  return { tracks: findTracksByIds(uniqueIds, db) };
}

export function getTrackById(id: string, db: Database.Database = getDb()) {
  const track = findTrackWithMetaById(id, db);
  if (!track) throw new NotFoundError("Not Found");
  return track;
}

export async function prepareTrackStream(
  id: string,
  rangeHeader: string | undefined,
  db: Database.Database = getDb(),
) {
  const track = findTrackForStreamById(id, db);
  if (!track) {
    throw new NotFoundError("Track not found in database", {
      error: "TRACK_NOT_FOUND",
      message: "Track not found in database",
    });
  }
  if (!track.file_path) {
    throw new ConflictError("Track is not downloaded on the server", {
      error: "TRACK_NOT_DOWNLOADED",
      message: "Track is not downloaded on the server",
    });
  }

  const storage = getStorageAdapter();
  let parsedRange: { start: number; end?: number } | undefined;
  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : undefined;
    parsedRange = { start, end };
  }

  let result;
  try {
    result = await storage.getTrackStream(track.file_path, parsedRange);
  } catch {
    throw new NotFoundError("File unavailable in storage");
  }

  if (
    parsedRange &&
    (parsedRange.start >= result.totalSize ||
      (parsedRange.end !== undefined && parsedRange.end >= result.totalSize))
  ) {
    result.stream.destroy();
    throw new RangeNotSatisfiableError("Range Not Satisfiable");
  }

  const trackLabel = `${track.artist_name} - ${track.title}`;
  if (!parsedRange) {
    return {
      kind: "full" as const,
      storageName: storage.name,
      trackLabel,
      stream: result.stream,
      headers: {
        "Content-Type": result.contentType,
        "Content-Length": result.totalSize,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=604800, immutable",
        ETag: `"${track.id}"`,
        "X-Stream-Storage": storage.name,
      },
    };
  }

  const end = parsedRange.end ?? result.totalSize - 1;
  return {
    kind: "partial" as const,
    storageName: storage.name,
    trackLabel,
    stream: result.stream,
    headers: {
      "Content-Type": result.contentType,
      "Content-Range": `bytes ${parsedRange.start}-${end}/${result.totalSize}`,
      "Content-Length": result.contentLength,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=604800, immutable",
      ETag: `"${track.id}"`,
      "X-Stream-Storage": storage.name,
    },
  };
}

export function getTrackPreview(id: string, db: Database.Database = getDb()) {
  const track = findTrackPreviewById(id, db);
  if (!track?.preview_url) {
    throw new NotFoundError("Preview not available");
  }
  return { previewUrl: track.preview_url };
}

export async function fetchAndSaveTrackLyrics(
  id: string,
  db: Database.Database = getDb(),
) {
  const track = findTrackForLyricsById(id, db);
  if (!track) throw new NotFoundError("Not Found");

  const trackArtist = track.artist_name || track.album_artist_name || "";
  const lyrics = await lrclibGetLyrics(
    track.title,
    trackArtist,
    track.album_title || "",
    track.duration || undefined,
  );
  const text = lyrics.synced || lyrics.plain;
  if (!text) throw new NotFoundError("Lyrics not found");

  updateTrackLyrics(track.id, text, lyrics.isSynced, db);
  return { id: track.id, lyrics: text, lyricsSynced: lyrics.isSynced };
}

export function enqueueTrackDownload(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const track = findTrackForDownloadById(id, db);
  if (!track) throw new NotFoundError("Not Found");

  if (track.file_path) {
    return {
      statusCode: 200,
      body: {
        status: "completed",
        alreadyDownloaded: true,
        trackId: track.id,
      },
    };
  }

  const activeJob = findActiveTrackJobByTargetTrackId(track.id, db);
  if (activeJob) {
    return {
      statusCode: 200,
      body: {
        job: activeJob,
        status: activeJob.status === "running" ? "downloading" : "queued",
        deduplicated: true,
      },
    };
  }

  const artistName = track.album_artist_name || track.artist_name || "Unknown";
  const job = insertJob(
    userId,
    "download",
    {
      type: "track",
      targetTrackId: track.id,
      query: {
        artist: artistName,
        trackArtist: track.artist_name || artistName,
        title: track.title,
        album: track.album_title || "Unknown",
        duration: track.duration ?? undefined,
        isrc: track.isrc ?? undefined,
        trackNumber: track.track_number ?? undefined,
        discNumber: parseDiscNumber(track.disc_number),
        year: track.album_year ?? undefined,
      },
    },
    db,
  );

  return {
    statusCode: 201,
    body: { job, status: "queued" },
  };
}
