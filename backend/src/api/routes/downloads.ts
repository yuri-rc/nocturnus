import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import {
  cancelJob,
  enqueueJob,
  getWorkerStatus,
  retryJob,
} from "../../core/services/jobQueueService.js";
import {
  searchAlbum,
  getExternalAlbumCatalog,
} from "../../infrastructure/providers/index.js";
import {
  materializeAlbumForDownload,
  materializeSingleTrackForDownload,
} from "../../core/services/albumMaterializationService.js";

function findActiveTrackJob(
  db: any,
  userId: string,
  query: any,
  targetTrackId?: string,
): any {
  const cleanTargetId = targetTrackId ? String(targetTrackId).trim() : "";
  if (cleanTargetId) {
    const byTarget = db
      .prepare(
        "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND json_extract(payload,'$.targetTrackId') = ?",
      )
      .get(userId, cleanTargetId);
    if (byTarget) return byTarget;
  }
  const isrc = query?.isrc ? String(query.isrc).trim() : "";
  if (isrc) {
    const byIsrc = db
      .prepare(
        "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND json_extract(payload,'$.query.isrc') = ?",
      )
      .get(userId, isrc);
    if (byIsrc) return byIsrc;
  }
  const artist = String(query?.artist || "")
    .toLowerCase()
    .trim();
  const title = String(query?.title || "")
    .toLowerCase()
    .trim();
  if (!artist || !title) return undefined;
  return db
    .prepare(
      "SELECT * FROM jobs WHERE user_id = ? AND type = 'download' AND status IN ('pending','running','failed') AND json_extract(payload,'$.type') = 'track' AND lower(json_extract(payload,'$.query.artist')) = ? AND lower(json_extract(payload,'$.query.title')) = ?",
    )
    .get(userId, artist, title);
}

export function upsertTrackJob(
  userId: string,
  query: any,
  extra: {
    sourceUrl?: string;
    releaseId?: string;
    targetTrackId?: string;
    targetAlbumId?: string;
  } = {},
): any {
  const db = getDb();
  const existing = findActiveTrackJob(db, userId, query, extra.targetTrackId);
  const payload: any = { type: "track", query };
  if (extra.sourceUrl) payload.sourceUrl = extra.sourceUrl;
  if (extra.releaseId) payload.releaseId = extra.releaseId;
  if (extra.targetTrackId) payload.targetTrackId = extra.targetTrackId;
  if (extra.targetAlbumId) payload.targetAlbumId = extra.targetAlbumId;
  if (existing) {
    if (existing.status === "failed") {
      const merged = { ...JSON.parse(existing.payload), ...payload };
      db.prepare(
        "UPDATE jobs SET payload = ?, status = 'pending', retry_count = retry_count + 1, error_message = NULL, completed_at = NULL, started_at = NULL WHERE id = ?",
      ).run(JSON.stringify(merged), existing.id);
      return db.prepare("SELECT * FROM jobs WHERE id = ?").get(existing.id);
    }
    return existing;
  }
  return enqueueJob(userId, "download", payload);
}

