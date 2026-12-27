import { nowSeconds } from "../../infrastructure/database/client.js";
import {
  deezerSearchArtists,
  deezerGetRelatedArtists,
} from "../../infrastructure/providers/index.js";
import {
  getArtistDeezerId,
  getArtistEnrichmentState,
  getCachedSimilarArtistsFromDb,
  listArtistEnrichmentStates,
  listArtistsWithTracksOnDisk,
  saveSimilarArtistsAndEnrichmentState,
  setArtistDeezerIdIfNull,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  normalizeArtistName,
  type SimilarArtistCandidate,
} from "./radioNormalization.js";

export const EMPTY_FETCH_COOLDOWN_SECONDS = 7 * 24 * 60 * 60; // 7 dias
export const SIMILARITY_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 dias

export async function resolveDeezerArtistId(
  artistName: string,
  artistId?: string,
): Promise<number | null> {
  if (artistId) {
    const existing = getArtistDeezerId(artistId);
    if (existing) return existing;
  }

  try {
    const candidates = await deezerSearchArtists(artistName, 5);
    if (!candidates.length) return null;
    const targetNorm = normalizeArtistName(artistName);
    const exact = candidates.find(
      (c: any) => normalizeArtistName(c.name) === targetNorm,
    );
    const picked = exact || candidates[0];
    const deezerId = Number(picked?.id);
    if (!Number.isFinite(deezerId) || deezerId <= 0) return null;

    if (artistId) {
      setArtistDeezerIdIfNull(artistId, deezerId);
    }
    return deezerId;
  } catch (err: any) {
    console.warn(
      `[radio] Falha ao resolver Deezer ID para "${artistName}":`,
      err?.message || err,
    );
    return null;
  }
}

export async function getSimilarArtistsCached(
  artistName: string,
  artistId?: string,
  limit = 40,
): Promise<SimilarArtistCandidate[]> {
  const sourceNorm = normalizeArtistName(artistName);
  if (!sourceNorm) return [];

  const minFetchedAt = nowSeconds() - SIMILARITY_CACHE_TTL_SECONDS;
  const cached = getCachedSimilarArtistsFromDb(sourceNorm, minFetchedAt, limit);

  if (cached.length >= 5) {
    return cached.map((r) => ({
      targetArtistNorm: r.target_artist_norm,
      targetName: r.target_name,
      targetMbid: r.target_mbid,
      targetDeezerId: r.target_deezer_id,
      matchScore: r.match_score,
      provider: r.provider || "deezer",
    }));
  }

  const now = nowSeconds();
  const state = getArtistEnrichmentState(sourceNorm);

  if (
    state?.similarities_fetched_at &&
    state.similarities_fetched_at >= now - EMPTY_FETCH_COOLDOWN_SECONDS
  ) {
    return cached.map((r) => ({
      targetArtistNorm: r.target_artist_norm,
      targetName: r.target_name,
      targetMbid: r.target_mbid,
      targetDeezerId: r.target_deezer_id,
      matchScore: r.match_score,
      provider: r.provider || "deezer",
    }));
  }

  const resultsMap = new Map<string, SimilarArtistCandidate>();
  for (const r of cached) {
    resultsMap.set(r.target_artist_norm, {
      targetArtistNorm: r.target_artist_norm,
      targetName: r.target_name,
      targetMbid: r.target_mbid,
      targetDeezerId: r.target_deezer_id,
      matchScore: r.match_score,
      provider: r.provider || "deezer",
    });
  }

  // Deezer (/artist/:id/related)
  try {
    const deezerId = await resolveDeezerArtistId(artistName, artistId);
    if (deezerId) {
      const dz = await deezerGetRelatedArtists(deezerId, 30);
      dz.forEach((item, idx) => {
        const name = String(item?.name || "").trim();
        const norm = normalizeArtistName(name);
        if (!norm || norm === sourceNorm) return;
        const score = Math.max(0.15, 0.85 - idx * 0.02);
        const existing = resultsMap.get(norm);
        if (existing) {
          if (!existing.targetDeezerId) existing.targetDeezerId = item.id;
        } else {
          resultsMap.set(norm, {
            targetArtistNorm: norm,
            targetName: name,
            targetMbid: null,
            targetDeezerId: item.id,
            matchScore: score,
            provider: "deezer",
          });
        }
      });
    }
  } catch (err: any) {
    console.warn(
      `[radio] Deezer related falhou para "${artistName}":`,
      err?.message || err,
    );
  }

  const finalList = Array.from(resultsMap.values())
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, limit);

  saveSimilarArtistsAndEnrichmentState(sourceNorm, finalList, nowSeconds());
  return finalList;
}

const simWarmupQueue: Array<{ artistName: string; artistId?: string }> = [];
const simWarmupQueuedNorms = new Set<string>();
let simWarmupRunning = false;
let simBackfillScheduled = false;

async function processSimWarmupQueue(): Promise<void> {
  if (simWarmupRunning) return;
  simWarmupRunning = true;
  try {
    while (simWarmupQueue.length > 0) {
      const item = simWarmupQueue.shift()!;
      const norm = normalizeArtistName(item.artistName);
      try {
        await getSimilarArtistsCached(item.artistName, item.artistId);
      } catch {
        // Silencioso em background
      } finally {
        if (norm) simWarmupQueuedNorms.delete(norm);
      }
    }
  } finally {
    simWarmupRunning = false;
  }
}

export function enqueueArtistMetadataWarmup(
  artistName: string,
  artistId?: string,
): void {
  const norm = normalizeArtistName(artistName);
  if (!norm || simWarmupQueuedNorms.has(norm)) return;
  simWarmupQueuedNorms.add(norm);
  simWarmupQueue.push({ artistName, artistId });
  void processSimWarmupQueue();
}

export function scheduleArtistMetadataBackfill(): void {
  if (simBackfillScheduled) return;
  simBackfillScheduled = true;

  const timer = setTimeout(() => {
    void (async () => {
      try {
        const now = nowSeconds();
        const minValid = now - EMPTY_FETCH_COOLDOWN_SECONDS;

        const artists = listArtistsWithTracksOnDisk();
        const states = listArtistEnrichmentStates();

        const stateMap = new Map(states.map((s) => [s.artist_norm, s]));
        for (const ar of artists) {
          const norm = normalizeArtistName(ar.name);
          if (!norm) continue;
          const st = stateMap.get(norm);
          const hasSims = Boolean(
            st?.similarities_fetched_at && st.similarities_fetched_at >= minValid,
          );
          if (!hasSims) {
            enqueueArtistMetadataWarmup(ar.name, ar.id);
          }
        }
      } catch (err: any) {
        console.warn(
          "[radio] Falha ao agendar backfill de similares:",
          err?.message || err,
        );
      }
    })();
  }, 15_000);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}
