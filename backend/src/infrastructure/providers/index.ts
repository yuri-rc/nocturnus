import {
  isTidalConfigured,
  isTidalRateLimited,
  tidalSearch,
  tidalGetArtist,
  tidalGetArtistAlbumsPage,
  tidalGetAlbumWithTracks,
  type TidalSearchResult,
} from "./tidal.js";
import {
  lastfmSearchArtist,
  lastfmSearchAlbum,
  lastfmSearchTrack,
  lastfmGetSimilarArtists,
  lastfmGetTopTracks,
} from "./lastfm.js";
import { mbSearchRecording, mbGetRecordingByIsrc } from "./musicbrainz.js";
import { lrclibGetLyrics } from "./lrclib.js";
import {
  deezerGetArtistImage,
  deezerGetArtistDetail,
  deezerSearchArtists,
  deezerSearchAlbums,
  deezerSearchTracks,
  deezerGetArtistAlbums,
  deezerGetAlbumDetail,
  deezerGetTrack,
  deezerGetRelatedArtists,
  deezerGetArtistTopTracks,
} from "./deezer.js";
import { scrobbleTrack } from "./scrobble.js";
import {
  deduplicateCanonicalAlbums,
} from "../../core/services/albumDedup.js";

export * from "./tidal.js";
export * from "./lrclib.js";
export * from "./musicbrainz.js";
export * from "./lastfm.js";
export * from "./deezer.js";
export * from "./scrobble.js";
export * from "./acoustid.js";

export interface UnifiedArtist {
  name: string;
  externalId?: string;
  lastfmName?: string;
  image?: string;
  popularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
}

export interface UnifiedTrack {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  isrc?: string;
  externalId?: string;
  previewUrl?: string;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  trackNumber?: number;
  discNumber?: number;
  albumImage?: string;
}

export type ExternalAlbumType = "album" | "ep" | "single";

export interface UnifiedAlbum {
  title: string;
  artist: string;
  externalId?: string;
  year?: number;
  releaseDate?: string;
  image?: string;
  trackCount?: number;
  totalTracks?: number;
  albumType?: ExternalAlbumType;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  explicit?: boolean;
  mediaTags?: string[];
}

export function normalizeDeezerFans(nbFan?: unknown): number | undefined {
  if (nbFan === null || nbFan === undefined || nbFan === "") return undefined;
  const n = Number(nbFan);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (n === 0) return 0;
  return Math.min(1, Math.log10(n + 1) / 7);
}

export function normalizeDeezerTrackRank(rank?: unknown): number | undefined {
  if (rank === null || rank === undefined || rank === "") return undefined;
  const n = Number(rank);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(1, n / 1_000_000);
}

export function normalizeLastfmListeners(listeners?: unknown): number | undefined {
  if (listeners === null || listeners === undefined || listeners === "") {
    return undefined;
  }
  const n = Number(listeners);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (n === 0) return 0;
  return Math.min(1, Math.log10(n + 1) / 7);
}

function mapExternalAlbumType(
  raw?: string,
  totalTracks?: number,
): ExternalAlbumType {
  const v = String(raw || "").toLowerCase();
  if (v === "ep") return "ep";
  if (v === "single") {
    if (typeof totalTracks === "number" && totalTracks >= 3 && totalTracks <= 6) {
      return "ep";
    }
    return "single";
  }
  return "album";
}

const TIDAL_SEARCH_CACHE_TTL_MS = 20_000;
const tidalSearchCache = new Map<
  string,
  { expiresAt: number; promise: Promise<TidalSearchResult> }
>();

function getCachedTidalSearch(q: string): Promise<TidalSearchResult> {
  const key = q.trim().toLowerCase();
  const hit = tidalSearchCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.promise;
  }
  const promise = tidalSearch(q, "interactive").catch((err) => {
    tidalSearchCache.delete(key);
    throw err;
  });
  if (tidalSearchCache.size >= 50) {
    const first = tidalSearchCache.keys().next().value;
    if (first) tidalSearchCache.delete(first);
  }
  tidalSearchCache.set(key, {
    expiresAt: Date.now() + TIDAL_SEARCH_CACHE_TTL_MS,
    promise,
  });
  return promise;
}

