import { FastifyInstance } from "fastify";
import { config } from "../../config/index.js";
import {
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  isArtistReleaseSyncRunning,
  isoDateDaysAgo,
  isReleaseSyncRunning,
  syncReleases,
  syncSingleArtistReleases,
} from "../../core/services/releaseSyncService.js";
import { TidalRateLimitError } from "../../infrastructure/providers/tidal.js";
import { upsertTrackJob } from "./downloads.js";

type TrackJobStatus = "idle" | "pending" | "running" | "completed" | "failed";

function formatReleaseDto(row: any) {
  const year = parseInt(String(row.release_date || "").slice(0, 4), 10) || 0;
  return {
    id: row.id,
    artistId: row.artist_id,
    artistName: row.artist_name || "Desconhecido",
    artistCover: row.artist_cover || null,
    title: row.title,
    releaseType: row.release_type || "album",
    releaseDate: row.release_date,
    year,
    coverUrl: row.cover_url || null,
    trackCount: row.track_count || 0,
    status: row.status || "new",
    downloadedAlbumId: row.downloaded_album_id || null,
    isRelease: true as const,
    isSeen: Boolean(row.seen_at),
    isDismissed: Boolean(row.dismissed_at),
    detectedAt: row.detected_at,
  };
}

function buildTrackDownloadStatusMap(
  db: any,
  releaseId: string,
  artistName: string,
  albumTitle: string,
): Map<string, TrackJobStatus> {
  const map = new Map<string, TrackJobStatus>();

  const existingAlbum = db
    .prepare(
      `SELECT al.id
       FROM albums al
       JOIN artists ar ON ar.id = al.artist_id
       WHERE LOWER(ar.name) = LOWER(?) AND LOWER(al.title) = LOWER(?)`,
    )
    .get(artistName, albumTitle) as { id: string } | undefined;

  if (existingAlbum) {
    const ownedTracks = db
      .prepare(
        `SELECT title, isrc FROM tracks WHERE album_id = ? AND file_path IS NOT NULL`,
      )
      .all(existingAlbum.id) as Array<{ title: string; isrc?: string | null }>;
    for (const t of ownedTracks) {
      if (t.isrc) map.set(`isrc:${t.isrc}`, "completed");
      map.set(`title:${String(t.title || "").toLowerCase().trim()}`, "completed");
    }
  }

  const jobs = db
    .prepare(
      `SELECT status, payload
       FROM jobs
       WHERE type = 'download'
         AND json_extract(payload, '$.releaseId') = ?
       ORDER BY created_at DESC`,
    )
    .all(releaseId) as Array<{ status: string; payload: string }>;

  for (const j of jobs) {
    let p: any;
    try {
      p = JSON.parse(j.payload);
    } catch {
      continue;
    }
    const q = p?.query || {};
    const status = (
      j.status === "pending" ||
      j.status === "running" ||
      j.status === "completed" ||
      j.status === "failed"
        ? j.status
        : "idle"
    ) as TrackJobStatus;

    const isrcKey = q.isrc ? `isrc:${q.isrc}` : null;
    const titleKey = q.title
      ? `title:${String(q.title).toLowerCase().trim()}`
      : null;

    if (isrcKey && !map.has(isrcKey)) map.set(isrcKey, status);
    if (titleKey && !map.has(titleKey)) map.set(titleKey, status);
  }

  return map;
}

