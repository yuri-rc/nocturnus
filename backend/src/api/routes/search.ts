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
import {
  getProviderNameFromRef,
  normLoose as normLooseIdentity,
  stripProviderPrefix,
} from "../../core/services/catalogIdentityService.js";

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

  // Index local tracks matching external tracks (by isrc or title)
  const localTrackByIsrc = new Map<string, { id: string; albumId: string }>();
  const localTrackByKey = new Map<string, { id: string; albumId: string }>();

  const trackIsrcs = Array.from(
    new Set(externalTracks.map((t) => norm(t.isrc)).filter(Boolean)),
  );
  const trackTitles = Array.from(
    new Set(externalTracks.map((t) => norm(t.title)).filter(Boolean)),
  );

  if (trackIsrcs.length > 0 || trackTitles.length > 0) {
    const conditions: string[] = [];
    const params: any[] = [];

    if (trackIsrcs.length > 0) {
      conditions.push(
        `LOWER(TRIM(t.isrc)) IN (${trackIsrcs.map(() => "?").join(",")})`,
      );
      params.push(...trackIsrcs);
    }
    if (trackTitles.length > 0) {
      conditions.push(
        `LOWER(TRIM(t.title)) IN (${trackTitles.map(() => "?").join(",")})`,
      );
      params.push(...trackTitles);
    }

    const localTracks = db
      .prepare(
        `SELECT t.id, t.album_id, t.title, t.isrc,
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
    const key = `${norm(t.artist)}::${norm(t.title)}`;

    const activeStatus =
      (isrc ? activeTrackByIsrc.get(isrc) : undefined) ||
      activeTrackByKey.get(key);

    const localMatch =
      (isrc ? localTrackByIsrc.get(isrc) : undefined) ||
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

function enrichExternalArtists(
  db: ReturnType<typeof getDb>,
  externalArtists: any[],
  userId: string,
) {
  if (externalArtists.length === 0) return [];

  const localArtists = db
    .prepare(
      `SELECT ar.id, ar.name,
              CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed
       FROM artists ar
       LEFT JOIN user_saved_artists ufa
         ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
    )
    .all(userId) as Array<{ id: string; name: string; is_followed: number }>;

  const extLinks = db
    .prepare(
      `SELECT aei.artist_id, aei.provider, aei.external_artist_id,
              CASE WHEN ufa.artist_id IS NOT NULL THEN 1 ELSE 0 END AS is_followed
       FROM artist_external_ids aei
       LEFT JOIN user_saved_artists ufa
         ON ufa.artist_id = aei.artist_id AND ufa.user_id = ?`,
    )
    .all(userId) as Array<{
    artist_id: string;
    provider: string;
    external_artist_id: string;
    is_followed: number;
  }>;

  const byExtKey = new Map<string, { id: string; isFollowed: boolean }>();
  for (const link of extLinks) {
    byExtKey.set(`${link.provider}:${link.external_artist_id}`, {
      id: link.artist_id,
      isFollowed: Boolean(link.is_followed),
    });
  }

  const byNormName = new Map<string, { id: string; isFollowed: boolean }>();
  for (const ar of localArtists) {
    const k = normLooseIdentity(ar.name);
    if (k && !byNormName.has(k)) {
      byNormName.set(k, { id: ar.id, isFollowed: Boolean(ar.is_followed) });
    }
  }

  return externalArtists.map((a) => {
    let match: { id: string; isFollowed: boolean } | undefined;
    if (a.externalId) {
      const provider = getProviderNameFromRef(a.externalId);
      const rawId = stripProviderPrefix(a.externalId);
      match =
        byExtKey.get(`${provider}:${rawId}`) ||
        byExtKey.get(`${provider}:${a.externalId}`);
    }
    if (!match && a.name) {
      match = byNormName.get(normLooseIdentity(a.name));
    }
    return {
      ...a,
      externalId: a.externalId,
      ...(match
        ? {
            localArtistId: match.id,
            isFollowed: match.isFollowed,
            is_followed: match.isFollowed,
          }
        : {}),
    };
  });
}

