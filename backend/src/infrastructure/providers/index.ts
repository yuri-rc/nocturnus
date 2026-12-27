import {
  deezerGetArtistImage,
  deezerGetArtistTopTracks,
  deezerGetRelatedArtists,
  deezerSearchArtists,
} from "./deezer.js";
import { CatalogProviderChain } from "./catalogProviderRegistry.js";
import {
  DeezerCatalogStrategy,
  normalizeDeezerFans,
  normalizeDeezerTrackRank,
} from "./deezerCatalogStrategy.js";
import { TidalCatalogStrategy } from "./tidalCatalogStrategy.js";
import type {
  ExternalAlbumCatalog,
  ExternalArtistCatalogPage,
  UnifiedAlbum,
  UnifiedArtist,
  UnifiedTrack,
} from "../../core/contracts/catalogProvider.js";

export * from "./tidal.js";
export * from "./lrclib.js";
export * from "./musicbrainz.js";
export * from "./deezer.js";
export * from "./scrobble.js";
export * from "./acoustid.js";
export * from "../../core/contracts/catalogProvider.js";
export {
  CatalogProviderChain,
  DeezerCatalogStrategy,
  TidalCatalogStrategy,
  normalizeDeezerFans,
  normalizeDeezerTrackRank,
};

export function normalizeLastfmListeners(
  listeners?: unknown,
): number | undefined {
  if (listeners === null || listeners === undefined || listeners === "") {
    return undefined;
  }
  const n = Number(listeners);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (n === 0) return 0;
  return Math.min(1, Math.log10(n + 1) / 7);
}

async function fetchDeezerArtistImageWithTimeout(
  name: string,
  timeoutMs: number,
): Promise<string | undefined> {
  try {
    return await Promise.race([
      deezerGetArtistImage(name).catch(() => undefined),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), timeoutMs)),
    ]);
  } catch {
    return undefined;
  }
}

export const defaultCatalogChain = new CatalogProviderChain(
  [
    new TidalCatalogStrategy({
      enrichArtistImage: fetchDeezerArtistImageWithTimeout,
    }),
    new DeezerCatalogStrategy(),
  ],
  { enrichArtistImage: fetchDeezerArtistImageWithTimeout },
);

export async function searchArtist(q: string): Promise<UnifiedArtist[]> {
  return defaultCatalogChain.searchArtists(q);
}

export async function searchAlbum(
  q: string,
  artist?: string,
): Promise<UnifiedAlbum[]> {
  return defaultCatalogChain.searchAlbums(q, artist);
}

export async function searchTrack(
  q: string,
  artist?: string,
): Promise<UnifiedTrack[]> {
  return defaultCatalogChain.searchTracks(q, artist);
}

export async function getAlbumTracks(
  albumExternalId: string,
): Promise<UnifiedTrack[]> {
  return defaultCatalogChain.getAlbumTracks(albumExternalId);
}

export async function getRelatedArtists(
  name: string,
  _sid?: string,
): Promise<UnifiedArtist[]> {
  try {
    const found = await deezerSearchArtists(name, 3);
    const dzId = Number(found?.[0]?.id);
    if (Number.isFinite(dzId) && dzId > 0) {
      const rel = await deezerGetRelatedArtists(dzId, 30);
      return rel.map((a) => ({ name: a.name }));
    }
  } catch {}
  return [];
}

export async function getTopTracks(
  name: string,
  _sid?: string,
): Promise<UnifiedTrack[]> {
  try {
    const found = await deezerSearchArtists(name, 3);
    const dzId = Number(found?.[0]?.id);
    if (Number.isFinite(dzId) && dzId > 0) {
      const top = await deezerGetArtistTopTracks(dzId, 15);
      if (top.length > 0) {
        return top.map((t) => ({
          title: t.title,
          artist: t.artist || name,
          album: t.album,
          duration: t.duration || undefined,
          albumImage: t.albumImage || undefined,
        }));
      }
    }
  } catch {}
  return [];
}

export async function getExternalArtistCatalog(
  externalId: string,
  options?: { cursor?: string; bypassMemoryCache?: boolean },
): Promise<ExternalArtistCatalogPage> {
  return defaultCatalogChain.getExternalArtistCatalog(externalId, options);
}

export async function fetchFreshExternalArtistCatalog(
  externalId: string,
  cursor?: string,
): Promise<ExternalArtistCatalogPage> {
  return getExternalArtistCatalog(externalId, {
    cursor,
    bypassMemoryCache: true,
  });
}

export async function getExternalAlbumCatalog(
  externalId: string,
  options?: { bypassMemoryCache?: boolean },
): Promise<ExternalAlbumCatalog> {
  return defaultCatalogChain.getExternalAlbumCatalog(externalId, options);
}

export async function fetchFreshExternalAlbumCatalog(
  externalId: string,
): Promise<ExternalAlbumCatalog> {
  return getExternalAlbumCatalog(externalId, { bypassMemoryCache: true });
}
