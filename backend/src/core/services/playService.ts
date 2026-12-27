import type Database from "better-sqlite3";
import {
  generateId,
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { scrobbleTrack } from "../../infrastructure/providers/scrobble.js";
import {
  findLatestPlayForTrack,
  findPlayIdByClientEventId,
  findPlayIdByPlayInstanceId,
  findTrackMetadataForPlay,
  getUserPlayStats as queryUserPlayStats,
  insertPlayAndIncrementTrack,
  listUserPlays as queryUserPlays,
  mergePlayRecord,
} from "../../infrastructure/repositories/playRepository.js";
import { NotFoundError, ValidationError } from "../errors/domainErrors.js";

export interface PlayServiceDeps {
  db?: Database.Database;
  scrobble?: typeof scrobbleTrack;
  now?: () => number;
}

interface ScrobblePayload {
  artistName: string;
  trackTitle: string;
  albumTitle: string;
  endedAt: number;
}

interface SinglePlayResult {
  status: "recorded" | "merged" | "skipped" | "not_found";
  id?: string;
  trackId?: string;
  playedAt?: number;
  listenedSeconds?: number;
  reason?: string;
  scrobble?: ScrobblePayload;
}

function resolvePlayedAt(raw: unknown, now: number): number {
  if (
    typeof raw === "number" &&
    Number.isFinite(raw) &&
    raw > 0 &&
    raw <= now + 300
  ) {
    return Math.round(raw);
  }
  return now;
}

function recordSinglePlay(
  db: Database.Database,
  userId: string,
  b: any,
  now: number,
): SinglePlayResult {
  if (!b?.trackId || typeof b.trackId !== "string") {
    return { status: "skipped", reason: "invalid_track_id" };
  }

  const track = findTrackMetadataForPlay(b.trackId, db);
  if (!track) {
    return { status: "not_found" };
  }

  const trackDuration = Math.max(0, Math.round(track.duration || 0));
  const minThreshold =
    trackDuration > 0 ? Math.min(30, Math.floor(trackDuration * 0.5)) : 30;
  const listened = Math.max(0, Math.round(Number(b.listenedSeconds) || 0));
  if (listened < minThreshold) {
    return { status: "skipped", reason: "below_threshold" };
  }

  const cappedListened =
    trackDuration > 0
      ? Math.min(listened, Math.max(trackDuration * 2, 60))
      : Math.min(listened, 7200);
  const completedFlag =
    b.completed === true ||
    (trackDuration > 0 && cappedListened >= trackDuration * 0.85)
      ? 1
      : 0;

  const endedAt = resolvePlayedAt(b.playedAt, now);
  const startedAt = Math.max(0, endedAt - cappedListened);
  const clientEventId =
    typeof b.clientEventId === "string" && b.clientEventId.trim()
      ? b.clientEventId.trim()
      : null;
  const playInstanceId =
    typeof b.playInstanceId === "string" && b.playInstanceId.trim()
      ? b.playInstanceId.trim()
      : null;

  const mergeExisting = (existingId: string): SinglePlayResult => {
    mergePlayRecord(
      {
        id: existingId,
        listenedSeconds: cappedListened,
        completed: completedFlag,
        playedAt: endedAt,
        startedAt,
      },
      db,
    );
    return { status: "merged", id: existingId };
  };

  if (clientEventId) {
    const existingByClient = findPlayIdByClientEventId(
      userId,
      clientEventId,
      db,
    );
    if (existingByClient) return mergeExisting(existingByClient);
  }

  if (playInstanceId) {
    const existingByInstance = findPlayIdByPlayInstanceId(
      userId,
      playInstanceId,
      db,
    );
    if (existingByInstance) return mergeExisting(existingByInstance);
  }

  const lastPlay = findLatestPlayForTrack(userId, b.trackId, db);
  if (lastPlay) {
    const overlap =
      Math.min(lastPlay.played_at, endedAt) -
      Math.max(lastPlay.started_at, startedAt);
    const nearWindow =
      Math.abs(lastPlay.played_at - endedAt) <= 10 &&
      Math.abs(lastPlay.started_at - startedAt) <= 10;
    if (overlap > 10 || nearWindow) {
      return mergeExisting(lastPlay.id);
    }
  }

  const id = generateId();
  const trackTitle = track.title || "";
  const artistName = track.artist_name || "";
  const albumTitle = track.album_title || "";
  const sourceType =
    typeof b.sourceType === "string" && b.sourceType.trim()
      ? b.sourceType.trim()
      : null;

  insertPlayAndIncrementTrack(
    {
      id,
      userId,
      trackId: b.trackId,
      deviceId: b.deviceId || null,
      startedAt,
      playedAt: endedAt,
      duration: trackDuration,
      listenedSeconds: cappedListened,
      completed: completedFlag,
      sourceType,
      playInstanceId,
      clientEventId,
      trackTitle,
      artistName,
      albumTitle,
      albumYear: track.album_year ?? null,
      albumId: track.album_id ?? null,
      artistId: track.artist_id ?? null,
    },
    db,
  );

  return {
    status: "recorded",
    id,
    trackId: b.trackId,
    playedAt: endedAt,
    listenedSeconds: cappedListened,
    scrobble:
      artistName || albumTitle
        ? { artistName, trackTitle, albumTitle, endedAt }
        : undefined,
  };
}

export function listUserPlays(
  userId: string,
  query: { limit?: string | number; offset?: string | number },
  db: Database.Database = getDb(),
) {
  const limit = Math.min(parseInt(String(query.limit ?? "20"), 10) || 20, 100);
  const offset = parseInt(String(query.offset ?? "0"), 10) || 0;
  const { plays, total } = queryUserPlays(userId, limit, offset, db);
  return { plays, total, limit, offset };
}

export function recordPlay(
  userId: string,
  body: any,
  deps: PlayServiceDeps = {},
) {
  if (!body?.trackId) {
    throw new ValidationError("trackId is required");
  }
  const db = deps.db ?? getDb();
  const scrobble = deps.scrobble ?? scrobbleTrack;
  const now = deps.now ? deps.now() : nowSeconds();

  const res = recordSinglePlay(db, userId, body, now);
  if (res.status === "not_found") {
    throw new NotFoundError("Track not found");
  }
  if (res.status === "skipped") {
    return {
      statusCode: 200,
      body: { recorded: false, reason: res.reason || "below_threshold" },
    };
  }
  if (res.status === "merged") {
    return {
      statusCode: 200,
      body: { recorded: true, merged: true, id: res.id },
    };
  }

  if (res.scrobble) {
    const s = res.scrobble;
    Promise.resolve(
      scrobble(s.artistName, s.trackTitle, s.albumTitle, s.endedAt),
    ).catch(() => {});
  }

  return {
    statusCode: 201,
    body: {
      recorded: true,
      merged: false,
      id: res.id,
      trackId: res.trackId,
      playedAt: res.playedAt,
      listenedSeconds: res.listenedSeconds,
    },
  };
}

export function recordPlaysBatch(
  userId: string,
  body: any,
  deps: PlayServiceDeps = {},
) {
  if (!body || !Array.isArray(body.plays)) {
    throw new ValidationError("plays array is required");
  }
  if (body.plays.length > 200) {
    throw new ValidationError("Maximum 200 plays allowed per batch");
  }

  const db = deps.db ?? getDb();
  const scrobble = deps.scrobble ?? scrobbleTrack;
  const now = deps.now ? deps.now() : nowSeconds();
  const scrobbles: ScrobblePayload[] = [];
  let recorded = 0;
  let merged = 0;
  let skipped = 0;
  const results: Array<{
    clientEventId?: string | null;
    status: "recorded" | "merged" | "skipped" | "not_found";
  }> = [];

  const runBatch = db.transaction((items: any[]) => {
    for (const item of items) {
      const clientEventId =
        typeof item?.clientEventId === "string" && item.clientEventId.trim()
          ? item.clientEventId.trim()
          : null;
      const res = recordSinglePlay(db, userId, item, now);
      results.push({ clientEventId, status: res.status });
      if (res.status === "recorded") {
        recorded++;
        if (res.scrobble) scrobbles.push(res.scrobble);
      } else if (res.status === "merged") {
        merged++;
      } else {
        skipped++;
      }
    }
  });

  runBatch(body.plays);

  for (const s of scrobbles) {
    Promise.resolve(
      scrobble(s.artistName, s.trackTitle, s.albumTitle, s.endedAt),
    ).catch(() => {});
  }

  return {
    processed: body.plays.length,
    recorded,
    merged,
    skipped,
    results,
  };
}

export function getUserPlayStats(
  userId: string,
  db: Database.Database = getDb(),
) {
  return queryUserPlayStats(userId, db);
}
