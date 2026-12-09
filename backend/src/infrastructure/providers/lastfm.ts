import { config } from "../../config/index.js";

const KEY = config.lastfmApiKey;
const BASE = "https://ws.audioscrobbler.com/2.0/";

async function call(params: Record<string, string>): Promise<any> {
  const qs = new URLSearchParams({ ...params, api_key: KEY, format: "json" });
  const res = await fetch(`${BASE}?${qs}`);
  if (!res.ok) throw new Error(`Last.fm error: ${res.status}`);
  return res.json();
}

export async function lastfmSearchArtist(name: string): Promise<any[]> {
  return (
    (await call({ method: "artist.search", artist: name, limit: "5" })).results
      ?.artistmatches?.artist || []
  );
}

export async function lastfmSearchAlbum(name: string): Promise<any[]> {
  return (
    (await call({ method: "album.search", album: name, limit: "10" })).results
      ?.albummatches?.album || []
  );
}

export async function lastfmSearchTrack(name: string): Promise<any[]> {
  return (
    (await call({ method: "track.search", track: name, limit: "10" })).results
      ?.trackmatches?.track || []
  );
}

export async function lastfmGetSimilarArtists(
  name: string,
  limit = 40,
): Promise<Array<{ name: string; match: number; mbid: string | null }>> {
  const raw =
    (
      await call({
        method: "artist.getSimilar",
        artist: name,
        limit: String(limit),
      })
    ).similarartists?.artist || [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((a: any) => a?.name)
    .map((a: any) => ({
      name: String(a.name),
      match: Number.parseFloat(String(a.match ?? "0")) || 0,
      mbid: a.mbid ? String(a.mbid).trim() || null : null,
    }));
}

export async function lastfmGetTopTracks(
  artist: string,
  limit = 15,
): Promise<Array<{ title: string; artist: string; mbid: string | null; duration?: number }>> {
  const raw =
    (
      await call({
        method: "artist.getTopTracks",
        artist,
        limit: String(limit),
      })
    ).toptracks?.track || [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((t: any) => t?.name)
    .map((t: any) => ({
      title: String(t.name),
      artist: String(t.artist?.name || artist),
      mbid: t.mbid ? String(t.mbid).trim() || null : null,
      duration: Number.parseInt(String(t.duration ?? "0"), 10) || undefined,
    }));
}
