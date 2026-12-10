import {
  isSpotifyRateLimited,
  spotifySearchArtist,
  spotifySearchAlbum,
  spotifySearchTrack,
  spotifyGetArtistTopTracks,
  spotifyGetRelatedArtists,
  spotifyGetAlbum,
  spotifyGetAlbumTracks,
  spotifyGetArtist,
  spotifyGetAllArtistAlbums,
} from "./spotify.js";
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

export * from "./spotify.js";
export * from "./lrclib.js";
export * from "./musicbrainz.js";
export * from "./lastfm.js";
export * from "./deezer.js";
export * from "./scrobble.js";
export * from "./acoustid.js";

export interface UnifiedArtist {
  name: string;
  externalId?: string;
  spotifyId?: string;
  lastfmName?: string;
  image?: string;
}

export interface UnifiedTrack {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  isrc?: string;
  externalId?: string;
  spotifyId?: string;
  previewUrl?: string;
  popularity?: number;
  trackNumber?: number;
  discNumber?: number;
  albumImage?: string;
}

export type ExternalAlbumType = "album" | "ep" | "single";

export interface UnifiedAlbum {
  title: string;
  artist: string;
  externalId?: string;
  spotifyId?: string;
  year?: number;
  releaseDate?: string;
  image?: string;
  trackCount?: number;
  totalTracks?: number;
  albumType?: ExternalAlbumType;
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

export async function searchArtist(q: string): Promise<UnifiedArtist[]> {
  const [sp, lf] = await Promise.allSettled([
    isSpotifyRateLimited() ? Promise.resolve([]) : spotifySearchArtist(q),
    lastfmSearchArtist(q),
  ]);
  const spotify = sp.status === "fulfilled" ? sp.value : [];
  const lastfm = lf.status === "fulfilled" ? lf.value : [];
  const map = new Map<string, UnifiedArtist>();
  for (const s of spotify) {
    setSpotifyArtistHint(s.id, s.name);
    map.set(s.name.toLowerCase(), {
      name: s.name,
      externalId: s.id,
      spotifyId: s.id,
      image: s.images?.[0]?.url,
    });
  }
  for (const l of lastfm) {
    const k = l.name.toLowerCase();
    const ex = map.get(k);
    if (ex) {
      ex.lastfmName = l.name;
      if (!ex.image && l.image) {
        const img = l.image.find((i: any) => i.size === "large");
        ex.image = img?.["#text"] || l.image[0]?.["#text"];
      }
    } else {
      const img = l.image
        ? l.image.find((i: any) => i.size === "large")?.["#text"]
        : undefined;
      map.set(k, { name: l.name, lastfmName: l.name, image: img });
    }
  }
  for (const a of map.values()) {
    if (!a.image) {
      try {
        a.image = await deezerGetArtistImage(a.name);
      } catch (e) {}
    }
  }
  if (spotify.length === 0) {
    try {
      const dz = await deezerSearchArtists(q, 10);
      for (const d of dz) {
        if (!d?.id || !d?.name) continue;
        const k = String(d.name).toLowerCase();
        const ex = map.get(k);
        const dzId = `dz:${d.id}`;
        const dzImg = d.picture_big || d.picture_medium || d.picture;
        if (ex) {
          if (!ex.externalId) ex.externalId = dzId;
          if (!ex.image && dzImg) ex.image = dzImg;
        } else {
          map.set(k, {
            name: String(d.name),
            externalId: dzId,
            image: dzImg,
          });
        }
      }
    } catch {}
  }
  return Array.from(map.values());
}

export async function searchAlbum(
  q: string,
  artist?: string,
): Promise<UnifiedAlbum[]> {
  try {
    if (isSpotifyRateLimited()) {
      throw new Error("Spotify rate limited (cooldown)");
    }
    const spotify = await spotifySearchAlbum(q, artist);
    const map = new Map<string, UnifiedAlbum>();
    for (const a of spotify) {
      if (!a.id) continue; // Descarta itens sem spotifyId
      // Descarta singles de 1 faixa da seção de Álbuns (eles pertencem à seção de Músicas)
      if (a.album_type === "single" && (a.total_tracks === 1 || !a.total_tracks)) {
        continue;
      }
      const artistName = a.artists?.[0]?.name || "";
      setSpotifyAlbumHint(a.id, a.name, artistName);
      setSpotifyArtistHint(a.artists?.[0]?.id, artistName);
      const k = `${a.name}::${artistName}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: a.name,
          artist: artistName,
          externalId: a.id,
          spotifyId: a.id,
          year: a.release_date
            ? parseInt(a.release_date.slice(0, 4), 10)
            : undefined,
          releaseDate: a.release_date || undefined,
          image: a.images?.[0]?.url,
          trackCount: a.total_tracks,
          totalTracks: a.total_tracks,
          albumType: mapExternalAlbumType(a.album_type, a.total_tracks),
        });
      }
    }
    return Array.from(map.values());
  } catch (err: any) {
    console.warn(`[searchAlbum] Erro ao buscar álbuns no Spotify, tentando Deezer:`, err.message);
    try {
      const dzQuery = artist ? `${q} ${artist}` : q;
      const dz = await deezerSearchAlbums(dzQuery, 10);
      const map = new Map<string, UnifiedAlbum>();
      for (const a of dz) {
        if (!a?.id || !a?.title) continue;
        if (a.record_type === "single" && a.nb_tracks === 1) continue;
        const artistName = String(a.artist?.name || "");
        const k = `${a.title}::${artistName}`.toLowerCase();
        if (!map.has(k)) {
          map.set(k, {
            title: String(a.title),
            artist: artistName,
            externalId: `dz:${a.id}`,
            image: a.cover_xl || a.cover_big || a.cover_medium || undefined,
            trackCount: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
            totalTracks: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
            albumType: mapExternalAlbumType(a.record_type, a.nb_tracks),
          });
        }
      }
      return Array.from(map.values());
    } catch {
      return [];
    }
  }
}

export async function searchTrack(
  q: string,
  artist?: string,
): Promise<UnifiedTrack[]> {
  try {
    if (isSpotifyRateLimited()) {
      throw new Error("Spotify rate limited (cooldown)");
    }
    const spotify = await spotifySearchTrack(q, artist);
    const map = new Map<string, UnifiedTrack>();
    for (const t of spotify) {
      if (!t.id) continue; // Descarta itens sem spotifyId
      const artistName =
        (t.artists || [])
          .map((a: any) => a.name)
          .filter(Boolean)
          .join(", ") || "";
      const k = `${t.name}::${artistName}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: t.name,
          artist: artistName,
          album: t.album?.name,
          duration: Math.round((t.duration_ms || 0) / 1000),
          isrc: t.external_ids?.isrc,
          externalId: t.id,
          spotifyId: t.id,
          previewUrl: t.preview_url,
          popularity: t.popularity,
          albumImage: t.album?.images?.[0]?.url,
        });
      }
    }
    return Array.from(map.values());
  } catch (err: any) {
    console.warn(`[searchTrack] Erro ao buscar faixas no Spotify, tentando Deezer:`, err.message);
    try {
      const dzQuery = artist ? `${q} ${artist}` : q;
      const dz = await deezerSearchTracks(dzQuery, 10);
      const map = new Map<string, UnifiedTrack>();
      for (const t of dz) {
        if (!t?.id || !t?.title) continue;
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
            albumImage:
              t.album?.cover_xl ||
              t.album?.cover_big ||
              t.album?.cover_medium ||
              undefined,
          });
        }
      }
      return Array.from(map.values());
    } catch {
      return [];
    }
  }
}

