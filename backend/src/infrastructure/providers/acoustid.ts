import { config } from "../../config/index.js";

const BASE = "https://api.acoustid.org/v2/lookup";

export interface AcoustIdRecordingCandidate {
  id: string;
  title?: string;
  artists: string[];
}

export interface AcoustIdLookupCandidate {
  score: number;
  duration?: number;
  recordings: AcoustIdRecordingCandidate[];
}

export async function lookupAcoustIdCandidates(
  fingerprint: string,
  duration: number,
  timeoutMs = 8000,
): Promise<AcoustIdLookupCandidate[]> {
  const apiKey = config.acoustidApiKey?.trim();
  if (!apiKey || !fingerprint?.trim() || !Number.isFinite(duration)) {
    return [];
  }

  const params = new URLSearchParams({
    client: apiKey,
    duration: String(Math.round(duration)),
    fingerprint,
    meta: "recordings",
    format: "json",
  });

  const res = await fetch(`${BASE}?${params}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`AcoustID error: ${res.status}`);

  const data = (await res.json()) as any;
  if (data.status !== "ok" || !Array.isArray(data.results)) {
    return [];
  }

  const candidates: AcoustIdLookupCandidate[] = [];
  for (const result of data.results) {
    const score = typeof result?.score === "number" ? result.score : 0;
    const recordings: AcoustIdRecordingCandidate[] = [];

    if (Array.isArray(result?.recordings)) {
      for (const rec of result.recordings) {
        if (!rec?.id) continue;
        const artists = Array.isArray(rec.artists)
          ? rec.artists
              .map((a: any) => (typeof a?.name === "string" ? a.name.trim() : ""))
              .filter(Boolean)
          : [];
        recordings.push({
          id: String(rec.id),
          title: typeof rec.title === "string" ? rec.title.trim() : undefined,
          artists,
        });
      }
    }

    if (recordings.length > 0) {
      candidates.push({
        score,
        duration: typeof result?.duration === "number" ? result.duration : undefined,
        recordings,
      });
    }
  }

  return candidates;
}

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
  const candidates = await lookupAcoustIdCandidates(fingerprint, duration);
  if (!candidates.length) return { matched: false };

  const best = candidates[0];
  const rec = best.recordings[0];
  if (!rec) return { matched: false };

  return {
    matched: true,
    recordingId: rec.id,
    title: rec.title,
    artist: rec.artists[0],
    duration: best.duration,
    score: best.score,
  };
}
