import { config } from "../../config/index.js";

const KEY = config.lastfmApiKey;
const BASE = "https://ws.audioscrobbler.com/2.0/";

export async function scrobbleTrack(
  artist: string,
  track: string,
  album: string,
  timestamp: number,
  sk?: string,
): Promise<void> {
  if (!KEY) return;
  const params = new URLSearchParams({
    method: "track.scrobble",
    api_key: KEY,
    artist,
    track,
    album,
    timestamp: String(timestamp),
    format: "json",
  });
  if (sk) params.set("sk", sk);
  try {
    const res = await fetch(BASE, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });
    if (res.ok) console.log(`[scrobble] ${artist} - ${track}`);
  } catch (e: any) {
    console.warn("[scrobble] Failed:", e.message);
  }
}
