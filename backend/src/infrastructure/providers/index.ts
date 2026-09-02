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
import { deezerGetArtistImage } from "./deezer.js";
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
  const [sp, lf] = await Promise.allSettled([
    spotifySearchAlbum(q, artist),
    lastfmSearchAlbum(q),
  ]);
  const spotify = sp.status === "fulfilled" ? sp.value : [];
  const lastfm = lf.status === "fulfilled" ? lf.value : [];
  const map = new Map<string, UnifiedAlbum>();
  for (const a of spotify) {
    const artistName = a.artists?.[0]?.name || "";
    map.set(`${a.name}::${artistName}`.toLowerCase(), {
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
  for (const a of lastfm) {
    const k = `${a.name}::${a.artist}`.toLowerCase();
    if (!map.has(k)) {
      map.set(k, {
        title: a.name,
        artist: a.artist,
        image: a.image?.find((i: any) => i.size === "large")?.["#text"],
      });
    }
  }
  return Array.from(map.values()).slice(0, 10);
}

export async function searchTrack(
  q: string,
  artist?: string,
): Promise<UnifiedTrack[]> {
  const [sp, lf] = await Promise.allSettled([
    spotifySearchTrack(q, artist),
    lastfmSearchTrack(q),
  ]);
  const spotify = sp.status === "fulfilled" ? sp.value : [];
  const lastfm = lf.status === "fulfilled" ? lf.value : [];
  const map = new Map<string, UnifiedTrack>();
  for (const t of spotify) {
    const artistName = t.artists?.[0]?.name || "";
    map.set(`${t.name}::${artistName}`.toLowerCase(), {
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
  for (const t of lastfm) {
    const k = `${t.name}::${t.artist}`.toLowerCase();
    if (!map.has(k)) {
      map.set(k, {
        title: t.name,
        artist: t.artist,
        duration: parseInt(t.duration, 10) || undefined,
      });
    }
  }
  return Array.from(map.values()).slice(0, 10);
}

export async function getAlbumTracks(
  spotifyAlbumId: string,
): Promise<UnifiedTrack[]> {
  const tracks = await spotifyGetAlbumTracks(spotifyAlbumId);
  return tracks.map((t: any) => ({
    title: t.name,
    artist: t.artists?.[0]?.name || "",
    duration: Math.round((t.duration_ms || 0) / 1000),
    isrc: t.external_ids?.isrc,
    spotifyId: t.id,
    trackNumber: t.track_number,
  }));
}

export async function getRelatedArtists(
  name: string,
  sid?: string,
): Promise<UnifiedArtist[]> {
  if (sid) {
    try {
      const r = await spotifyGetRelatedArtists(sid);
      return r.map((a: any) => ({
        name: a.name,
        spotifyId: a.id,
        image: a.images?.[0]?.url,
      }));
    } catch (e) {}
  }
  const lf = await lastfmGetSimilarArtists(name);
  return lf.map((a: any) => ({ name: a.name, lastfmName: a.name }));
}

export async function getTopTracks(
  name: string,
  sid?: string,
): Promise<UnifiedTrack[]> {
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
  const lf = await lastfmGetTopTracks(name);
  return lf.map((t: any) => ({
    title: t.name,
    artist: name,
    duration: parseInt(t.duration, 10) || undefined,
  }));
}
