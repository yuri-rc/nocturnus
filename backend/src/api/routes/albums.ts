import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { deleteAlbum } from "../../core/services/libraryService.js";
import { parseDiscNumber } from "../../core/services/discNumber.js";
import {
  getAlbumSavedStatus,
  saveAlbumForUser,
  unsaveAlbumForUser,
} from "../../core/services/personalLibraryService.js";
import {
  computeAlbumAvailability,
  mergeAlbumTracklist,
  resolveAlbumRef,
} from "../../core/services/catalogIdentityService.js";
import { getPersistentAlbumCatalog } from "../../core/services/persistentCatalogService.js";
import { materializeAlbumForDownload } from "../../core/services/albumMaterializationService.js";
import { upsertTrackJob } from "./downloads.js";

function getAlbumJobStatusMaps(db: ReturnType<typeof getDb>) {
  const jobs = db
    .prepare(
      "SELECT status, payload FROM jobs WHERE type = 'download' AND status IN ('pending', 'running', 'failed') ORDER BY created_at DESC",
    )
    .all() as Array<{ status: string; payload: string }>;

  const jobStatusByTrackId = new Map<string, "queued" | "downloading" | "failed">();
  const jobStatusByKey = new Map<string, "queued" | "downloading" | "failed">();

  for (const j of jobs) {
    let payload: any;
    try {
      payload = JSON.parse(j.payload);
    } catch {
      continue;
    }
    const mappedStatus: "queued" | "downloading" | "failed" =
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

export async function albumRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req, rep) => {
    const { search, artistId, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      userId = uid(req),
      lim = Math.min(parseInt(limit) || 20, 1000),
      off = parseInt(offset) || 0;
    let sql = `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
       COALESCE(al.cover_path, ca.cover_url) AS cover_path, ca.cover_url AS image,
       1 AS is_saved, usa.created_at AS saved_at,
       (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
       (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
       MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
       FROM albums al
       JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?
       LEFT JOIN artists ar ON ar.id = al.artist_id
       LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id`;
    let cs = `SELECT COUNT(*) as total
       FROM albums al
       JOIN user_saved_albums usa ON usa.album_id = al.id AND usa.user_id = ?`;
    const c: string[] = [],
      p: any[] = [userId];
    if (search) {
      c.push("al.title LIKE ?");
      p.push(`%${search}%`);
    }
    if (artistId) {
      c.push("al.artist_id = ?");
      p.push(artistId);
    }
    if (c.length) {
      const w = " WHERE " + c.join(" AND ");
      sql += w;
      cs += w;
    }
    sql += " ORDER BY al.year DESC, al.title LIMIT ? OFFSET ?";
    const cp = [...p];
    p.push(lim, off);
    const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
      ...row,
      is_saved: true,
    }));
    return {
      albums: rows,
      total: (db.prepare(cs).get(...cp) as any).total,
      limit: lim,
      offset: off,
    };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const forceRefresh =
      String((req.query as any)?.refresh || "").toLowerCase() === "true";
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);

    if (!resolved.localAlbumId && !resolved.externalId) {
      return rep.code(404).send({ error: "Not Found" });
    }

    let localStats: {
      total_tracks: number;
      downloaded_tracks: number;
      unplayable_tracks: number;
      disc_count: number;
    } = {
      total_tracks: 0,
      downloaded_tracks: 0,
      unplayable_tracks: 0,
      disc_count: 1,
    };

    if (resolved.localAlbumId) {
      const stats = db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                  (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                  (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NULL) AS unplayable_tracks,
                  MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
           FROM albums al
           WHERE al.id = ?`,
        )
        .get(resolved.localAlbumId) as any;
      if (stats) {
        localStats = {
          total_tracks: Number(stats.total_tracks || 0),
          downloaded_tracks: Number(stats.downloaded_tracks || 0),
          unplayable_tracks: Number(stats.unplayable_tracks || 0),
          disc_count: Number(stats.disc_count || 1),
        };
      }
    }

    let catalog: Awaited<ReturnType<typeof getPersistentAlbumCatalog>> | null =
      null;
    if (resolved.externalId) {
      try {
        catalog = await getPersistentAlbumCatalog(db, resolved.externalId, {
          forceRefresh,
        });
      } catch (err) {
        if (!resolved.albumRow) {
          return rep.code(502).send({ error: "Failed to load external album" });
        }
      }
    }

    const expectedTracks = Math.max(
      catalog?.tracks.length || 0,
      catalog?.album.totalTracks || 0,
      localStats.total_tracks,
    );
    const availability = computeAlbumAvailability({
      downloadedTracks: localStats.downloaded_tracks,
      unplayableTracks: localStats.unplayable_tracks,
      expectedTracks,
    });
    const missingTracksCount = Math.max(
      0,
      expectedTracks - localStats.downloaded_tracks,
    );
    const maxDiscFromCatalog = catalog?.tracks.reduce(
      (max, t) => Math.max(max, parseDiscNumber(t.discNumber)),
      1,
    );

    const saved = resolved.localAlbumId
      ? getAlbumSavedStatus(uid(req), resolved.localAlbumId, db)
      : { isSaved: false, savedAt: null };

    return {
      ...(resolved.albumRow || {}),
      id: resolved.localAlbumId || resolved.externalId,
      local_album_id: resolved.localAlbumId,
      external_id: resolved.externalId || resolved.albumRow?.external_id || null,
      artist_id:
        resolved.albumRow?.artist_id ||
        catalog?.album.artistExternalId ||
        null,
      artist_external_id: catalog?.album.artistExternalId || null,
      artist_name:
        resolved.albumRow?.artist_name || catalog?.album.artist || "",
      artist_cover: resolved.albumRow?.artist_cover || null,
      artist_image: catalog?.album.artistImage || null,
      title: resolved.albumRow?.title || catalog?.album.title || "",
      year: resolved.albumRow?.year ?? catalog?.album.year ?? null,
      release_date: catalog?.album.releaseDate || null,
      album_type: catalog?.album.albumType || "album",
      cover_path: resolved.albumRow?.cover_path || null,
      image: catalog?.album.image || null,
      total_tracks: expectedTracks,
      downloaded_tracks: localStats.downloaded_tracks,
      disc_count: Math.max(localStats.disc_count, maxDiscFromCatalog || 1),
      availability,
      missing_tracks_count: missingTracksCount,
      is_saved: saved.isSaved,
      saved_at: saved.savedAt,
    };
  });

  app.post("/:id/save", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);
    const targetId = resolved.localAlbumId || id;
    const result = saveAlbumForUser(uid(req), targetId, db);
    if (!result) return rep.code(404).send({ error: "Album not found" });
    return rep.code(200).send(result);
  });

  app.delete("/:id/save", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);
    const targetId = resolved.localAlbumId || id;
    unsaveAlbumForUser(uid(req), targetId, db);
    return rep.code(204).send();
  });

  app.get("/:id/tracks", async (req, rep) => {
    const { id } = req.params as any;
    const forceRefresh =
      String((req.query as any)?.refresh || "").toLowerCase() === "true";
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);

    if (!resolved.localAlbumId && !resolved.externalId) {
      return rep.code(404).send({ error: "Not Found" });
    }

    const localRows = resolved.localAlbumId
      ? (db
          .prepare(
            `SELECT t.*, al.title AS album_title, al.cover_path AS album_cover, al.artist_id AS artist_id,
                    COALESCE(t.artist_name, ar.name) AS artist_name, ar.cover_path AS artist_cover
             FROM tracks t
             JOIN albums al ON al.id = t.album_id
             LEFT JOIN artists ar ON ar.id = al.artist_id
             WHERE t.album_id = ?
             ORDER BY COALESCE(t.disc_number, 1) ASC, COALESCE(t.track_number, 9999) ASC, t.title ASC`,
          )
          .all(resolved.localAlbumId) as any[])
      : [];

    let catalog: Awaited<ReturnType<typeof getPersistentAlbumCatalog>> | null =
      null;
    if (resolved.externalId) {
      try {
        catalog = await getPersistentAlbumCatalog(db, resolved.externalId, {
          forceRefresh,
        });
      } catch (err) {
        if (!resolved.localAlbumId) {
          return rep
            .code(502)
            .send({ error: "Failed to load external album tracks" });
        }
      }
    }

    const { jobStatusByTrackId, jobStatusByKey } = getAlbumJobStatusMaps(db);
    const tracks = mergeAlbumTracklist({
      albumRef: resolved.localAlbumId || resolved.externalId || id,
      albumTitle: resolved.albumRow?.title || catalog?.album.title || "",
      artistId:
        resolved.albumRow?.artist_id ||
        catalog?.album.artistExternalId ||
        null,
      artistName:
        resolved.albumRow?.artist_name || catalog?.album.artist || "",
      localTracks: localRows,
      catalogTracks: catalog?.tracks || [],
      jobStatusByTrackId,
      jobStatusByKey,
    });

    return { tracks };
  });

  app.post("/:id/download-missing", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);

    if (!resolved.localAlbumId && !resolved.externalId) {
      return rep.code(404).send({ error: "Album not found" });
    }

    const localRows = resolved.localAlbumId
      ? (db
          .prepare(
            `SELECT t.*, al.title AS album_title, al.cover_path AS album_cover, al.artist_id AS artist_id,
                    COALESCE(t.artist_name, ar.name) AS artist_name, ar.cover_path AS artist_cover
             FROM tracks t
             JOIN albums al ON al.id = t.album_id
             LEFT JOIN artists ar ON ar.id = al.artist_id
             WHERE t.album_id = ?`,
          )
          .all(resolved.localAlbumId) as any[])
      : [];

    let catalog: Awaited<ReturnType<typeof getPersistentAlbumCatalog>> | null =
      null;
    if (resolved.externalId) {
      try {
        catalog = await getPersistentAlbumCatalog(db, resolved.externalId);
      } catch (err) {
        if (!resolved.localAlbumId) {
          return rep
            .code(502)
            .send({ error: "Failed to load external album tracks" });
        }
      }
    }

    const albumTitle = resolved.albumRow?.title || catalog?.album.title || "";
    const artistName =
      resolved.albumRow?.artist_name || catalog?.album.artist || "";
    const { jobStatusByTrackId, jobStatusByKey } = getAlbumJobStatusMaps(db);

    const unifiedTracks = mergeAlbumTracklist({
      albumRef: resolved.localAlbumId || resolved.externalId || id,
      albumTitle,
      artistId:
        resolved.albumRow?.artist_id ||
        catalog?.album.artistExternalId ||
        null,
      artistName,
      localTracks: localRows,
      catalogTracks: catalog?.tracks || [],
      jobStatusByTrackId,
      jobStatusByKey,
    });

    const materialized = materializeAlbumForDownload(db, {
      externalAlbumId: resolved.externalId || undefined,
      localAlbumId: resolved.localAlbumId || undefined,
      artistName,
      artistExternalId: catalog?.album.artistExternalId || undefined,
      artistImageUrl: catalog?.album.artistImage || undefined,
      albumTitle,
      year: resolved.albumRow?.year ?? catalog?.album.year ?? undefined,
      albumCoverUrl: catalog?.album.image || undefined,
      tracks: unifiedTracks.map((t) => ({
        title: t.title,
        artist: t.artist_name || artistName,
        duration: t.duration || undefined,
        isrc: t.isrc || undefined,
        externalId: t.external_track_id || undefined,
        trackNumber: t.track_number,
        discNumber: t.disc_number,
      })),
    });

    const missingPairs = unifiedTracks
      .map((t, idx) => ({ track: t, ref: materialized.tracks[idx] }))
      .filter(
        ({ track: t }) =>
          !t.is_downloaded &&
          !t.file_path &&
          t.download_status !== "queued" &&
          t.download_status !== "downloading",
      );

    const jobs = missingPairs.map(({ track: t, ref }) =>
      upsertTrackJob(
        uid(req),
        {
          artist: artistName,
          trackArtist: t.artist_name || artistName,
          title: t.title,
          album: albumTitle,
          isrc: t.isrc || undefined,
          externalId: t.external_track_id || undefined,
          externalAlbumId: resolved.externalId || undefined,
          duration: t.duration || undefined,
          trackNumber: t.track_number,
          discNumber: t.disc_number,
          year: resolved.albumRow?.year ?? catalog?.album.year ?? undefined,
          artistImageUrl: catalog?.album.artistImage || undefined,
          albumCoverUrl: catalog?.album.image || undefined,
        },
        {
          targetTrackId: ref?.localTrackId,
          targetAlbumId: materialized.albumId,
        },
      ),
    );

    return rep.code(201).send({
      localAlbumId: materialized.albumId,
      albumId: materialized.albumId,
      jobsCreated: jobs.length,
      jobs,
    });
  });

  app.delete("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveAlbumRef(db, id);
    const targetId = resolved.localAlbumId || id;
    try {
      await deleteAlbum(targetId);
      return rep
        .code(200)
        .send({ success: true, message: "Album deleted successfully" });
    } catch (err: any) {
      return rep.code(404).send({ error: err.message || "Album not found" });
    }
  });
}
