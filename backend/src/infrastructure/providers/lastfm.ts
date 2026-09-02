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

export async function lastfmGetSimilarArtists(name: string): Promise<any[]> {
  return (
    (await call({ method: "artist.getSimilar", artist: name, limit: "10" }))
      .similarartists?.artist || []
  );
}

export async function lastfmGetTopTracks(artist: string): Promise<any[]> {
  return (
    (await call({ method: "artist.getTopTracks", artist, limit: "5" }))
      .toptracks?.track || []
  );
}