export async function getAlbumTracks(
  spotifyAlbumId: string,
): Promise<UnifiedTrack[]> {
  const tracks = await spotifyGetAlbumTracks(spotifyAlbumId);
  return tracks.map((t: any) => ({
    title: t.name,
    artist:
      (t.artists || [])
        .map((a: any) => a.name)
        .filter(Boolean)
        .join(", ") || "",
    duration: Math.round((t.duration_ms || 0) / 1000),
    isrc: t.external_ids?.isrc,
    spotifyId: t.id,
    trackNumber: t.track_number,
    discNumber: t.disc_number ?? 1,
  }));
}

export async function getRelatedArtists(
  name: string,
  _sid?: string,
): Promise<UnifiedArtist[]> {
  // Prioriza Last.fm + Deezer (sem depender do endpoint deprecado do Spotify)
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
  sid?: string,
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

  if (sid) {
    try {
      const t = await spotifyGetArtistTopTracks(sid);
      return t.map((t: any) => ({
        title: t.name,
        artist: t.artists?.[0]?.name || name,
        album: t.album?.name,
        duration: Math.round(t.duration_ms / 1000),
        isrc: t.external_ids?.isrc,
        spotifyId: t.id,
        previewUrl: t.preview_url,
        popularity: t.popularity,
      }));
    } catch (e) {}
  }
  return [];
}

