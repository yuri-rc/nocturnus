import { config } from "../../config/index.js";
import { createRateLimiter } from "../../core/services/asyncLimiter.js";

const BASE = "https://musicbrainz.org/ws/2";
const HEADERS = {
  "User-Agent": "Nocturnus/1.5 (+https://github.com/yuri-rc/nocturnus)",
  Accept: "application/json",
};

const mbRateLimiter = createRateLimiter(config.musicbrainzMinIntervalMs);

export async function mbSearchRecording(q: string): Promise<any[]> {
  const res = await mbRateLimiter.schedule(() =>
    fetch(
      `${BASE}/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=5`,
      {
        headers: HEADERS,
      },
    ),
  );
  return ((await res.json()) as any).recordings || [];
}

export async function mbGetRecordingByIsrc(isrc: string): Promise<any | null> {
  const res = await mbRateLimiter.schedule(() =>
    fetch(
      `${BASE}/recording/?isrc=${encodeURIComponent(isrc)}&fmt=json&limit=1`,
      {
        headers: HEADERS,
      },
    ),
  );
  if (!res.ok) return null;
  return ((await res.json()) as any).recordings?.[0] || null;
}

export interface MbIsrcMetadata {
  recordingIds: string[];
  titles: string[];
}

export async function mbLookupIsrcMetadata(
  isrc: string,
  timeoutMs = 3500,
): Promise<MbIsrcMetadata> {
  const cleanIsrc = isrc?.trim();
  if (!cleanIsrc) {
    return { recordingIds: [], titles: [] };
  }

  try {
    const res = await mbRateLimiter.schedule(() =>
      fetch(
        `${BASE}/recording/?isrc=${encodeURIComponent(cleanIsrc)}&inc=aliases&fmt=json&limit=5`,
        {
          headers: HEADERS,
          signal: AbortSignal.timeout(timeoutMs),
        },
      ),
    );
    if (!res.ok) {
      return { recordingIds: [], titles: [] };
    }

    const data = (await res.json()) as any;
    const recordings = Array.isArray(data?.recordings) ? data.recordings : [];
    const recordingIds = new Set<string>();
    const titles = new Set<string>();

    for (const rec of recordings) {
      if (typeof rec?.id === "string" && rec.id.trim()) {
        recordingIds.add(rec.id.trim());
      }
      if (typeof rec?.title === "string" && rec.title.trim()) {
        titles.add(rec.title.trim());
      }
      if (Array.isArray(rec?.aliases)) {
        for (const alias of rec.aliases) {
          if (typeof alias?.name === "string" && alias.name.trim()) {
            titles.add(alias.name.trim());
          }
        }
      }
    }

    return {
      recordingIds: Array.from(recordingIds),
      titles: Array.from(titles),
    };
  } catch {
    return { recordingIds: [], titles: [] };
  }
}
