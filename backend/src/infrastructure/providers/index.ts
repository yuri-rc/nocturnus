import {
  spotifySearchArtist,
  spotifySearchAlbum,
  spotifySearchTrack,
  spotifyGetArtistTopTracks,
  spotifyGetRelatedArtists,
  spotifyGetAlbum,
  spotifyGetAlbumTracks,
  spotifyGetArtist,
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
  deezerSearchArtists,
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
  spotifyId?: string;
  previewUrl?: string;
  popularity?: number;
  trackNumber?: number;
  discNumber?: number;
  albumImage?: string;
}

export interface UnifiedAlbum {
  title: string;
  artist: string;
  spotifyId?: string;
  year?: number;
  image?: string;
  trackCount?: number;
}

export async function searchArtist(q: string): Promise<UnifiedArtist[]> {
  const [sp, lf] = await Promise.allSettled([
    spotifySearchArtist(q),
    lastfmSearchArtist(q),
  ]);
  const spotify = sp.status === "fulfilled" ? sp.value : [];
  const lastfm = lf.status === "fulfilled" ? lf.value : [];
  const map = new Map<string, UnifiedArtist>();
  for (const s of spotify) {
    map.set(s.name.toLowerCase(), {
      name: s.name,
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
  return Array.from(map.values()).slice(0, 10);
}

export async function searchAlbum(
  q: string,
  artist?: string,
): Promise<UnifiedAlbum[]> {
  try {
    const spotify = await spotifySearchAlbum(q, artist);
    const map = new Map<string, UnifiedAlbum>();
    for (const a of spotify) {
      if (!a.id) continue; // Descarta itens sem spotifyId
      // Descarta singles de 1 faixa da seção de Álbuns (eles pertencem à seção de Músicas)
      if (a.album_type === "single" && (a.total_tracks === 1 || !a.total_tracks)) {
        continue;
      }
      const artistName = a.artists?.[0]?.name || "";
      const k = `${a.name}::${artistName}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: a.name,
          artist: artistName,
          spotifyId: a.id,
          year: a.release_date
            ? parseInt(a.release_date.slice(0, 4), 10)
            : undefined,
          image: a.images?.[0]?.url,
          trackCount: a.total_tracks,
        });
      }
    }
    return Array.from(map.values()).slice(0, 10);
  } catch (err: any) {
    console.warn(`[searchAlbum] Erro ao buscar álbuns no Spotify:`, err.message);
    return [];
  }
}

export async function searchTrack(
  q: string,
  artist?: string,
): Promise<UnifiedTrack[]> {
  try {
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
          spotifyId: t.id,
          previewUrl: t.preview_url,
          popularity: t.popularity,
          albumImage: t.album?.images?.[0]?.url,
        });
      }
    }
    return Array.from(map.values()).slice(0, 10);
  } catch (err: any) {
    console.warn(`[searchTrack] Erro ao buscar faixas no Spotify:`, err.message);
    return [];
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