export async function releaseRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req) => {
    const {
      scope = "home",
      artistId,
      includeSeen,
      includeDismissed,
    } = req.query as any;

    const db = getDb();
    const userId = uid(req);
    const windowCutoff = isoDateDaysAgo(config.releasesWindowDays);

    const conditions: string[] = [
      "r.release_date >= ?",
      "r.status != 'downloaded'",
    ];
    const followJoin = artistId
      ? ""
      : "JOIN user_saved_artists usa ON usa.artist_id = r.artist_id AND usa.user_id = ?";
    const params: any[] = artistId
      ? [userId, windowCutoff]
      : [userId, userId, windowCutoff];

    const showDismissed = String(includeDismissed) === "true";
    if (!showDismissed) {
      conditions.push("urs.dismissed_at IS NULL");
    }

    if (artistId) {
      conditions.push("r.artist_id = ?");
      params.push(String(artistId));
      if (String(includeSeen) === "false") {
        conditions.push("urs.seen_at IS NULL");
      }
    } else if (scope === "home" && String(includeSeen) !== "true") {
      conditions.push("urs.seen_at IS NULL");
    }

    const sql = `
      SELECT r.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
             urs.seen_at, urs.dismissed_at
      FROM releases r
      JOIN artists ar ON ar.id = r.artist_id
      ${followJoin}
      LEFT JOIN user_release_states urs
        ON urs.release_id = r.id AND urs.user_id = ?
      WHERE ${conditions.join(" AND ")}
      ORDER BY r.release_date DESC, r.detected_at DESC
    `;

    const rows = db.prepare(sql).all(...params) as any[];
    const unseenRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM releases r
         JOIN user_saved_artists usa
           ON usa.artist_id = r.artist_id AND usa.user_id = ?
         LEFT JOIN user_release_states urs
           ON urs.release_id = r.id AND urs.user_id = ?
         WHERE r.release_date >= ?
           AND r.status != 'downloaded'
           AND urs.seen_at IS NULL
           AND urs.dismissed_at IS NULL`,
      )
      .get(userId, userId, windowCutoff) as { cnt: number };

    return {
      releases: rows.map(formatReleaseDto),
      unseenCount: unseenRow?.cnt || 0,
    };
  });

  app.post("/seen-all", async (req) => {
    const db = getDb();
    const userId = uid(req);
    const now = nowSeconds();
    const windowCutoff = isoDateDaysAgo(config.releasesWindowDays);

    const activeIds = db
      .prepare(
        `SELECT r.id
         FROM releases r
         JOIN user_saved_artists usa
           ON usa.artist_id = r.artist_id AND usa.user_id = ?
         LEFT JOIN user_release_states urs
           ON urs.release_id = r.id AND urs.user_id = ?
         WHERE r.release_date >= ?
           AND r.status != 'downloaded'
           AND urs.seen_at IS NULL
           AND urs.dismissed_at IS NULL`,
      )
      .all(userId, userId, windowCutoff) as Array<{ id: string }>;

    const upsertStmt = db.prepare(
      `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(user_id, release_id) DO UPDATE SET
         seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
    );

    const tx = db.transaction((ids: Array<{ id: string }>) => {
      for (const row of ids) {
        upsertStmt.run(userId, row.id, now);
      }
    });
    tx(activeIds);

    return { success: true, updatedCount: activeIds.length };
  });

  app.post("/sync", async (_req, rep) => {
    if (isReleaseSyncRunning()) {
      return rep
        .code(409)
        .send({ error: "Release sync already in progress" });
    }
    try {
      const summary = await syncReleases(getDb());
      return rep.code(200).send(summary);
    } catch (err: any) {
      if (err?.message === "RELEASE_SYNC_IN_PROGRESS") {
        return rep
          .code(409)
          .send({ error: "Release sync already in progress" });
      }
      return rep.code(500).send({ error: err?.message || "Sync failed" });
    }
  });

  app.post("/sync/:artistId", async (req, rep) => {
    const { artistId } = req.params as { artistId: string };
    const id = String(artistId || "").trim();
    if (!id) {
      return rep.code(400).send({ error: "artistId is required" });
    }
    if (isArtistReleaseSyncRunning(id)) {
      return rep
        .code(409)
        .send({ error: "Artist release sync already in progress" });
    }
    try {
      const result = await syncSingleArtistReleases(getDb(), id);
      return rep.code(200).send(result);
    } catch (err: any) {
      if (err?.message === "ARTIST_NOT_FOUND") {
        return rep.code(404).send({ error: "Artist not found" });
      }
      if (err?.message === "ARTIST_SYNC_IN_PROGRESS") {
        return rep
          .code(409)
          .send({ error: "Artist release sync already in progress" });
      }
      if (err instanceof TidalRateLimitError || String(err?.message).includes("429")) {
        return rep.code(429).send({
          error: "RATE_LIMITED",
          retryAfterSec: err instanceof TidalRateLimitError ? err.retryAfterSec : 60,
        });
      }
      return rep.code(500).send({ error: err?.message || "Artist sync failed" });
    }
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const userId = uid(req);

    const row = db
      .prepare(
        `SELECT r.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
                urs.seen_at, urs.dismissed_at
         FROM releases r
         JOIN artists ar ON ar.id = r.artist_id
         LEFT JOIN user_release_states urs
           ON urs.release_id = r.id AND urs.user_id = ?
         WHERE r.id = ?`,
      )
      .get(userId, id) as any;

    if (!row) {
      return rep.code(404).send({ error: "Release not found" });
    }

    const rawTracks = db
      .prepare(
        `SELECT id, release_id, track_number, title, artist_name, duration, isrc, external_track_id
         FROM release_tracks
         WHERE release_id = ?
         ORDER BY track_number ASC, title ASC`,
      )
      .all(id) as any[];

    const statusMap = buildTrackDownloadStatusMap(
      db,
      id,
      row.artist_name || "",
      row.title || "",
    );

    const tracks = rawTracks.map((t) => {
      const byIsrc = t.isrc ? statusMap.get(`isrc:${t.isrc}`) : undefined;
      const byTitle = statusMap.get(
        `title:${String(t.title || "").toLowerCase().trim()}`,
      );
      return {
        id: t.id,
        releaseId: t.release_id,
        trackNumber: t.track_number,
        title: t.title,
        artistName: t.artist_name || row.artist_name || "Desconhecido",
        duration: t.duration || 0,
        isrc: t.isrc || null,
        downloadStatus: byIsrc || byTitle || "idle",
      };
    });

    return {
      ...formatReleaseDto(row),
      tracks,
    };
  });

  app.post("/:id/seen", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const exists = db.prepare("SELECT id FROM releases WHERE id = ?").get(id);
    if (!exists) return rep.code(404).send({ error: "Release not found" });

    const seenAt = nowSeconds();
    db.prepare(
      `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(user_id, release_id) DO UPDATE SET
         seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
    ).run(uid(req), id, seenAt);

    return { success: true, seenAt };
  });

  app.post("/:id/dismiss", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const exists = db.prepare("SELECT id FROM releases WHERE id = ?").get(id);
    if (!exists) return rep.code(404).send({ error: "Release not found" });

    const now = nowSeconds();
    db.prepare(
      `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, release_id) DO UPDATE SET
         seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at),
         dismissed_at = excluded.dismissed_at`,
    ).run(uid(req), id, now, now);

    return { success: true, dismissedAt: now };
  });

  app.post("/:id/download", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const userId = uid(req);

    const release = db
      .prepare(
        `SELECT r.*, ar.name AS artist_name
         FROM releases r
         JOIN artists ar ON ar.id = r.artist_id
         WHERE r.id = ?`,
      )
      .get(id) as any;

    if (!release) {
      return rep.code(404).send({ error: "Release not found" });
    }

    let tracks = db
      .prepare(
        `SELECT * FROM release_tracks WHERE release_id = ? ORDER BY track_number ASC`,
      )
      .all(id) as any[];

    if (!tracks.length) {
      return rep.code(404).send({ error: "Release has no tracks" });
    }

    const totalTracks = tracks.length;
    let skipped = 0;

    const albumRow = db
      .prepare("SELECT id FROM albums WHERE title = ? AND artist_id = ?")
      .get(release.title, release.artist_id) as any;

    if (albumRow) {
      const existing = db
        .prepare(
          "SELECT title, isrc FROM tracks WHERE album_id = ? AND file_path IS NOT NULL",
        )
        .all(albumRow.id) as Array<{ title: string; isrc?: string | null }>;
      const titles = new Set(
        existing.map((r) => String(r.title || "").toLowerCase().trim()),
      );
      const isrcs = new Set(
        existing.map((r) => (r.isrc ? String(r.isrc) : "")).filter(Boolean),
      );
      const before = tracks.length;
      tracks = tracks.filter((t) => {
        const norm = String(t.title || "").toLowerCase().trim();
        if (titles.has(norm)) return false;
        if (t.isrc && isrcs.has(t.isrc)) return false;
        return true;
      });
      skipped = before - tracks.length;
    }

    const year = parseInt(String(release.release_date || "").slice(0, 4), 10) || undefined;
    const now = nowSeconds();

    const jobs = tracks.map((t) =>
      upsertTrackJob(
        userId,
        {
          artist: release.artist_name,
          trackArtist: t.artist_name || release.artist_name,
          title: t.title,
          album: release.title,
          isrc: t.isrc || undefined,
          duration: t.duration || undefined,
          trackNumber: t.track_number,
          year,
          albumCoverUrl: release.cover_url || undefined,
        },
        { releaseId: release.id },
      ),
    );

    const nextStatus = jobs.length === 0 && albumRow ? "downloaded" : "downloading";
    db.prepare(
      `UPDATE releases
       SET status = ?, downloaded_album_id = COALESCE(?, downloaded_album_id), updated_at = ?
       WHERE id = ?`,
    ).run(
      nextStatus,
      nextStatus === "downloaded" ? albumRow?.id || null : null,
      now,
      release.id,
    );

    db.prepare(
      `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(user_id, release_id) DO UPDATE SET
         seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
    ).run(userId, release.id, now);

    return rep.code(201).send({
      releaseId: release.id,
      status: nextStatus,
      jobsCreated: jobs.length,
      skipped,
      totalTracks,
    });
  });

  app.post("/:id/tracks/:trackId/download", async (req, rep) => {
    const { id, trackId } = req.params as any;
    const db = getDb();
    const userId = uid(req);

    const release = db
      .prepare(
        `SELECT r.*, ar.name AS artist_name
         FROM releases r
         JOIN artists ar ON ar.id = r.artist_id
         WHERE r.id = ?`,
      )
      .get(id) as any;

    if (!release) {
      return rep.code(404).send({ error: "Release not found" });
    }

    const track = db
      .prepare(`SELECT * FROM release_tracks WHERE id = ? AND release_id = ?`)
      .get(trackId, id) as any;

    if (!track) {
      return rep.code(404).send({ error: "Release track not found" });
    }

    const year = parseInt(String(release.release_date || "").slice(0, 4), 10) || undefined;
    const job = upsertTrackJob(
      userId,
      {
        artist: release.artist_name,
        trackArtist: track.artist_name || release.artist_name,
        title: track.title,
        album: release.title,
        isrc: track.isrc || undefined,
        duration: track.duration || undefined,
        trackNumber: track.track_number,
        year,
        albumCoverUrl: release.cover_url || undefined,
      },
      { releaseId: release.id },
    );

    const now = nowSeconds();
    db.prepare(
      `INSERT INTO user_release_states (user_id, release_id, seen_at, dismissed_at)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(user_id, release_id) DO UPDATE SET
         seen_at = COALESCE(user_release_states.seen_at, excluded.seen_at)`,
    ).run(userId, release.id, now);

    return rep.code(201).send({
      releaseId: release.id,
      trackId: track.id,
      jobId: job.id,
      status: job.status,
    });
  });
}
