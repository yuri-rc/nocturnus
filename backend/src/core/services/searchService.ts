import type Database from "better-sqlite3";
import { getDb } from "../../infrastructure/database/client.js";
import {
  getExternalAlbumCatalog,
  getExternalArtistCatalog,
  searchAlbum,
  searchArtist,
  searchTrack,
} from "../../infrastructure/providers/index.js";
import {
  searchLocalAlbums,
  searchLocalArtists,
  searchLocalTracks,
} from "../../infrastructure/repositories/searchRepository.js";
import { BadGatewayError, ValidationError } from "../errors/domainErrors.js";
import {
  enrichExternalArtists,
  enrichExternalResults,
} from "./searchEnrichmentService.js";
import { rankSearchGroup } from "./searchRanking.js";

function requireQuery(q: unknown): string {
  if (!q) throw new ValidationError("q is required");
  const trimmedQ = String(q).trim();
  if (!trimmedQ) throw new ValidationError("q is required");
  return trimmedQ;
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

function runLocalSearch(
  db: Database.Database,
  userId: string,
  trimmedQ: string,
  limit: number,
) {
  const tokens = trimmedQ
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);

  const local = {
    artists: searchLocalArtists(userId, trimmedQ, tokens, limit, db),
    albums: searchLocalAlbums(userId, trimmedQ, tokens, limit, db),
    tracks: searchLocalTracks(trimmedQ, tokens, limit, db),
  };

  return rankSearchGroup(trimmedQ, local as {
    artists: Array<{ name?: string | null }>;
    albums: Array<{ title?: string | null; artist_name?: string | null }>;
    tracks: Array<{
      title?: string | null;
      artist_name?: string | null;
      album_title?: string | null;
    }>;
  });
}

async function runExternalSearch(
  db: Database.Database,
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

export function searchLocal(
  userId: string,
  q: unknown,
  limitRaw?: string,
  db: Database.Database = getDb(),
) {
  const trimmedQ = requireQuery(q);
  const lim = Math.min(parseInt(limitRaw || "20", 10) || 20, 50);
  return {
    query: q,
    local: runLocalSearch(db, userId, trimmedQ, lim),
  };
}

export async function searchExternal(
  userId: string,
  q: unknown,
  db: Database.Database = getDb(),
) {
  const trimmedQ = requireQuery(q);
  return {
    query: q,
    external: await runExternalSearch(db, userId, trimmedQ),
  };
}

export async function searchCombined(
  userId: string,
  q: unknown,
  limitRaw?: string,
  db: Database.Database = getDb(),
) {
  const trimmedQ = requireQuery(q);
  const lim = Math.min(parseInt(limitRaw || "20", 10) || 20, 50);
  const local = runLocalSearch(db, userId, trimmedQ, lim);
  const external = await runExternalSearch(db, userId, trimmedQ);
  return { query: q, local, external };
}

export async function getExternalArtistCatalogEnriched(
  externalId: string,
  rawCursor: unknown,
  db: Database.Database = getDb(),
) {
  const id = String(externalId || "").trim();
  if (!id) throw new ValidationError("externalId is required");
  const cursor =
    typeof rawCursor === "string" && rawCursor.trim()
      ? rawCursor.trim()
      : undefined;

  try {
    const catalog = await getExternalArtistCatalog(id, { cursor });
    const enriched = enrichExternalResults(db, catalog.albums, []);
    return {
      artist: catalog.artist,
      albums: enriched.albums,
      nextCursor: catalog.nextCursor ?? null,
      hasMore: Boolean(catalog.hasMore),
    };
  } catch (err: any) {
    throw new BadGatewayError(err?.message || "Failed to load external artist");
  }
}

export async function getExternalAlbumCatalogEnriched(
  externalId: string,
  db: Database.Database = getDb(),
) {
  const id = String(externalId || "").trim();
  if (!id) throw new ValidationError("externalId is required");

  try {
    const catalog = await getExternalAlbumCatalog(id);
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
    throw new BadGatewayError(err?.message || "Failed to load external album");
  }
}
