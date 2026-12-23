import { FastifyInstance } from "fastify";
import { getDb } from "../../infrastructure/database/client.js";
import { searchArtist } from "../../infrastructure/providers/index.js";
import {
  followArtistForUser,
  getArtistFollowedStatus,
  unfollowArtistForUser,
} from "../../core/services/personalLibraryService.js";
import {
  getProviderNameFromRef,
  isExternalRef,
  materializeArtistForAction,
  mergeArtistDiscography,
  normLoose,
  resolveArtistRef,
  stripProviderPrefix,
  type LocalAlbumSummary,
} from "../../core/services/catalogIdentityService.js";
import { getPersistentArtistCatalog } from "../../core/services/persistentCatalogService.js";

async function ensureArtistExternalId(
  db: ReturnType<typeof getDb>,
  artistRow: any,
): Promise<string | null> {
  const resolved = resolveArtistRef(db, artistRow.id);
  if (resolved.externalId) return resolved.externalId;

  try {
    const candidates = await searchArtist(artistRow.name);
    const targetNorm = normLoose(artistRow.name);
    const exact =
      candidates.find(
        (c) => c.externalId && normLoose(c.name) === targetNorm,
      ) || candidates.find((c) => c.externalId);
    if (!exact?.externalId) return null;

    const provider = getProviderNameFromRef(exact.externalId);
    if (provider === "tidal" || provider === "deezer") {
      const now = Math.floor(Date.now() / 1000);
      db.prepare(
        `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(artist_id, provider) DO UPDATE SET
           external_artist_id = excluded.external_artist_id,
           matched_name = excluded.matched_name,
           updated_at = excluded.updated_at`,
      ).run(
        artistRow.id,
        provider,
        stripProviderPrefix(exact.externalId),
        exact.name,
        now,
      );
    }
    return exact.externalId;
  } catch {
    return null;
  }
}

function getActiveAlbumJobsMap(
  db: ReturnType<typeof getDb>,
): Map<string, "downloading" | "queued"> {
  const jobs = db
    .prepare(
      "SELECT status, payload FROM jobs WHERE type = 'download' AND status IN ('pending', 'running')",
    )
    .all() as Array<{ status: "pending" | "running"; payload: string }>;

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
    const prev = map.get(key);
    if (prev !== "downloading") {
      map.set(key, status);
    }
  }
  return map;
}