export async function downloadRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId;

  app.post("/", async (req, rep) => {
    const b = req.body as any;
    if (!b?.type || !b?.query) {
      return rep.code(400).send({ error: "type and query are required" });
    }
    if (b.type === "track") {
      const db = getDb();
      const materialized = await materializeSingleTrackForDownload(db, {
        artist: String(b.query.artist || ""),
        trackArtist: b.query.trackArtist,
        title: String(b.query.title || ""),
        album: b.query.album,
        isrc: b.query.isrc,
        duration: b.query.duration,
        externalId: b.query.externalId,
        externalAlbumId: b.query.externalAlbumId,
        artistExternalId: b.query.artistExternalId,
        artistImageUrl: b.query.artistImageUrl,
        albumCoverUrl: b.query.albumCoverUrl,
        trackNumber: b.query.trackNumber,
        discNumber: b.query.discNumber,
        year: b.query.year,
      });
      const job = upsertTrackJob(uid(req), b.query, {
        targetTrackId: materialized.localTrackId,
        targetAlbumId: materialized.albumId,
      });
      return rep.code(201).send({
        ...job,
        localAlbumId: materialized.albumId,
        localTrackId: materialized.localTrackId,
      });
    }
    const job = upsertTrackJob(uid(req), b.query);
    return rep.code(201).send(job);
  });

  app.post("/album", async (req, rep) => {
    const b = req.body as any;
    const db = getDb();
    const rawExternalId =
      typeof b?.externalId === "string" ? b.externalId.trim() : "";
    const queryAlbum =
      typeof b?.query === "string"
        ? b.query.trim()
        : typeof b?.query?.album === "string"
          ? b.query.album.trim()
          : "";
    const queryArtist =
      typeof b?.query === "object" && typeof b?.query?.artist === "string"
        ? b.query.artist.trim()
        : undefined;

    if (!rawExternalId && !queryAlbum) {
      return rep
        .code(400)
        .send({ error: "externalId or query is required" });
    }

    let albumTitle: string;
    let artistName: string;
    let tracks: Array<{
      title: string;
      artist: string;
      duration?: number;
      isrc?: string;
      externalId?: string;
      trackNumber?: number;
      discNumber?: number;
    }>;
    let resolvedExternalAlbumId: string | undefined = rawExternalId || undefined;
    let year: number | undefined;
    let artistImageUrl: string | undefined;
    let albumCoverUrl: string | undefined;

    let artistExternalId: string | undefined;
    try {
      if (rawExternalId) {
        const cat = await getExternalAlbumCatalog(rawExternalId);
        albumTitle = cat.album.title;
        artistName = cat.album.artist || queryArtist || "";
        artistExternalId = cat.album.artistExternalId;
        resolvedExternalAlbumId = cat.album.externalId || resolvedExternalAlbumId;
        year = cat.album.year;
        artistImageUrl = cat.album.artistImage;
        albumCoverUrl = cat.album.image;
        tracks = cat.tracks.map((t) => ({
          title: t.title,
          artist: t.artist || artistName,
          duration: t.duration,
          isrc: t.isrc,
          externalId: t.externalId,
          trackNumber: t.trackNumber,
          discNumber: t.discNumber,
        }));
      } else {
        const found = await searchAlbum(queryAlbum, queryArtist);
        const best = found.find((a) => a.externalId) || found[0];
        if (!best?.externalId) {
          return rep.code(404).send({ error: "Album not found in catalog" });
        }
        const cat = await getExternalAlbumCatalog(best.externalId);
        albumTitle = cat.album.title || best.title;
        artistName = cat.album.artist || best.artist;
        artistExternalId = cat.album.artistExternalId;
        resolvedExternalAlbumId = cat.album.externalId || best.externalId;
        year = cat.album.year ?? best.year;
        artistImageUrl = cat.album.artistImage;
        albumCoverUrl = cat.album.image || best.image;
        tracks = cat.tracks.map((t) => ({
          title: t.title,
          artist: t.artist || artistName,
          duration: t.duration,
          isrc: t.isrc,
          externalId: t.externalId,
          trackNumber: t.trackNumber,
          discNumber: t.discNumber,
        }));
      }
    } catch (e: any) {
      return rep.code(502).send({ error: `Catalog query error: ${e.message}` });
    }

    if (!tracks.length) {
      return rep.code(404).send({ error: "Could not fetch album tracks" });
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
        uid(req),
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
        {
          targetTrackId: ref.localTrackId,
          targetAlbumId: materialized.albumId,
        },
      ),
    );

    return rep.code(201).send({
      localAlbumId: materialized.albumId,
      albumId: materialized.albumId,
      album: albumTitle,
      artist: artistName,
      jobsCreated: jobs.length,
      totalTracks: tracks.length,
      skipped,
      jobs,
    });
  });

  app.get("/sessions", async (req, rep) => {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT * FROM jobs WHERE type = 'download' ORDER BY created_at DESC",
      )
      .all() as any[];
    const map = new Map<string, any>();
    for (const j of rows) {
      let p: any;
      try {
        p = JSON.parse(j.payload);
      } catch {
        p = {};
      }
      const q = p.query || {};
      const artist = q.artist || "Desconhecido";
      const album = q.album && q.album !== "Unknown" ? q.album : "";
      const key = `${artist.toLowerCase()}::${album.toLowerCase()}`;
      if (!map.has(key)) {
        let albumId: string | null = null;
        let coverPath: string | null = null;
        const artistRow = db
          .prepare("SELECT id FROM artists WHERE name = ? COLLATE NOCASE")
          .get(artist) as any;
        if (artistRow && album) {
          const albumRow = db
            .prepare(
              "SELECT id, cover_path FROM albums WHERE title = ? AND artist_id = ?",
            )
            .get(album, artistRow.id) as any;
          if (albumRow) {
            albumId = albumRow.id;
            coverPath = albumRow.cover_path || null;
          }
        }
        map.set(key, {
          key,
          title: album || "Músicas avulsas",
          artist,
          albumId,
          coverPath,
          tracks: [],
        });
      }
      const s = map.get(key);
      s.tracks.push({
        jobId: j.id,
        status: j.status,
        error: j.error_message,
        title: q.title || "(sem título)",
        artist: q.trackArtist || q.artist || "",
        album: q.album || "",
        isrc: q.isrc || null,
        duration: q.duration || null,
        sourceUrl: p.sourceUrl || null,
        query: q,
        retryCount: j.retry_count,
      });
    }
    const sessions = [...map.values()];
    for (const s of sessions) {
      s.total = s.tracks.length;
      s.failed = s.tracks.filter((t: any) => t.status === "failed").length;
      s.pending = s.tracks.filter((t: any) => t.status === "pending").length;
      s.running = s.tracks.filter((t: any) => t.status === "running").length;
      s.completed = s.tracks.filter(
        (t: any) => t.status === "completed",
      ).length;
    }
    return { sessions };
  });

  app.get("/worker-status", async (req, rep) => {
    const st = getWorkerStatus() as any;
    if (st.currentJobId) {
      const j = getDb()
        .prepare("SELECT payload FROM jobs WHERE id = ?")
        .get(st.currentJobId) as any;
      if (j) {
        try {
          const p = JSON.parse(j.payload);
          st.currentTitle = `${p.query?.artist ? p.query.artist + " - " : ""}${p.query?.title || ""}`;
        } catch {}
      }
    }
    return st;
  });

  app.get("/", async (req, rep) => {
    const { status, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      lim = Math.min(parseInt(limit) || 20, 100),
      off = parseInt(offset) || 0;
    let sql = "SELECT * FROM jobs WHERE user_id = ?",
      p: any[] = [uid(req)];
    if (status) {
      sql += " AND status = ?";
      p.push(status);
    }
    sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    p.push(lim, off);
    return { jobs: db.prepare(sql).all(...p) };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const j = getDb()
      .prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!j) return rep.code(404).send({ error: "Not Found" });
    return j;
  });

  app.post("/:id/cancel", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const j = db
      .prepare("SELECT * FROM jobs WHERE id = ?")
      .get(id);
    if (!j) return rep.code(404).send({ error: "Not Found" });
    const ok = cancelJob(id);
    if (!ok) return rep.code(500).send({ error: "Failed to cancel" });
    return rep.code(200).send({ success: true });
  });

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const j = db
      .prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?")
      .get(id, uid(req));
    if (!j) return rep.code(404).send({ error: "Not Found" });
    const ok = cancelJob(id);
    if (!ok) return rep.code(500).send({ error: "Failed to cancel" });
    return rep.code(204).send();
  });

  app.post("/:id/retry", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const j = db
      .prepare("SELECT * FROM jobs WHERE id = ?")
      .get(id) as any;
    if (!j) return rep.code(404).send({ error: "Not Found" });
    const job = retryJob(id);
    if (!job) {
      return rep
        .code(400)
        .send({ error: "Can only retry failed or completed jobs" });
    }
    return job;
  });

  app.post("/retry-with-link", async (req, rep) => {
    const b = req.body as any;
    const items = Array.isArray(b?.items) ? b.items : [];
    if (!items.length) {
      return rep.code(400).send({ error: "items is required" });
    }
    const db = getDb();
    const userId = uid(req);
    const created: any[] = [];
    const urlRe = /^https?:\/\/.+/i;
    for (const it of items) {
      const sourceUrl = String(it?.sourceUrl || "").trim();
      if (!sourceUrl || !urlRe.test(sourceUrl)) continue;
      if (!it?.query) continue;
      if (it.jobId) {
        const j = db
          .prepare("SELECT * FROM jobs WHERE id = ?")
          .get(it.jobId) as any;
        if (!j) continue;
        const merged = {
          ...JSON.parse(j.payload),
          query: it.query,
          sourceUrl,
        };
        db.prepare(
          "UPDATE jobs SET payload = ?, status = 'pending', retry_count = retry_count + 1, error_message = NULL, completed_at = NULL, started_at = NULL WHERE id = ?",
        ).run(JSON.stringify(merged), j.id);
        created.push(db.prepare("SELECT * FROM jobs WHERE id = ?").get(j.id));
      } else {
        created.push(upsertTrackJob(userId, it.query, { sourceUrl }));
      }
    }
    return rep.code(201).send({ jobs: created });
  });
}
