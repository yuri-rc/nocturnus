const BASE = "https://musicbrainz.org/ws/2";
const HEADERS = {
  "User-Agent": "MusicStreamingApp/1.0",
  Accept: "application/json",
};

export async function mbSearchRecording(q: string): Promise<any[]> {
  const res = await fetch(
    `${BASE}/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=5`,
    {
      headers: HEADERS,
    },
  );
  return ((await res.json()) as any).recordings || [];
}

export async function mbGetRecordingByIsrc(isrc: string): Promise<any | null> {
  const res = await fetch(
    `${BASE}/recording/?isrc=${encodeURIComponent(isrc)}&fmt=json&limit=1`,
    {
      headers: HEADERS,
    },
  );
  if (!res.ok) return null;
  return ((await res.json()) as any).recordings?.[0] || null;
}