export async function artistRoutes(app: FastifyInstance) {
  const uid = (req: any) => req.userId as string;

  app.get("/", async (req, rep) => {
    const { search, limit = "20", offset = "0" } = req.query as any;
    const db = getDb(),
      userId = uid(req),
      lim = Math.min(parseInt(limit) || 20, 1000),
      off = parseInt(offset) || 0;
    let sql = `SELECT ar.*, 1 AS is_followed, ufa.created_at AS followed_at
       FROM artists ar
       JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
      cs = `SELECT COUNT(*) as total
       FROM artists ar
       JOIN user_saved_artists ufa ON ufa.artist_id = ar.id AND ufa.user_id = ?`,
      p: any[] = [userId];
    if (search) {
      sql += " WHERE ar.name LIKE ?";
      cs += " WHERE ar.name LIKE ?";
      p.push(`%${search}%`);
    }
    sql += " ORDER BY ar.name LIMIT ? OFFSET ?";
    const cp = [...p];
    p.push(lim, off);
    const rows = (db.prepare(sql).all(...p) as any[]).map((row) => ({
      ...row,
      is_followed: true,
    }));
    const { total } = db.prepare(cs).get(...cp) as any;
    return { artists: rows, total, limit: lim, offset: off };
  });

  app.get("/:id", async (req, rep) => {
    const { id } = req.params as any;
    const forceRefresh =
      String((req.query as any)?.refresh || "").toLowerCase() === "true";
    const db = getDb();
    const resolved = resolveArtistRef(db, id);

    if (!resolved.localArtistId && !resolved.externalId) {
      return rep.code(404).send({ error: "Not Found" });
    }

    let externalId = resolved.externalId;
    if (!externalId && resolved.artistRow) {
      externalId = await ensureArtistExternalId(db, resolved.artistRow);
    }

    let catalog: Awaited<ReturnType<typeof getPersistentArtistCatalog>> | null =
      null;
    if (externalId) {
      try {
        catalog = await getPersistentArtistCatalog(db, externalId, {
          forceRefresh,
        });
      } catch (err) {
        if (!resolved.artistRow) {
          return rep
            .code(502)
            .send({ error: "Failed to load external artist" });
        }
      }
    }

    const followed = resolved.localArtistId
      ? getArtistFollowedStatus(uid(req), resolved.localArtistId, db)
      : { isFollowed: false, followedAt: null };

    return {
      id: resolved.localArtistId || externalId,
      localArtistId: resolved.localArtistId,
      externalId: externalId || null,
      name: resolved.artistRow?.name || catalog?.artist.name || "",
      cover_path: resolved.artistRow?.cover_path || null,
      image: catalog?.artist.image || null,
      origin: resolved.artistRow?.origin || "external",
      created_at: resolved.artistRow?.created_at || null,
      is_followed: followed.isFollowed,
      followed_at: followed.followedAt,
      is_local: Boolean(resolved.localArtistId),
      nextCursor: catalog?.nextCursor ?? null,
      hasMore: Boolean(catalog?.hasMore),
    };
  });

  app.get("/:id/albums", async (req, rep) => {
    const { id } = req.params as any;
    const forceRefresh =
      String((req.query as any)?.refresh || "").toLowerCase() === "true";
    const rawCursor = (req.query as any)?.cursor;
    const cursor =
      typeof rawCursor === "string" && rawCursor.trim()
        ? rawCursor.trim()
        : undefined;

    const userId = uid(req);
    const db = getDb();
    const resolved = resolveArtistRef(db, id);

    if (!resolved.localArtistId && !resolved.externalId) {
      return rep.code(404).send({ error: "Not Found" });
    }

    let externalId = resolved.externalId;
    if (!externalId && resolved.artistRow) {
      externalId = await ensureArtistExternalId(db, resolved.artistRow);
    }

    const localAlbums: LocalAlbumSummary[] = resolved.localArtistId
      ? (db
          .prepare(
            `SELECT al.*,
                    ar.name AS artist_name,
                    ar.cover_path AS artist_cover,
                    CASE WHEN usa.album_id IS NOT NULL THEN 1 ELSE 0 END AS is_saved,
                    usa.created_at AS saved_at,
                    (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id) AS total_tracks,
                    (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks,
                    (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NULL) AS unplayable_tracks,
                    MAX(1, (SELECT COUNT(DISTINCT COALESCE(t.disc_number, 1)) FROM tracks t WHERE t.album_id = al.id)) AS disc_count
             FROM albums al
             JOIN artists ar ON ar.id = al.artist_id
             LEFT JOIN user_saved_albums usa
               ON usa.album_id = al.id AND usa.user_id = ?
             WHERE al.artist_id = ?
               AND EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL)
             ORDER BY al.year DESC, al.title`,
          )
          .all(userId, resolved.localArtistId) as any[]).map((row) => ({
          ...row,
          is_saved: Boolean(row.is_saved),
          saved_at: row.saved_at ?? null,
        }))
      : [];

    let catalogAlbums: any[] = [];
    let nextCursor: string | null = null;
    let hasMore = false;

    if (externalId) {
      try {
        const catalog = await getPersistentArtistCatalog(db, externalId, {
          cursor,
          forceRefresh,
        });
        catalogAlbums = catalog.albums;
        nextCursor = catalog.nextCursor ?? null;
        hasMore = Boolean(catalog.hasMore);
      } catch (err) {
        if (!resolved.localArtistId) {
          return rep
            .code(502)
            .send({ error: "Failed to load external artist albums" });
        }
      }
    }

    const activeAlbumJobs = getActiveAlbumJobsMap(db);
    const merged = mergeArtistDiscography({
      localAlbums: cursor ? [] : localAlbums,
      catalogAlbums,
      activeAlbumJobs,
    });

    if (cursor && localAlbums.length > 0) {
      const localByExtId = new Map(
        localAlbums.filter((l) => l.external_id).map((l) => [l.external_id!, l]),
      );
      const localByTitle = new Map(
        localAlbums.map((l) => [normLoose(l.title), l]),
      );
      for (const item of merged) {
        const match =
          (item.externalId ? localByExtId.get(item.externalId) : undefined) ||
          localByTitle.get(normLoose(item.title));
        if (match) {
          item.id = match.id;
          item.localAlbumId = match.id;
          item.cover_path = match.cover_path ?? null;
          item.is_saved = Boolean(match.is_saved);
          item.saved_at = match.saved_at ?? null;
          item.downloaded_tracks = Number(match.downloaded_tracks || 0);
          item.availability =
            item.downloaded_tracks > 0 &&
            (match.unplayable_tracks ?? 0) === 0 &&
            (item.total_tracks <= 0 ||
              item.downloaded_tracks >= item.total_tracks)
              ? "full"
              : item.downloaded_tracks > 0
                ? "partial"
                : "remote";
        }
      }
    }

    return {
      albums: merged,
      nextCursor,
      hasMore,
    };
  });

  app.post("/:id/follow", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveArtistRef(db, id);
    let targetArtistId = resolved.localArtistId;

    if (!targetArtistId && isExternalRef(id)) {
      const body = (req.body as any) || {};
      let name = typeof body.name === "string" ? body.name.trim() : "";
      let imageUrl: string | null =
        typeof body.image === "string" ? body.image : null;

      if (!name) {
        try {
          const catalog = await getPersistentArtistCatalog(db, id);
          name = catalog.artist.name;
          imageUrl = catalog.artist.image ?? imageUrl;
        } catch {}
      }

      if (name) {
        targetArtistId = materializeArtistForAction(db, {
          externalId: id,
          name,
          imageUrl,
        });
      }
    }

    if (!targetArtistId) {
      return rep.code(404).send({ error: "Artist not found" });
    }

    const result = followArtistForUser(uid(req), targetArtistId, db);
    if (!result) return rep.code(404).send({ error: "Artist not found" });
    return rep.code(200).send(result);
  });

  app.delete("/:id/follow", async (req, rep) => {
    const { id } = req.params as any;
    const db = getDb();
    const resolved = resolveArtistRef(db, id);
    const targetId = resolved.localArtistId || id;
    unfollowArtistForUser(uid(req), targetId, db);
    return rep.code(204).send();
  });

  app.get("/:id/favorites", async (req, rep) => {
    const { id } = req.params as any;
    const uid = (req as any).userId;
    const db = getDb();
    const artist = db
      .prepare("SELECT id, name, cover_path FROM artists WHERE id = ?")
      .get(id) as any;
    if (!artist) return rep.code(404).send({ error: "Not Found" });

    const tracks = db
      .prepare(
        `SELECT t.*,
                COALESCE(t.cover_path, al.cover_path, ca.cover_url) AS cover_path,
                al.title AS album_title,
                al.year AS album_year,
                COALESCE(al.cover_path, ca.cover_url) AS album_cover,
                al.artist_id AS artist_id,
                COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.cover_path AS artist_cover,
                f.created_at AS favorited_at
         FROM tracks t
         JOIN favorites f ON f.track_id = t.id
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN catalog_albums ca ON ca.external_id = al.external_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE f.user_id = ?
           AND al.artist_id = ?
         ORDER BY COALESCE(al.year, 0) DESC,
                  al.title COLLATE NOCASE ASC,
                  COALESCE(t.track_number, 9999) ASC,
                  t.title COLLATE NOCASE ASC`,
      )
      .all(uid, id);

    return {
      artist,
      tracks,
      total: tracks.length,
    };
  });

  app.get("/search", async (req, rep) => {
    const { q } = req.query as any;
    if (!q) return rep.code(400).send({ error: "q is required" });
    try {
      return {
        query: q,
        results: await searchArtist(q),
        source: "tidal+deezer",
      };
    } catch (e) {
      const db = getDb();
      return {
        query: q,
        results: db
          .prepare("SELECT * FROM artists WHERE name LIKE ? LIMIT 20")
          .all(`%${q}%`),
        source: "local",
      };
    }
  });
}