export interface ExternalArtistInfo {
  externalId: string;
  spotifyId?: string;
  name: string;
  image?: string;
  genres?: string[];
}

export interface ExternalArtistAlbumItem {
  externalId: string;
  spotifyId?: string;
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

export interface ExternalAlbumInfo {
  externalId: string;
  spotifyId?: string;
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
  spotifyId?: string;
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
const spotifyArtistNameHint = new Map<string, string>();
const spotifyAlbumHint = new Map<string, { title: string; artist: string }>();

function setSpotifyArtistHint(id: string | undefined, name: string | undefined) {
  if (!id || !name || id.startsWith("dz:")) return;
  if (spotifyArtistNameHint.size >= 500) {
    const first = spotifyArtistNameHint.keys().next().value;
    if (first) spotifyArtistNameHint.delete(first);
  }
  spotifyArtistNameHint.set(id, name);
}

function setSpotifyAlbumHint(
  id: string | undefined,
  title: string | undefined,
  artist: string | undefined,
) {
  if (!id || !title || id.startsWith("dz:")) return;
  if (spotifyAlbumHint.size >= 500) {
    const first = spotifyAlbumHint.keys().next().value;
    if (first) spotifyAlbumHint.delete(first);
  }
  spotifyAlbumHint.set(id, { title, artist: artist || "" });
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

function normalizeReleaseTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function deduplicateArtistAlbums(
  items: ExternalArtistAlbumItem[],
): ExternalArtistAlbumItem[] {
  const dedup = new Map<string, ExternalArtistAlbumItem>();
  for (const item of items) {
    const key = `${normalizeReleaseTitle(item.title)}::${item.albumType}::${item.year ?? ""}`;
    const existing = dedup.get(key);
    if (!existing) {
      dedup.set(key, item);
      continue;
    }
    const existingTracks = existing.totalTracks ?? 0;
    const incomingTracks = item.totalTracks ?? 0;
    if (incomingTracks > existingTracks) {
      dedup.set(key, item);
    }
  }
  return Array.from(dedup.values()).sort((a, b) => {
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

export async function getExternalArtistCatalog(
  externalId: string,
): Promise<ExternalArtistCatalog> {
  const cacheKey = `artist:${externalId}`;
  const cached = getCachedCatalog<ExternalArtistCatalog>(cacheKey);
  if (cached) return cached;

  if (externalId.startsWith("dz:")) {
    const result = await getDeezerArtistCatalog(externalId.slice(3), externalId);
    setCachedCatalog(cacheKey, result);
    return result;
  }

  let spArtist: any;
  try {
    spArtist = await spotifyGetArtist(externalId);
  } catch (err) {
    const hintName = spotifyArtistNameHint.get(externalId);
    if (hintName) {
      const dzFound = await deezerSearchArtists(hintName, 1).catch(() => []);
      const dzId = dzFound?.[0]?.id;
      if (dzId) {
        const result = await getDeezerArtistCatalog(
          String(dzId),
          `dz:${dzId}`,
          hintName,
        );
        setCachedCatalog(cacheKey, result);
        return result;
      }
    }
    throw err;
  }
  let rawAlbums: any[] = [];
  try {
    rawAlbums = await spotifyGetAllArtistAlbums(externalId, 200);
  } catch {
    if (spArtist?.name) {
      const dzFound = await deezerSearchArtists(spArtist.name, 1).catch(() => []);
      const dzId = dzFound?.[0]?.id;
      if (dzId) {
        const dzAlbums = await deezerGetArtistAlbums(String(dzId), 100).catch(
          () => [],
        );
        rawAlbums = dzAlbums.map((a: any) => ({
          id: `dz:${a.id}`,
          _isDeezer: true,
          name: a.title,
          artists: [{ id: externalId, name: spArtist.name }],
          album_type: a.record_type,
          release_date: a.release_date,
          total_tracks: a.nb_tracks,
          images: [
            { url: a.cover_xl || a.cover_big || a.cover_medium || undefined },
          ],
        }));
      }
    }
  }

  const mappedAlbums: ExternalArtistAlbumItem[] = rawAlbums
    .filter((a: any) => a?.id && a?.name)
    .map((a: any) => {
      const releaseDate = a.release_date ? String(a.release_date) : undefined;
      const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
      const totalTracks =
        typeof a.total_tracks === "number" ? a.total_tracks : undefined;
      return {
        externalId: String(a.id),
        ...(a._isDeezer ? {} : { spotifyId: String(a.id) }),
        title: String(a.name),
        artist: a.artists?.[0]?.name || spArtist.name || "",
        artistExternalId: externalId,
        albumType: mapExternalAlbumType(a.album_type, totalTracks),
        year: Number.isFinite(year) ? year : undefined,
        releaseDate,
        image: a.images?.[0]?.url,
        totalTracks,
      };
    });

  const result: ExternalArtistCatalog = {
    artist: {
      externalId,
      spotifyId: spArtist.id || externalId,
      name: spArtist.name,
      image: spArtist.images?.[0]?.url,
      genres: Array.isArray(spArtist.genres) ? spArtist.genres : undefined,
    },
    albums: deduplicateArtistAlbums(mappedAlbums),
  };
  setCachedCatalog(cacheKey, result);
  return result;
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

export async function getExternalAlbumCatalog(
  externalId: string,
): Promise<ExternalAlbumCatalog> {
  const cacheKey = `album:${externalId}`;
  const cached = getCachedCatalog<ExternalAlbumCatalog>(cacheKey);
  if (cached) return cached;

  if (externalId.startsWith("dz:")) {
    const result = await getDeezerAlbumCatalog(externalId.slice(3), externalId);
    setCachedCatalog(cacheKey, result);
    return result;
  }

  let spAlbum: any;
  let spTracks: any[];
  try {
    [spAlbum, spTracks] = await Promise.all([
      spotifyGetAlbum(externalId),
      spotifyGetAlbumTracks(externalId),
    ]);
  } catch (err) {
    const hint = spotifyAlbumHint.get(externalId);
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
  const artistExternalId = spAlbum.artists?.[0]?.id || undefined;
  const artistName = String(spAlbum.artists?.[0]?.name || "");
  let artistImage: string | undefined;
  if (artistExternalId) {
    try {
      const spArtist = await spotifyGetArtist(artistExternalId);
      artistImage = spArtist?.images?.[0]?.url || undefined;
    } catch {}
  }
  if (!artistImage && artistName) {
    artistImage = await deezerGetArtistImage(artistName).catch(() => undefined);
  }
  const releaseDate = spAlbum?.release_date
    ? String(spAlbum.release_date)
    : undefined;
  const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
  const totalTracks =
    typeof spAlbum?.total_tracks === "number"
      ? spAlbum.total_tracks
      : spTracks.length || undefined;

  const result: ExternalAlbumCatalog = {
    album: {
      externalId,
      spotifyId: spAlbum.id || externalId,
      title: String(spAlbum.name || ""),
      artist: artistName,
      artistExternalId,
      artistImage,
      albumType: mapExternalAlbumType(spAlbum.album_type, totalTracks),
      year: Number.isFinite(year) ? year : undefined,
      releaseDate,
      image: spAlbum.images?.[0]?.url,
      totalTracks,
    },
    tracks: spTracks.map((t: any, idx: number) => ({
      externalId: String(t.id || idx),
      spotifyId: t.id ? String(t.id) : undefined,
      title: String(t.name || ""),
      artist:
        (t.artists || [])
          .map((a: any) => a.name)
          .filter(Boolean)
          .join(", ") ||
        String(spAlbum.artists?.[0]?.name || ""),
      duration: Math.round((t.duration_ms || 0) / 1000) || undefined,
      isrc: t.external_ids?.isrc || undefined,
      trackNumber: Number(t.track_number) || idx + 1,
      discNumber: Number(t.disc_number) || 1,
    })),
  };
  setCachedCatalog(cacheKey, result);
  return result;
}
