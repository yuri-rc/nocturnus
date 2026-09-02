const BASE = "https://lrclib.net/api";

export async function lrclibGetLyrics(
  track: string,
  artist: string,
  album?: string,
  duration?: number,
): Promise<{ plain: string | null; synced: string | null; isSynced: boolean }> {
  const params = new URLSearchParams({
    track_name: track,
    artist_name: artist,
  });
  if (album) params.set("album_name", album);
  if (duration) params.set("duration", String(duration));
  const res = await fetch(`${BASE}/get?${params}`, {
    headers: { "Lrclib-Client": "MusicStreamingApp/1.0" },
  });
  if (res.status === 404) return { plain: null, synced: null, isSynced: false };
  if (!res.ok) throw new Error(`LRCLIB error: ${res.status}`);
  const data = (await res.json()) as any;
  return {
    plain: data.plainLyrics || null,
    synced: data.syncedLyrics || null,
    isSynced: !!data.syncedLyrics,
  };
}
