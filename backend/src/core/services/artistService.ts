import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import { searchArtist } from "../../infrastructure/providers/index.js";
import {
  findArtistBasicById,
  listArtistFavoriteTracks,
  listArtistLocalAlbums,
  listSavedArtists,
  searchArtistsByNameFallback,
  upsertArtistExternalId,
} from "../../infrastructure/repositories/artistRepository.js";
import {
  BadGatewayError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  getProviderNameFromRef,
  isExternalRef,
  materializeArtistForAction,
  mergeArtistDiscography,
  normLoose,
  resolveArtistRef,
  stripProviderPrefix,
  type LocalAlbumSummary,
} from "./catalogIdentityService.js";
import { getActiveAlbumJobsMap } from "./downloadJobStatusMapper.js";
import { getPersistentArtistCatalog } from "./persistentCatalogService.js";
import {
  followArtistForUser,
  getArtistFollowedStatus,
  unfollowArtistForUser,
} from "./personalLibraryService.js";

async function ensureArtistExternalId(
  db: Database.Database,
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
      upsertArtistExternalId(
        {
          artistId: artistRow.id,
          provider,
          externalArtistId: stripProviderPrefix(exact.externalId),
          matchedName: exact.name,
          updatedAt: Math.floor(Date.now() / 1000),
        },
        db,
      );
    }
    return exact.externalId;
  } catch {
    return null;
  }
}

export function listFollowedArtists(
  userId: string,
  query: { search?: string; limit?: string; offset?: string },
  db: Database.Database = getDb(),
) {
  const limit = Math.min(parseInt(query.limit || "20", 10) || 20, 1000);
  const offset = parseInt(query.offset || "0", 10) || 0;
  const { rows, total } = listSavedArtists(
    { userId, search: query.search, limit, offset },
    db,
  );
  return { artists: rows, total, limit, offset };
}

export async function getArtistDetail(
  userId: string,
  id: string,
  opts: { forceRefresh: boolean },
  db: Database.Database = getDb(),
) {
  const resolved = resolveArtistRef(db, id);
  if (!resolved.localArtistId && !resolved.externalId) {
    throw new NotFoundError("Not Found");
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
        forceRefresh: opts.forceRefresh,
      });
    } catch {
      if (!resolved.artistRow) {
        throw new BadGatewayError("Failed to load external artist");
      }
    }
  }

  const followed = resolved.localArtistId
    ? getArtistFollowedStatus(userId, resolved.localArtistId, db)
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
}

export async function getArtistAlbums(
  userId: string,
  id: string,
  opts: { forceRefresh: boolean; cursor?: string },
  db: Database.Database = getDb(),
) {
  const resolved = resolveArtistRef(db, id);
  if (!resolved.localArtistId && !resolved.externalId) {
    throw new NotFoundError("Not Found");
  }

  let externalId = resolved.externalId;
  if (!externalId && resolved.artistRow) {
    externalId = await ensureArtistExternalId(db, resolved.artistRow);
  }

  const localAlbums: LocalAlbumSummary[] = resolved.localArtistId
    ? (listArtistLocalAlbums(userId, resolved.localArtistId, db) as LocalAlbumSummary[])
    : [];

  let catalogAlbums: any[] = [];
  let nextCursor: string | null = null;
  let hasMore = false;

  if (externalId) {
    try {
      const catalog = await getPersistentArtistCatalog(db, externalId, {
        cursor: opts.cursor,
        forceRefresh: opts.forceRefresh,
      });
      catalogAlbums = catalog.albums;
      nextCursor = catalog.nextCursor ?? null;
      hasMore = Boolean(catalog.hasMore);
    } catch {
      if (!resolved.localArtistId) {
        throw new BadGatewayError("Failed to load external artist albums");
      }
    }
  }

  const activeAlbumJobs = getActiveAlbumJobsMap(db);
  const merged = mergeArtistDiscography({
    localAlbums: opts.cursor ? [] : localAlbums,
    catalogAlbums,
    activeAlbumJobs,
  });

  if (opts.cursor && localAlbums.length > 0) {
    const localByExtId = new Map(
      localAlbums.filter((l) => l.external_id).map((l) => [l.external_id!, l]),
    );
    const localByTitle = new Map(localAlbums.map((l) => [normLoose(l.title), l]));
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
          (item.total_tracks <= 0 || item.downloaded_tracks >= item.total_tracks)
            ? "full"
            : item.downloaded_tracks > 0
              ? "partial"
              : "remote";
      }
    }
  }

  return { albums: merged, nextCursor, hasMore };
}

export async function followArtist(
  userId: string,
  id: string,
  body: { name?: unknown; image?: unknown },
  db: Database.Database = getDb(),
) {
  const resolved = resolveArtistRef(db, id);
  let targetArtistId = resolved.localArtistId;

  if (!targetArtistId && isExternalRef(id)) {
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

  if (!targetArtistId) throw new NotFoundError("Artist not found");
  const result = followArtistForUser(userId, targetArtistId, db);
  if (!result) throw new NotFoundError("Artist not found");
  return result;
}

export function unfollowArtist(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
) {
  const resolved = resolveArtistRef(db, id);
  const targetId = resolved.localArtistId || id;
  unfollowArtistForUser(userId, targetId, db);
}

export function getArtistFavorites(
  userId: string,
  artistId: string,
  db: Database.Database = getDb(),
) {
  const artist = findArtistBasicById(artistId, db);
  if (!artist) throw new NotFoundError("Not Found");
  const tracks = listArtistFavoriteTracks(userId, artistId, db);
  return { artist, tracks, total: tracks.length };
}

export async function searchArtistsWithFallback(
  q: string | undefined,
  db: Database.Database = getDb(),
) {
  if (!q) throw new ValidationError("q is required");
  try {
    return {
      query: q,
      results: await searchArtist(q),
      source: "tidal+deezer",
    };
  } catch {
    return {
      query: q,
      results: searchArtistsByNameFallback(q, 20, db),
      source: "local",
    };
  }
}
