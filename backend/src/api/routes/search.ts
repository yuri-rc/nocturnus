import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import {
  searchArtist,
  searchAlbum,
  searchTrack,
  getExternalArtistCatalog,
  getExternalAlbumCatalog,
} from "../../infrastructure/providers/index.js";
import { rankSearchGroup } from "../../core/services/searchRanking.js";

type ExternalDownloadStatus = "downloaded" | "downloading" | "queued";

const norm = (value?: string | null) =>
  String(value || "")
    .trim()
    .toLowerCase();

const normLoose = (value?: string | null) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function mergeActiveStatus(
  current: "downloading" | "queued" | undefined,
  incoming: "downloading" | "queued",
): "downloading" | "queued" {
  if (current === "downloading" || incoming === "downloading") {
    return "downloading";
  }
  return "queued";
}

function enrichExternalResults(
  db: ReturnType<typeof getDb>,
  externalAlbums: any[],
  externalTracks: any[],
  options?: { matchTracksByAlbumTitle?: string },
) {
  const activeJobs = db
    .prepare(
      "SELECT status, payload FROM jobs WHERE type = 'download' AND status IN ('pending', 'running')",
    )
    .all() as Array<{ status: "pending" | "running"; payload: string }>;

  const activeAlbumStatus = new Map<string, "downloading" | "queued">();
  const activeTrackByIsrc = new Map<string, "downloading" | "queued">();
  const activeTrackByKey = new Map<string, "downloading" | "queued">();

  for (const job of activeJobs) {
    let payload: any;
    try {
      payload = JSON.parse(job.payload);
    } catch {
      continue;
    }
    const q = payload?.query;
    if (!q) continue;

    const jobStatus: "downloading" | "queued" =
      job.status === "running" ? "downloading" : "queued";

    const albumTitle = norm(q.album);
    const mainArtist = norm(q.artist);
    const trackArtist = norm(q.trackArtist || q.artist);
    const trackTitle = norm(q.title);
    const isrc = norm(q.isrc);

    if (albumTitle && mainArtist) {
      const key = `${mainArtist}::${albumTitle}`;
      activeAlbumStatus.set(
        key,
        mergeActiveStatus(activeAlbumStatus.get(key), jobStatus),
      );
    }

    if (isrc) {
      activeTrackByIsrc.set(
        isrc,
        mergeActiveStatus(activeTrackByIsrc.get(isrc), jobStatus),
      );
    }

    if (trackTitle && mainArtist) {
      const key = `${mainArtist}::${trackTitle}`;
      activeTrackByKey.set(
        key,
        mergeActiveStatus(activeTrackByKey.get(key), jobStatus),
      );
    }
    if (trackTitle && trackArtist && trackArtist !== mainArtist) {
      const key = `${trackArtist}::${trackTitle}`;
      activeTrackByKey.set(
        key,
        mergeActiveStatus(activeTrackByKey.get(key), jobStatus),
      );
    }
  }

  // Index local albums matching external album titles (exact + loose punctuation normalization)
  const localAlbumByKey = new Map<
    string,
    { id: string; downloadedCount: number; unplayableCount: number }
  >();
  const localAlbumByLooseKey = new Map<
    string,
    { id: string; downloadedCount: number; unplayableCount: number }
  >();
  if (externalAlbums.length > 0) {
    const localAlbums = db
      .prepare(
        `SELECT al.id, al.title, ar.name as artist_name,
                SUM(CASE WHEN t.file_path IS NOT NULL THEN 1 ELSE 0 END) as downloaded_count,
                SUM(CASE WHEN t.file_path IS NULL THEN 1 ELSE 0 END) as unplayable_count
         FROM albums al
         JOIN artists ar ON ar.id = al.artist_id
         JOIN tracks t ON t.album_id = al.id
         GROUP BY al.id
         HAVING downloaded_count > 0`,
      )
      .all() as Array<{
      id: string;
      title: string;
      artist_name: string;
      downloaded_count: number;
      unplayable_count: number;
    }>;

    for (const row of localAlbums) {
      const ref = {
        id: row.id,
        downloadedCount: Number(row.downloaded_count || 0),
        unplayableCount: Number(row.unplayable_count || 0),
      };
      localAlbumByKey.set(
        `${norm(row.artist_name)}::${norm(row.title)}`,
        ref,
      );
      localAlbumByLooseKey.set(
        `${normLoose(row.artist_name)}::${normLoose(row.title)}`,
        ref,
      );
    }
  }

  // Index local tracks matching external tracks (by isrc, spotify_id or title)
  const localTrackByIsrc = new Map<string, { id: string; albumId: string }>();
  const localTrackBySpotifyId = new Map<
    string,
    { id: string; albumId: string }
  >();
  const localTrackByKey = new Map<string, { id: string; albumId: string }>();

  const trackIsrcs = Array.from(
    new Set(externalTracks.map((t) => norm(t.isrc)).filter(Boolean)),
  );
  const trackSpotifyIds = Array.from(
    new Set(externalTracks.map((t) => String(t.spotifyId || "").trim()).filter(Boolean)),
  );
  const trackTitles = Array.from(
    new Set(externalTracks.map((t) => norm(t.title)).filter(Boolean)),
  );

  if (
    trackIsrcs.length > 0 ||
    trackSpotifyIds.length > 0 ||
    trackTitles.length > 0
  ) {
    const conditions: string[] = [];
    const params: any[] = [];

    if (trackIsrcs.length > 0) {
      conditions.push(
        `LOWER(TRIM(t.isrc)) IN (${trackIsrcs.map(() => "?").join(",")})`,
      );
      params.push(...trackIsrcs);
    }
    if (trackSpotifyIds.length > 0) {
      conditions.push(
        `t.spotify_id IN (${trackSpotifyIds.map(() => "?").join(",")})`,
      );
      params.push(...trackSpotifyIds);
    }
    if (trackTitles.length > 0) {
      conditions.push(
        `LOWER(TRIM(t.title)) IN (${trackTitles.map(() => "?").join(",")})`,
      );
      params.push(...trackTitles);
    }

    const localTracks = db
      .prepare(
        `SELECT t.id, t.album_id, t.title, t.isrc, t.spotify_id,
                al.title as album_title,
                COALESCE(t.artist_name, ar.name) as artist_name
         FROM tracks t
         JOIN albums al ON al.id = t.album_id
         JOIN artists ar ON ar.id = al.artist_id
         WHERE t.file_path IS NOT NULL
           AND (${conditions.join(" OR ")})`,
      )
      .all(...params) as Array<{
      id: string;
      album_id: string;
      title: string;
      isrc?: string | null;
      spotify_id?: string | null;
      album_title: string;
      artist_name: string;
    }>;

    const targetAlbumNorm = options?.matchTracksByAlbumTitle
      ? normLoose(options.matchTracksByAlbumTitle)
      : null;

    for (const row of localTracks) {
      if (targetAlbumNorm && normLoose(row.album_title) !== targetAlbumNorm) {
        continue;
      }
      const ref = { id: row.id, albumId: row.album_id };
      if (row.isrc) localTrackByIsrc.set(norm(row.isrc), ref);
      if (row.spotify_id) localTrackBySpotifyId.set(row.spotify_id, ref);
      localTrackByKey.set(`${norm(row.artist_name)}::${norm(row.title)}`, ref);
    }
  }

  const albums = externalAlbums.map((al) => {
    const key = `${norm(al.artist)}::${norm(al.title)}`;
    const looseKey = `${normLoose(al.artist)}::${normLoose(al.title)}`;
    const activeStatus = activeAlbumStatus.get(key);
    const localAlbum =
      localAlbumByKey.get(key) ?? localAlbumByLooseKey.get(looseKey);
    const expectedTracks = Number(al.totalTracks || al.trackCount || 0);
    const isFullyDownloaded =
      Boolean(localAlbum) &&
      localAlbum!.unplayableCount === 0 &&
      (expectedTracks <= 0 || localAlbum!.downloadedCount >= expectedTracks);
    const localAlbumId = localAlbum?.id;
    let downloadStatus: ExternalDownloadStatus | undefined;

    if (activeStatus) {
      downloadStatus = activeStatus;
    } else if (isFullyDownloaded) {
      downloadStatus = "downloaded";
    }

    return {
      ...al,
      ...(downloadStatus ? { downloadStatus } : {}),
      ...(localAlbumId ? { localAlbumId } : {}),
    };
  });

  const tracks = externalTracks.map((t) => {
    const isrc = norm(t.isrc);
    const spotifyId = String(t.spotifyId || "").trim();
    const key = `${norm(t.artist)}::${norm(t.title)}`;

    const activeStatus =
      (isrc ? activeTrackByIsrc.get(isrc) : undefined) ||
      activeTrackByKey.get(key);

    const localMatch =
      (isrc ? localTrackByIsrc.get(isrc) : undefined) ||
      (spotifyId ? localTrackBySpotifyId.get(spotifyId) : undefined) ||
      localTrackByKey.get(key);

    let downloadStatus: ExternalDownloadStatus | undefined;
    if (activeStatus) {
      downloadStatus = activeStatus;
    } else if (localMatch) {
      downloadStatus = "downloaded";
    }

    return {
      ...t,
      ...(downloadStatus ? { downloadStatus } : {}),
      ...(localMatch
        ? { localAlbumId: localMatch.albumId, localTrackId: localMatch.id }
        : {}),
    };
  });

  return { albums, tracks };
}

