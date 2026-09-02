import { config } from "../../config/index.js";

const ACOUSTID_API_KEY = config.acoustidApiKey;
const BASE = "https://api.acoustid.org/v2/lookup";

export async function lookupAcoustId(
  fingerprint: string,
  duration: number,
): Promise<{
  matched: boolean;
  recordingId?: string;
  title?: string;
  artist?: string;
  duration?: number;
  score?: number;
}> {
  const params = new URLSearchParams({
    client: ACOUSTID_API_KEY,
    duration: String(Math.round(duration)),
    fingerprint,
    meta: "recordings",
    format: "json",
  });
  const res = await fetch(`${BASE}?${params}`);
  if (!res.ok) throw new Error(`AcoustID error: ${res.status}`);
  const data = (await res.json()) as any;
  if (data.status !== "ok" || !data.results?.length) return { matched: false };
  const best = data.results[0];
  const rec = best.recordings?.[0];
  if (!rec) return { matched: false };
  return {
    matched: true,
    recordingId: rec.id,
    title: rec.title,
    artist: rec.artists?.[0]?.name,
    duration: best.duration,
    score: best.score,
  };
}