function runLocalSearch(
  db: ReturnType<typeof getDb>,
  userId: string,
  trimmedQ: string,
  lim: number,
) {
  const pat = `%${trimmedQ}%`;
  const prefixPat = `${trimmedQ}%`;
  const tokens = trimmedQ
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
  const tokenPats = tokens.map((t) => `%${t}%`);
  const buildAllTokensClause = (expr: string) =>
    tokenPats.length > 0
      ? tokenPats.map(() => `${expr} LIKE LOWER(?)`).join(" AND ")
      : "1=1";

  const artistCombinedExpr = "LOWER(COALESCE(ar.name, ''))";
  const albumCombinedExpr =
    "LOWER(COALESCE(al.title, '') || ' ' || COALESCE(ar.name, ''))";
  const trackCombinedExpr =
    "LOWER(COALESCE(t.title, '') || ' ' || COALESCE(al.title, '') || ' ' || COALESCE(ar.name, '') || ' ' || COALESCE(t.artist_name, ''))";

  const local = {
    artists: (
      db
        .prepare(
          `SELECT DISTINCT ar.*,
             (
               SELECT ca.image_url
               FROM artist_external_ids aei
               JOIN catalog_artists ca
                 ON ca.external_id = (
                   CASE aei.provider
                     WHEN 'tidal' THEN 'td:' || aei.external_artist_id
                     WHEN 'deezer' THEN 'dz:' || aei.external_artist_id
                     ELSE aei.external_artist_id
                   END
                 )
               WHERE aei.artist_id = ar.id AND ca.image_url IS NOT NULL
               ORDER BY CASE aei.provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC
               LIMIT 1
             ) AS catalog_image,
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
               (${buildAllTokensClause(artistCombinedExpr)})
               OR EXISTS (
                 SELECT 1 FROM albums al
                 WHERE al.artist_id = ar.id AND (${buildAllTokensClause(albumCombinedExpr)})
               )
               OR EXISTS (
                 SELECT 1 FROM tracks t
                 JOIN albums al ON al.id = t.album_id
                 WHERE al.artist_id = ar.id
                   AND t.file_path IS NOT NULL
                   AND (${buildAllTokensClause(trackCombinedExpr)})
               )
             )
           ORDER BY priority ASC, ar.name COLLATE NOCASE ASC
           LIMIT ?`,
        )
        .all(
          trimmedQ,
          prefixPat,
          pat,
          pat,
          userId,
          ...tokenPats,
          ...tokenPats,
          ...tokenPats,
          lim,
        ) as any[]
    ).map((row) => ({
      ...row,
      image: row.catalog_image || null,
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
               (${buildAllTokensClause(albumCombinedExpr)})
               OR EXISTS (
                 SELECT 1 FROM tracks t
                 WHERE t.album_id = al.id
                   AND t.file_path IS NOT NULL
                   AND (${buildAllTokensClause(trackCombinedExpr)})
               )
             )
           ORDER BY priority ASC, al.year DESC, al.title COLLATE NOCASE ASC
           LIMIT ?`,
        )
        .all(
          prefixPat,
          pat,
          pat,
          userId,
          ...tokenPats,
          ...tokenPats,
          lim,
        ) as any[]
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
           AND (${buildAllTokensClause(trackCombinedExpr)})
         ORDER BY priority ASC, COALESCE(t.play_count, 0) DESC, t.track_number ASC, t.title COLLATE NOCASE ASC
         LIMIT ?`,
      )
      .all(prefixPat, pat, pat, ...tokenPats, lim),
  };

  return rankSearchGroup(trimmedQ, local as {
    artists: Array<{ name?: string | null }>;
    albums: Array<{ title?: string | null; artist_name?: string | null }>;
    tracks: Array<{ title?: string | null; artist_name?: string | null; album_title?: string | null }>;
  });
}

function stripInternalRankingFields<T extends Record<string, any>>(item: T): T {
  const {
    providerRank: _providerRank,
    artistPopularity: _artistPopularity,
    isTopHit: _isTopHit,
    ...rest
  } = item;
  return rest as T;
}

async function runExternalSearch(
  db: ReturnType<typeof getDb>,
  userId: string,
  trimmedQ: string,
) {
  const [ar, al, tr] = await Promise.allSettled([
    searchArtist(trimmedQ),
    searchAlbum(trimmedQ),
    searchTrack(trimmedQ),
  ]);
  const rawArtists = enrichExternalArtists(
    db,
    ar.status === "fulfilled" ? ar.value : [],
    userId,
  );
  const rawAlbums = al.status === "fulfilled" ? al.value : [];
  const rawTracks = tr.status === "fulfilled" ? tr.value : [];
  const enriched = enrichExternalResults(db, rawAlbums, rawTracks);

  const ranked = rankSearchGroup(trimmedQ, {
    artists: rawArtists,
    albums: enriched.albums,
    tracks: enriched.tracks,
  });

  return {
    artists: ranked.artists.map(stripInternalRankingFields),
    albums: ranked.albums.map(stripInternalRankingFields),
    tracks: ranked.tracks.map(stripInternalRankingFields),
    sectionOrder: ranked.sectionOrder,
  };
}

export async function searchRoutes(app: FastifyInstance) {
  app.get("/local", async (req, rep) => {
    const { q, limit = "20" } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    const trimmedQ = String(q).trim();
    if (!trimmedQ) return rep.code(400).send({ error: "q is required" });
    const db = getDb();
    const userId = (req as any).userId as string;
    const lim = Math.min(parseInt(limit) || 20, 50);

    return {
      query: q,
      local: runLocalSearch(db, userId, trimmedQ, lim),
    };
  });

  app.get("/external", async (req, rep) => {
    const { q } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    const trimmedQ = String(q).trim();
    if (!trimmedQ) return rep.code(400).send({ error: "q is required" });
    const db = getDb();
    const userId = (req as any).userId as string;

    return {
      query: q,
      external: await runExternalSearch(db, userId, trimmedQ),
    };
  });

  app.get("/", async (req, rep) => {
    const { q, limit = "20" } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    const trimmedQ = String(q).trim();
    if (!trimmedQ) return rep.code(400).send({ error: "q is required" });
    const db = getDb();
    const userId = (req as any).userId as string;
    const lim = Math.min(parseInt(limit) || 20, 50);

    const rankedLocal = runLocalSearch(db, userId, trimmedQ, lim);
    const rankedExternal = await runExternalSearch(db, userId, trimmedQ);

    return { query: q, local: rankedLocal, external: rankedExternal };
  });

  app.get("/external/artists/:externalId", async (req, rep) => {
    const { externalId } = req.params as { externalId: string };
    const id = String(externalId || "").trim();
    if (!id) return rep.code(400).send({ error: "externalId is required" });

    const rawCursor = (req.query as any)?.cursor;
    const cursor =
      typeof rawCursor === "string" && rawCursor.trim()
        ? rawCursor.trim()
        : undefined;

    try {
      const catalog = await getExternalArtistCatalog(id, { cursor });
      const db = getDb();
      const enriched = enrichExternalResults(db, catalog.albums, []);
      return {
        artist: catalog.artist,
        albums: enriched.albums,
        nextCursor: catalog.nextCursor ?? null,
        hasMore: Boolean(catalog.hasMore),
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