export async function searchRoutes(app: FastifyInstance) {
  app.get("/", async (req, rep) => {
    const { q, limit = "20" } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    const trimmedQ = String(q).trim();
    if (!trimmedQ) return rep.code(400).send({ error: "q is required" });
    const db = getDb();
    const userId = (req as any).userId as string;
    const lim = Math.min(parseInt(limit) || 20, 50);
    const pat = `%${trimmedQ}%`;
    const prefixPat = `${trimmedQ}%`;

    const local = {
      artists: (
        db
          .prepare(
            `SELECT DISTINCT ar.*,
               CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed,
               CASE
                 WHEN LOWER(ar.name) = LOWER(?) THEN 0
                 WHEN LOWER(ar.name) LIKE LOWER(?) THEN 1
                 WHEN LOWER(ar.name) LIKE LOWER(?) THEN 2
                 WHEN EXISTS (
                   SELECT 1 FROM albums al
                   WHERE al.artist_id = ar.id AND LOWER(al.title) LIKE LOWER(?)
                 ) THEN 3
                 ELSE 4
               END AS priority
             FROM artists ar
             LEFT JOIN user_saved_artists ufa
               ON ufa.artist_id = ar.id AND ufa.user_id = ?
             WHERE (
                 LOWER(ar.name) LIKE LOWER(?)
                 OR EXISTS (
                   SELECT 1 FROM albums al
                   WHERE al.artist_id = ar.id AND LOWER(al.title) LIKE LOWER(?)
                 )
                 OR EXISTS (
                   SELECT 1 FROM tracks t
                   JOIN albums al ON al.id = t.album_id
                   WHERE al.artist_id = ar.id
                     AND t.file_path IS NOT NULL
                     AND LOWER(t.title) LIKE LOWER(?)
                 )
               )
             ORDER BY priority ASC, ar.name COLLATE NOCASE ASC
             LIMIT ?`,
          )
          .all(trimmedQ, prefixPat, pat, pat, userId, pat, pat, pat, lim) as any[]
      ).map((row) => ({
        ...row,
        is_followed: Boolean(row.is_followed),
        isFollowed: Boolean(row.is_followed),
      })),
      albums: (
        db
          .prepare(
            `SELECT DISTINCT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
               CASE WHEN usa.album_id IS NOT NULL THEN 1 ELSE 0 END AS is_saved,
               CASE
                 WHEN LOWER(al.title) LIKE LOWER(?) THEN 0
                 WHEN LOWER(al.title) LIKE LOWER(?) THEN 1
                 WHEN LOWER(ar.name) LIKE LOWER(?) THEN 2
                 ELSE 3
               END AS priority
             FROM albums al
             JOIN artists ar ON ar.id = al.artist_id
             LEFT JOIN user_saved_albums usa
               ON usa.album_id = al.id AND usa.user_id = ?
             WHERE EXISTS (
                 SELECT 1 FROM tracks t2
                 WHERE t2.album_id = al.id AND t2.file_path IS NOT NULL
               )
               AND (
                 LOWER(al.title) LIKE LOWER(?)
                 OR LOWER(ar.name) LIKE LOWER(?)
                 OR EXISTS (
                   SELECT 1 FROM tracks t
                   WHERE t.album_id = al.id
                     AND t.file_path IS NOT NULL
                     AND LOWER(t.title) LIKE LOWER(?)
                 )
               )
             ORDER BY priority ASC, al.year DESC, al.title COLLATE NOCASE ASC
             LIMIT ?`,
          )
          .all(prefixPat, pat, pat, userId, pat, pat, pat, lim) as any[]
      ).map((row) => ({
        ...row,
        is_saved: Boolean(row.is_saved),
        isSaved: Boolean(row.is_saved),
      })),
      tracks: db
        .prepare(
          `SELECT DISTINCT t.*, al.artist_id AS artist_id,
             COALESCE(t.artist_name, ar.name) AS artist_name,
             ar.cover_path AS artist_cover,
             al.title AS album_title,
             CASE
               WHEN LOWER(t.title) LIKE LOWER(?) THEN 0
               WHEN LOWER(t.title) LIKE LOWER(?) THEN 1
               WHEN LOWER(al.title) LIKE LOWER(?) THEN 2
               ELSE 3
             END AS priority
           FROM tracks t
           JOIN albums al ON al.id = t.album_id
           JOIN artists ar ON ar.id = al.artist_id
           WHERE t.file_path IS NOT NULL
             AND (
               LOWER(t.title) LIKE LOWER(?)
               OR LOWER(al.title) LIKE LOWER(?)
               OR LOWER(ar.name) LIKE LOWER(?)
               OR LOWER(COALESCE(t.artist_name, '')) LIKE LOWER(?)
             )
           ORDER BY priority ASC, COALESCE(t.play_count, 0) DESC, t.track_number ASC, t.title COLLATE NOCASE ASC
           LIMIT ?`,
        )
        .all(prefixPat, pat, pat, pat, pat, pat, pat, lim),
    };

    const [ar, al, tr] = await Promise.allSettled([
      searchArtist(q),
      searchAlbum(q),
      searchTrack(q),
    ]);
    const rawArtists = (ar.status === "fulfilled" ? ar.value : []).map((a) => ({
      ...a,
      externalId: a.externalId || a.spotifyId,
    }));
    const rawAlbums = al.status === "fulfilled" ? al.value : [];
    const rawTracks = tr.status === "fulfilled" ? tr.value : [];
    const enriched = enrichExternalResults(db, rawAlbums, rawTracks);

    const rankedLocal = rankSearchGroup(trimmedQ, local as {
      artists: Array<{ name?: string | null }>;
      albums: Array<{ title?: string | null; artist_name?: string | null }>;
      tracks: Array<{ title?: string | null; artist_name?: string | null; album_title?: string | null }>;
    });
    const rankedExternal = rankSearchGroup(trimmedQ, {
      artists: rawArtists,
      albums: enriched.albums,
      tracks: enriched.tracks,
    });

    return { query: q, local: rankedLocal, external: rankedExternal };
  });

  app.get("/external/artists/:externalId", async (req, rep) => {
    const { externalId } = req.params as { externalId: string };
    const id = String(externalId || "").trim();
    if (!id) return rep.code(400).send({ error: "externalId is required" });

    try {
      const catalog = await getExternalArtistCatalog(id);
      const db = getDb();
      const enriched = enrichExternalResults(db, catalog.albums, []);
      return {
        artist: catalog.artist,
        albums: enriched.albums,
      };
    } catch (err: any) {
      return rep
        .code(502)
        .send({ error: err?.message || "Failed to load external artist" });
    }
  });

  app.get("/external/albums/:externalId", async (req, rep) => {
    const { externalId } = req.params as { externalId: string };
    const id = String(externalId || "").trim();
    if (!id) return rep.code(400).send({ error: "externalId is required" });

    try {
      const catalog = await getExternalAlbumCatalog(id);
      const db = getDb();
      const enriched = enrichExternalResults(
        db,
        [catalog.album],
        catalog.tracks,
        { matchTracksByAlbumTitle: catalog.album.title },
      );
      return {
        album: enriched.albums[0] || catalog.album,
        tracks: enriched.tracks,
      };
    } catch (err: any) {
      return rep
        .code(502)
        .send({ error: err?.message || "Failed to load external album" });
    }
  });
}