function canUseTidal(): boolean {
  return isTidalConfigured() && !isTidalRateLimited();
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

export async function searchArtist(q: string): Promise<UnifiedArtist[]> {
  let primaryArtists: UnifiedArtist[] = [];

  if (canUseTidal()) {
    try {
      const td = await getCachedTidalSearch(q);
      primaryArtists = td.artists.map((a) => {
        const tdId = `td:${a.id}`;
        setTidalArtistHint(tdId, a.name);
        return {
          name: a.name,
          externalId: tdId,
          image: a.image,
          popularity: a.popularity,
          isTopHit: a.isTopHit,
          providerRank: a.providerRank,
        };
      });
    } catch (err: any) {
      console.warn(`[searchArtist] TIDAL falhou, tentando fallback:`, err?.message || err);
    }
  }

  const map = new Map<string, UnifiedArtist>();

  for (const t of primaryArtists) {
    const k = t.name.toLowerCase();
    if (!map.has(k)) {
      map.set(k, t);
    }
  }

  if (primaryArtists.length === 0) {
    try {
      const dz = await deezerSearchArtists(q, 15);
      dz.forEach((d: any, idx: number) => {
        if (!d?.id || !d?.name) return;
        const k = String(d.name).toLowerCase();
        if (map.has(k)) return;
        const dzId = `dz:${d.id}`;
        const dzImg = d.picture_big || d.picture_medium || d.picture;
        map.set(k, {
          name: String(d.name),
          externalId: dzId,
          image: dzImg,
          popularity: normalizeDeezerFans(d.nb_fan),
          providerRank: idx,
        });
      });
    } catch {}
  }

  if (map.size === 0) {
    const lastfm = await lastfmSearchArtist(q).catch(() => []);
    for (const l of lastfm) {
      const k = l.name.toLowerCase();
      if (map.has(k)) continue;
      const img = l.image
        ? l.image.find((i: any) => i.size === "large")?.["#text"]
        : undefined;
      map.set(k, {
        name: l.name,
        lastfmName: l.name,
        image: img,
        popularity: normalizeLastfmListeners(l.listeners),
      });
    }
  }

  const topArtists = Array.from(map.values()).slice(0, 5);
  await Promise.allSettled(
    topArtists.map(async (a) => {
      if (a.image) return;
      try {
        const dzImg = await fetchDeezerArtistImageWithTimeout(a.name, 1200);
        if (dzImg) a.image = dzImg;
      } catch {}
    }),
  );

  return Array.from(map.values());
}

export async function searchAlbum(
  q: string,
  artist?: string,
): Promise<UnifiedAlbum[]> {
  if (canUseTidal()) {
    try {
      const query = artist ? `${q} ${artist}` : q;
      const td = artist ? await tidalSearch(query, "interactive") : await getCachedTidalSearch(q);
      const candidates: UnifiedAlbum[] = [];
      for (const a of td.albums) {
        const albumType = mapExternalAlbumType(a.albumType, a.totalTracks);
        if (albumType === "single" && (a.totalTracks === 1 || !a.totalTracks)) {
          continue;
        }
        const tdId = `td:${a.id}`;
        setTidalAlbumHint(tdId, a.title, a.artist);
        if (a.artistId) setTidalArtistHint(`td:${a.artistId}`, a.artist);
        candidates.push({
          title: a.title,
          artist: a.artist,
          externalId: tdId,
          year: a.releaseDate ? parseInt(a.releaseDate.slice(0, 4), 10) : undefined,
          releaseDate: a.releaseDate,
          image: a.image,
          trackCount: a.totalTracks,
          totalTracks: a.totalTracks,
          albumType,
          popularity: a.popularity,
          artistPopularity: a.artistPopularity,
          isTopHit: a.isTopHit,
          providerRank: a.providerRank,
          explicit: a.explicit,
          mediaTags: a.mediaTags,
        });
      }
      return deduplicateCanonicalAlbums(candidates);
    } catch (err: any) {
      console.warn(`[searchAlbum] TIDAL falhou, tentando fallback:`, err?.message || err);
    }
  }

  try {
    const dzQuery = artist ? `${q} ${artist}` : q;
    const dz = await deezerSearchAlbums(dzQuery, 15);
    const candidates: UnifiedAlbum[] = [];
    dz.forEach((a: any, idx: number) => {
      if (!a?.id || !a?.title) return;
      if (a.record_type === "single" && a.nb_tracks === 1) return;
      const artistName = String(a.artist?.name || "");
      candidates.push({
        title: String(a.title),
        artist: artistName,
        externalId: `dz:${a.id}`,
        image: a.cover_xl || a.cover_big || a.cover_medium || undefined,
        trackCount: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
        totalTracks: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
        albumType: mapExternalAlbumType(a.record_type, a.nb_tracks),
        providerRank: idx,
        explicit: typeof a.explicit_lyrics === "boolean" ? a.explicit_lyrics : undefined,
      });
    });
    return deduplicateCanonicalAlbums(candidates);
  } catch {
    return [];
  }
}

export async function searchTrack(
  q: string,
  artist?: string,
): Promise<UnifiedTrack[]> {
  if (canUseTidal()) {
    try {
      const query = artist ? `${q} ${artist}` : q;
      const td = artist ? await tidalSearch(query, "interactive") : await getCachedTidalSearch(q);
      const map = new Map<string, UnifiedTrack>();
      for (const t of td.tracks) {
        const k = `${t.title}::${t.artist}`.toLowerCase();
        if (!map.has(k)) {
          map.set(k, {
            title: t.title,
            artist: t.artist,
            album: t.album,
            duration: t.duration,
            isrc: t.isrc,
            externalId: `td:${t.id}`,
            popularity: t.popularity,
            artistPopularity: t.artistPopularity,
            isTopHit: t.isTopHit,
            providerRank: t.providerRank,
            albumImage: t.albumImage,
            trackNumber: t.trackNumber,
            discNumber: t.discNumber,
          });
        }
      }
      return Array.from(map.values());
    } catch (err: any) {
      console.warn(`[searchTrack] TIDAL falhou, tentando fallback:`, err?.message || err);
    }
  }

  try {
    const dzQuery = artist ? `${q} ${artist}` : q;
    const dz = await deezerSearchTracks(dzQuery, 15);
    const map = new Map<string, UnifiedTrack>();
    dz.forEach((t: any, idx: number) => {
      if (!t?.id || !t?.title) return;
      const artistName = String(t.artist?.name || "");
      const k = `${t.title}::${artistName}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: String(t.title),
          artist: artistName,
          album: t.album?.title ? String(t.album.title) : undefined,
          duration: Number(t.duration) || undefined,
          externalId: `dz:${t.id}`,
          previewUrl: t.preview ? String(t.preview) : undefined,
          popularity: normalizeDeezerTrackRank(t.rank),
          providerRank: idx,
          albumImage:
            t.album?.cover_xl ||
            t.album?.cover_big ||
            t.album?.cover_medium ||
            undefined,
        });
      }
    });
    return Array.from(map.values());
  } catch {
    return [];
  }
}

export async function getAlbumTracks(
  albumExternalId: string,
): Promise<UnifiedTrack[]> {
  const cat = await getExternalAlbumCatalog(albumExternalId);
  return cat.tracks.map((t) => ({
    title: t.title,
    artist: t.artist,
    duration: t.duration,
    isrc: t.isrc,
    externalId: t.externalId,
    trackNumber: t.trackNumber,
    discNumber: t.discNumber ?? 1,
  }));
}

export async function getRelatedArtists(
  name: string,
  _sid?: string,
): Promise<UnifiedArtist[]> {
  try {
    const lf = await lastfmGetSimilarArtists(name, 30);
    if (lf.length > 0) {
      return lf.map((a) => ({ name: a.name, lastfmName: a.name }));
    }
  } catch {}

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

  try {
    const lf = await lastfmGetTopTracks(name, 15);
    if (lf.length > 0) {
      return lf.map((t) => ({
        title: t.title,
        artist: t.artist || name,
        duration: t.duration,
      }));
    }
  } catch {}

  return [];
}

export interface ExternalArtistInfo {
  externalId: string;
  name: string;
  image?: string;
  genres?: string[];
}

export interface ExternalArtistAlbumItem {
  externalId: string;
  title: string;
  artist: string;
  artistExternalId?: string;
  albumType: ExternalAlbumType;
  year?: number;
  releaseDate?: string;
  image?: string;
  totalTracks?: number;
}

export interface ExternalArtistCatalog {
  artist: ExternalArtistInfo;
  albums: ExternalArtistAlbumItem[];
}

export interface ExternalArtistCatalogPage extends ExternalArtistCatalog {
  nextCursor?: string | null;
  hasMore: boolean;
}

export interface ExternalAlbumInfo {
  externalId: string;
  title: string;
  artist: string;
  artistExternalId?: string;
  artistImage?: string;
  albumType: ExternalAlbumType;
  year?: number;
  releaseDate?: string;
  image?: string;
  totalTracks?: number;
}

export interface ExternalAlbumTrackItem {
  externalId: string;
  title: string;
  artist: string;
  duration?: number;
  isrc?: string;
  trackNumber?: number;
  discNumber?: number;
}

export interface ExternalAlbumCatalog {
  album: ExternalAlbumInfo;
  tracks: ExternalAlbumTrackItem[];
}

const EXTERNAL_CATALOG_TTL_MS = 5 * 60 * 1000;
const EXTERNAL_CATALOG_MAX_ENTRIES = 100;
const externalCatalogCache = new Map<
  string,
  { expiresAt: number; value: unknown }
>();
const tidalArtistNameHint = new Map<string, string>();
const tidalAlbumHint = new Map<string, { title: string; artist: string }>();
const tidalArtistInfoCache = new Map<string, ExternalArtistInfo>();

function setTidalArtistHint(id: string | undefined, name: string | undefined) {
  if (!id || !name) return;
  if (tidalArtistNameHint.size >= 500) {
    const first = tidalArtistNameHint.keys().next().value;
    if (first) tidalArtistNameHint.delete(first);
  }
  tidalArtistNameHint.set(id, name);
}

function setTidalAlbumHint(
  id: string | undefined,
  title: string | undefined,
  artist: string | undefined,
) {
  if (!id || !title) return;
  if (tidalAlbumHint.size >= 500) {
    const first = tidalAlbumHint.keys().next().value;
    if (first) tidalAlbumHint.delete(first);
  }
  tidalAlbumHint.set(id, { title, artist: artist || "" });
}

function getCachedCatalog<T>(key: string): T | undefined {
  const hit = externalCatalogCache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    externalCatalogCache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function setCachedCatalog(key: string, value: unknown): void {
  if (externalCatalogCache.has(key)) {
    externalCatalogCache.delete(key);
  } else if (externalCatalogCache.size >= EXTERNAL_CATALOG_MAX_ENTRIES) {
    const oldestKey = externalCatalogCache.keys().next().value;
    if (oldestKey) externalCatalogCache.delete(oldestKey);
  }
  externalCatalogCache.set(key, {
    expiresAt: Date.now() + EXTERNAL_CATALOG_TTL_MS,
    value,
  });
}

function deduplicateArtistAlbums(
  items: ExternalArtistAlbumItem[],
): ExternalArtistAlbumItem[] {
  return deduplicateCanonicalAlbums(items).sort((a, b) => {
    const da = a.releaseDate || (a.year ? `${a.year}-00-00` : "");
    const db = b.releaseDate || (b.year ? `${b.year}-00-00` : "");
    return db.localeCompare(da);
  });
}

async function getDeezerArtistCatalog(
  dzId: string,
  originalExternalId: string,
  fallbackName?: string,
): Promise<ExternalArtistCatalog> {
  const [dzArtist, rawAlbums] = await Promise.all([
    deezerGetArtistDetail(dzId).catch(() => null),
    deezerGetArtistAlbums(dzId, 100),
  ]);
  const artistName = String(
    dzArtist?.name || rawAlbums[0]?.artist?.name || fallbackName || "",
  );
  const artistImage =
    dzArtist?.picture_xl ||
    dzArtist?.picture_big ||
    dzArtist?.picture_medium ||
    (artistName
      ? await deezerGetArtistImage(artistName).catch(() => undefined)
      : undefined);
  const albums: ExternalArtistAlbumItem[] = rawAlbums
    .filter((a: any) => a?.id && a?.title)
    .map((a: any) => {
      const releaseDate = a.release_date ? String(a.release_date) : undefined;
      const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
      const totalTracks =
        typeof a.nb_tracks === "number" ? a.nb_tracks : undefined;
      return {
        externalId: `dz:${a.id}`,
        title: String(a.title),
        artist: artistName,
        artistExternalId: `dz:${dzId}`,
        albumType: mapExternalAlbumType(a.record_type, totalTracks),
        year: Number.isFinite(year) ? year : undefined,
        releaseDate,
        image: a.cover_xl || a.cover_big || a.cover_medium || undefined,
        totalTracks,
      };
    });
  const result: ExternalArtistCatalog = {
    artist: {
      externalId: originalExternalId,
      name: artistName || `Artista ${dzId}`,
      image: artistImage,
    },
    albums: deduplicateArtistAlbums(albums),
  };
  return result;
}

async function getTidalArtistCatalogPage(
  tdId: string,
  originalExternalId: string,
  cursor?: string,
): Promise<ExternalArtistCatalogPage> {
  let artistInfo = tidalArtistInfoCache.get(originalExternalId);
  const pagePromise = tidalGetArtistAlbumsPage(
    tdId,
    cursor,
    "interactive",
    artistInfo?.name || tidalArtistNameHint.get(originalExternalId) || "",
  );

  if (!artistInfo || !cursor) {
    const [tdArtist, page] = await Promise.all([
      tidalGetArtist(tdId, "interactive"),
      pagePromise,
    ]);
    const dzImage = await fetchDeezerArtistImageWithTimeout(tdArtist.name, 1500);
    artistInfo = {
      externalId: originalExternalId,
      name: tdArtist.name,
      image: dzImage || tdArtist.image,
    };
    if (tidalArtistInfoCache.size >= 200) {
      const first = tidalArtistInfoCache.keys().next().value;
      if (first) tidalArtistInfoCache.delete(first);
    }
    tidalArtistInfoCache.set(originalExternalId, artistInfo);
    setTidalArtistHint(originalExternalId, tdArtist.name);

    const mapped: ExternalArtistAlbumItem[] = page.albums.map((a) => {
      const tdAlbId = `td:${a.id}`;
      setTidalAlbumHint(tdAlbId, a.title, a.artist || artistInfo!.name);
      return {
        externalId: tdAlbId,
        title: a.title,
        artist: a.artist || artistInfo!.name,
        artistExternalId: originalExternalId,
        albumType: mapExternalAlbumType(a.albumType, a.totalTracks),
        year: a.releaseDate ? parseInt(a.releaseDate.slice(0, 4), 10) : undefined,
        releaseDate: a.releaseDate,
        image: a.image,
        totalTracks: a.totalTracks,
      };
    });

    return {
      artist: artistInfo,
      albums: deduplicateArtistAlbums(mapped),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  const page = await pagePromise;
  const mapped: ExternalArtistAlbumItem[] = page.albums.map((a) => {
    const tdAlbId = `td:${a.id}`;
    setTidalAlbumHint(tdAlbId, a.title, a.artist || artistInfo!.name);
    return {
      externalId: tdAlbId,
      title: a.title,
      artist: a.artist || artistInfo!.name,
      artistExternalId: originalExternalId,
      albumType: mapExternalAlbumType(a.albumType, a.totalTracks),
      year: a.releaseDate ? parseInt(a.releaseDate.slice(0, 4), 10) : undefined,
      releaseDate: a.releaseDate,
      image: a.image,
      totalTracks: a.totalTracks,
    };
  });

  return {
    artist: artistInfo,
    albums: deduplicateArtistAlbums(mapped),
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  };
}

export async function getExternalArtistCatalog(
  externalId: string,
  options?: { cursor?: string; bypassMemoryCache?: boolean },
): Promise<ExternalArtistCatalogPage> {
  const cursor = options?.cursor?.trim() || undefined;
  const cacheKey = `artist:${externalId}:${cursor || "first"}`;
  if (!options?.bypassMemoryCache) {
    const cached = getCachedCatalog<ExternalArtistCatalogPage>(cacheKey);
    if (cached) return cached;
  }

  if (externalId.startsWith("td:")) {
    try {
      const result = await getTidalArtistCatalogPage(
        externalId.slice(3),
        externalId,
        cursor,
      );
      setCachedCatalog(cacheKey, result);
      return result;
    } catch (err) {
      const hintName =
        tidalArtistInfoCache.get(externalId)?.name ||
        tidalArtistNameHint.get(externalId);
      if (hintName && !cursor) {
        const dzFound = await deezerSearchArtists(hintName, 1).catch(() => []);
        const dzId = dzFound?.[0]?.id;
        if (dzId) {
          const dzResult = await getDeezerArtistCatalog(
            String(dzId),
            `dz:${dzId}`,
            hintName,
          );
          const page: ExternalArtistCatalogPage = {
            ...dzResult,
            nextCursor: null,
            hasMore: false,
          };
          setCachedCatalog(cacheKey, page);
          return page;
        }
      }
      throw err;
    }
  }

  const dzId = externalId.startsWith("dz:") ? externalId.slice(3) : externalId;
  const dzResult = await getDeezerArtistCatalog(dzId, externalId);
  const page: ExternalArtistCatalogPage = {
    ...dzResult,
    nextCursor: null,
    hasMore: false,
  };
  setCachedCatalog(cacheKey, page);
  return page;
}

async function enrichDeezerTracksIsrc(rawTracks: any[]): Promise<any[]> {
  const missing = rawTracks.filter((t: any) => !t?.isrc && t?.id);
  if (missing.length === 0) return rawTracks;

  const enrichedById = new Map<string, any>();
  const batchSize = 5;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const details = await Promise.all(
      batch.map((t: any) =>
        deezerGetTrack(String(t.id)).catch(() => null),
      ),
    );
    for (const detail of details) {
      if (detail?.id) enrichedById.set(String(detail.id), detail);
    }
  }

  return rawTracks.map((t: any) => {
    const detail = t?.id ? enrichedById.get(String(t.id)) : null;
    if (!detail) return t;
    return {
      ...t,
      isrc: detail.isrc || t.isrc,
      track_position: detail.track_position ?? t.track_position,
      disk_number: detail.disk_number ?? t.disk_number,
    };
  });
}

async function getDeezerAlbumCatalog(
  dzId: string,
  originalExternalId: string,
): Promise<ExternalAlbumCatalog> {
  const dzAlbum = await deezerGetAlbumDetail(dzId);
  const releaseDate = dzAlbum?.release_date
    ? String(dzAlbum.release_date)
    : undefined;
  const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
  const baseTracks = Array.isArray(dzAlbum?.tracks?.data)
    ? dzAlbum.tracks.data
    : [];
  const rawTracks = await enrichDeezerTracksIsrc(baseTracks);
  const totalTracks =
    typeof dzAlbum?.nb_tracks === "number"
      ? dzAlbum.nb_tracks
      : rawTracks.length || undefined;

  return {
    album: {
      externalId: originalExternalId,
      title: String(dzAlbum?.title || ""),
      artist: String(dzAlbum?.artist?.name || ""),
      artistExternalId: dzAlbum?.artist?.id
        ? `dz:${dzAlbum.artist.id}`
        : undefined,
      artistImage:
        dzAlbum?.artist?.picture_big ||
        dzAlbum?.artist?.picture_medium ||
        dzAlbum?.artist?.picture ||
        undefined,
      albumType: mapExternalAlbumType(dzAlbum?.record_type, totalTracks),
      year: Number.isFinite(year) ? year : undefined,
      releaseDate,
      image:
        dzAlbum?.cover_xl ||
        dzAlbum?.cover_big ||
        dzAlbum?.cover_medium ||
        undefined,
      totalTracks,
    },
    tracks: rawTracks.map((t: any, idx: number) => ({
      externalId: `dz:${t.id || idx}`,
      title: String(t.title || ""),
      artist: String(t.artist?.name || dzAlbum?.artist?.name || ""),
      duration: Number(t.duration) || undefined,
      isrc: t.isrc || undefined,
      trackNumber: Number(t.track_position) || idx + 1,
      discNumber: Number(t.disk_number) || 1,
    })),
  };
}

async function getTidalAlbumCatalog(
  tdId: string,
  originalExternalId: string,
): Promise<ExternalAlbumCatalog> {
  const { album, tracks } = await tidalGetAlbumWithTracks(tdId, "interactive");
  const releaseDate = album.releaseDate || undefined;
  const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
  const totalTracks = album.totalTracks ?? (tracks.length || undefined);

  return {
    album: {
      externalId: originalExternalId,
      title: album.title,
      artist: album.artist,
      artistExternalId: album.artistId ? `td:${album.artistId}` : undefined,
      artistImage: album.artistImage,
      albumType: mapExternalAlbumType(album.albumType, totalTracks),
      year: Number.isFinite(year) ? year : undefined,
      releaseDate,
      image: album.image,
      totalTracks,
    },
    tracks: tracks.map((t, idx) => ({
      externalId: `td:${t.id || idx}`,
      title: t.title,
      artist: t.artist || album.artist,
      duration: t.duration,
      isrc: t.isrc,
      trackNumber: t.trackNumber || idx + 1,
      discNumber: t.discNumber || 1,
    })),
  };
}

export async function fetchFreshExternalArtistCatalog(
  externalId: string,
  cursor?: string,
): Promise<ExternalArtistCatalogPage> {
  return getExternalArtistCatalog(externalId, { cursor, bypassMemoryCache: true });
}

export async function getExternalAlbumCatalog(
  externalId: string,
  options?: { bypassMemoryCache?: boolean },
): Promise<ExternalAlbumCatalog> {
  const cacheKey = `album:${externalId}`;
  if (!options?.bypassMemoryCache) {
    const cached = getCachedCatalog<ExternalAlbumCatalog>(cacheKey);
    if (cached) return cached;
  }

  if (externalId.startsWith("td:")) {
    try {
      const result = await getTidalAlbumCatalog(externalId.slice(3), externalId);
      setCachedCatalog(cacheKey, result);
      return result;
    } catch (err) {
      const hint = tidalAlbumHint.get(externalId);
      if (hint) {
        const dzQuery = `${hint.title} ${hint.artist}`.trim();
        const dzFound = await deezerSearchAlbums(dzQuery, 5).catch(() => []);
        const dzId = dzFound?.[0]?.id;
        if (dzId) {
          const result = await getDeezerAlbumCatalog(String(dzId), `dz:${dzId}`);
          setCachedCatalog(cacheKey, result);
          return result;
        }
      }
      throw err;
    }
  }

  const dzId = externalId.startsWith("dz:") ? externalId.slice(3) : externalId;
  const result = await getDeezerAlbumCatalog(dzId, externalId);
  setCachedCatalog(cacheKey, result);
  return result;
}

export async function fetchFreshExternalAlbumCatalog(
  externalId: string,
): Promise<ExternalAlbumCatalog> {
  return getExternalAlbumCatalog(externalId, { bypassMemoryCache: true });
}
