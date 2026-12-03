import { FastifyInstance } from "fastify";
import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { scrobbleTrack } from "../../infrastructure/providers/scrobble.js";

interface SinglePlayResult {
  status: "recorded" | "merged" | "skipped" | "not_found";
  id?: string;
  trackId?: string;
  playedAt?: number;
  listenedSeconds?: number;
  reason?: string;
  scrobble?: {
    artistName: string;
    trackTitle: string;
    albumTitle: string;
    endedAt: number;
  };
}

function resolvePlayedAt(raw: unknown): number {
  const now = nowSeconds();
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0 && raw <= now + 300) {
    return Math.round(raw);
  }
  return now;
}

function recordSinglePlay(db: any, userId: string, b: any): SinglePlayResult {
  if (!b?.trackId || typeof b.trackId !== "string") {
    return { status: "skipped", reason: "invalid_track_id" };
  }

  const t = db
    .prepare(
      `SELECT t.id, t.duration, t.title, t.album_id,
              al.title as album_title, al.year as album_year, al.artist_id,
              ar.name as artist_name
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE t.id = ?`,
    )
    .get(b.trackId) as any;

  if (!t) {
    return { status: "not_found" };
  }

  const trackDuration = Math.max(0, Math.round(t.duration || 0));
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

  const endedAt = resolvePlayedAt(b.playedAt);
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
    db.prepare(
      `UPDATE plays
       SET listened_seconds = MAX(listened_seconds, ?),
           completed = MAX(completed, ?),
           played_at = MAX(played_at, ?),
           started_at = MIN(started_at, ?)
       WHERE id = ?`,
    ).run(cappedListened, completedFlag, endedAt, startedAt, existingId);
    return { status: "merged", id: existingId };
  };

  if (clientEventId) {
    const existingByClient = db
      .prepare(
        "SELECT id FROM plays WHERE user_id = ? AND client_event_id = ?",
      )
      .get(userId, clientEventId) as any;
    if (existingByClient) {
      return mergeExisting(existingByClient.id);
    }
  }

  if (playInstanceId) {
    const existingByInstance = db
      .prepare(
        "SELECT id FROM plays WHERE user_id = ? AND play_instance_id = ?",
      )
      .get(userId, playInstanceId) as any;
    if (existingByInstance) {
      return mergeExisting(existingByInstance.id);
    }
  }

  const lastPlay = db
    .prepare(
      `SELECT id, started_at, played_at
       FROM plays
       WHERE user_id = ? AND track_id = ?
       ORDER BY played_at DESC
       LIMIT 1`,
    )
    .get(userId, b.trackId) as any;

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
  const trackTitle = t.title || "";
  const artistName = t.artist_name || "";
  const albumTitle = t.album_title || "";
  const sourceType =
    typeof b.sourceType === "string" && b.sourceType.trim()
      ? b.sourceType.trim()
      : null;

  db.prepare(
    `INSERT INTO plays (
      id, user_id, track_id, device_id, started_at, played_at,
      duration, listened_seconds, completed, source_type,
      play_instance_id, client_event_id,
      track_title, artist_name, album_title, album_year, album_id, artist_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    b.trackId,
    b.deviceId || null,
    startedAt,
    endedAt,
    trackDuration,
    cappedListened,
    completedFlag,
    sourceType,
    playInstanceId,
    clientEventId,
    trackTitle,
    artistName,
    albumTitle,
    t.album_year ?? null,
    t.album_id ?? null,
    t.artist_id ?? null,
  );

  db.prepare(
    "UPDATE tracks SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, 0), ?) WHERE id = ?",
  ).run(endedAt, b.trackId);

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

export async function playRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.get("/", async (req, rep) => {
    const { limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    return {
      plays: db
        .prepare(
          `SELECT p.*,
                  COALESCE(t.title, p.track_title) as track_title,
                  COALESCE(t.duration, p.duration) as track_duration
           FROM plays p
           LEFT JOIN tracks t ON t.id = p.track_id
           WHERE p.user_id = ?
           ORDER BY p.played_at DESC
           LIMIT ? OFFSET ?`,
        )
        .all(uid(req), lim, off),
      total: (
        db
          .prepare("SELECT COUNT(*) as total FROM plays WHERE user_id = ?")
          .get(uid(req)) as any
      ).total,
      limit: lim,
      offset: off,
    };
  });

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    if (!b?.trackId) {
      return rep.code(400).send({ error: "trackId is required" });
    }

    const db = getDb();
    const res = recordSinglePlay(db, uid(req), b);

    if (res.status === "not_found") {
      return rep.code(404).send({ error: "Track not found" });
    }
    if (res.status === "skipped") {
      return rep.code(200).send({
        recorded: false,
        reason: res.reason || "below_threshold",
      });
    }
    if (res.status === "merged") {
      return rep.code(200).send({
        recorded: true,
        merged: true,
        id: res.id,
      });
    }

    if (res.scrobble) {
      const s = res.scrobble;
      scrobbleTrack(s.artistName, s.trackTitle, s.albumTitle, s.endedAt).catch(
        () => {},
      );
    }

    return rep.code(201).send({
      recorded: true,
      merged: false,
      id: res.id,
      trackId: res.trackId,
      playedAt: res.playedAt,
      listenedSeconds: res.listenedSeconds,
    });
  });

  app.post("/batch", async (req, rep) => {
    const b = req.body as any;
    if (!b || !Array.isArray(b.plays)) {
      return rep.code(400).send({ error: "plays array is required" });
    }
    if (b.plays.length > 200) {
      return rep
        .code(400)
        .send({ error: "Maximum 200 plays allowed per batch" });
    }

    const db = getDb();
    const userId = uid(req);
    const scrobbles: Array<{
      artistName: string;
      trackTitle: string;
      albumTitle: string;
      endedAt: number;
    }> = [];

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
        const res = recordSinglePlay(db, userId, item);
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

    runBatch(b.plays);

    for (const s of scrobbles) {
      scrobbleTrack(s.artistName, s.trackTitle, s.albumTitle, s.endedAt).catch(
        () => {},
      );
    }

    return rep.code(200).send({
      processed: b.plays.length,
      recorded,
      merged,
      skipped,
      results,
    });
  });

  app.get("/stats", async (req, rep) => {
    const db = getDb(),
      u = uid(req);
    return {
      totalPlays: (
        db
          .prepare("SELECT COUNT(*) as count FROM plays WHERE user_id = ?")
          .get(u) as any
      ).count,
      totalTimeSeconds:
        (
          db
            .prepare(
              "SELECT SUM(listened_seconds) as total FROM plays WHERE user_id = ?",
            )
            .get(u) as any
        ).total ?? 0,
      topTracks: db
        .prepare(
          `SELECT COALESCE(t.id, p.track_id) as id,
                  COALESCE(t.title, p.track_title) as title,
                  COUNT(p.id) as play_count,
                  SUM(p.listened_seconds) as total_time
           FROM plays p
           LEFT JOIN tracks t ON t.id = p.track_id
           WHERE p.user_id = ?
           GROUP BY COALESCE(p.track_id, p.track_title || '::' || p.artist_name)
           ORDER BY play_count DESC
           LIMIT 10`,
        )
        .all(u),
    };
  });
}
