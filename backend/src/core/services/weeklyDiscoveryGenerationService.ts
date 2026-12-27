import { generateId, nowSeconds } from "../../infrastructure/database/client.js";
import {
  deezerGetArtistTopTracks,
  deezerSearchArtists,
} from "../../infrastructure/providers/index.js";
import {
  listAllDiskTrackKeysSummary,
  listLibraryArtistsBasic,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  cancelPendingJobs,
  countFavoriteArtists,
  countPersonalLibraryArtists,
  countRecentPlays,
  getWeeklyDiscoveryRow,
  getWeeklyHistorySince,
  getWeeklySlotCounts,
  listFallbackLibraryTracksOnDisk,
  listLibraryArtistsWithExternalIds,
  listLibraryTracksForArtistOnDisk,
  listPersonalLibraryArtistsWeighted,
  listPlayedTrackRefsSince,
  listTopFavoriteArtists,
  listTopPlayedArtistsSince,
  saveWeeklyDiscoveryAndSlots,
  setWeeklySlotJobId,
  updateWeeklyCounters,
} from "../../infrastructure/repositories/weeklyDiscoveryRepository.js";
import { enqueueJob } from "./jobQueueService.js";
import {
  getBlockedArtists,
  getSimilarArtistsCached,
  isArtistBlocked,
  normalizeArtistName,
  normalizeTrackKey,
  type SimilarArtistCandidate,
} from "./radioService.js";
import {
  ANTI_REPEAT_WINDOW_SECONDS,
  MIN_LIBRARY_ARTISTS_FOR_ACTIVITY,
  MIN_RECENT_PLAYS_FOR_ACTIVITY,
  RECENT_PLAYS_WINDOW_SECONDS,
  WEEKLY_CONTEXT_KEY,
  WEEKLY_LOCAL_REDISCOVERY_TARGET,
  WEEKLY_MAX_NEW_DOWNLOADS,
  WEEKLY_TARGET_SIZE,
  createWeeklyCandidatePicker,
  getCurrentIsoWeekKeyBRT,
  interleaveWeeklyByArtist,
  type GenerateWeeklyDiscoveryOptions,
  type SeedArtist,
  type WeeklyCandidate,
} from "./weeklyDiscoveryHelpers.js";
import { buildBlockedLookup, type BlockedArtistLookup } from "./radioNormalization.js";

async function resolveDeezerArtistIdLocal(artistName: string): Promise<number | null> {
  try {
    const candidates = await deezerSearchArtists(artistName, 5);
    if (!candidates.length) return null;
    const targetNorm = normalizeArtistName(artistName);
    const exact = candidates.find((c: any) => normalizeArtistName(c.name) === targetNorm);
    const deezerId = Number((exact || candidates[0])?.id);
    return Number.isFinite(deezerId) && deezerId > 0 ? deezerId : null;
  } catch {
    return null;
  }
}

export function hasMinimumActivityForWeeklyDiscovery(userId: string): boolean {
  const since = nowSeconds() - RECENT_PLAYS_WINDOW_SECONDS;
  if (countRecentPlays(userId, since) >= MIN_RECENT_PLAYS_FOR_ACTIVITY) return true;
  if (countFavoriteArtists(userId) >= MIN_LIBRARY_ARTISTS_FOR_ACTIVITY) return true;
  return countPersonalLibraryArtists(userId) >= MIN_LIBRARY_ARTISTS_FOR_ACTIVITY;
}

export function recalculateWeeklyDiscoveryCounters(discoveryId: string): void {
  const counts = getWeeklySlotCounts(discoveryId);
  const ready = counts?.ready_cnt || 0;
  const failed = counts?.failed_cnt || 0;
  const pending = counts?.pending_cnt || 0;
  const total = counts?.total || 0;
  const status: "generating" | "ready" | "failed" =
    pending === 0 ? (ready > 0 ? "ready" : "failed") : "generating";
  updateWeeklyCounters(discoveryId, total, ready, failed, status, nowSeconds());
}

function resolveUserSeedArtists(
  userId: string,
  blocked: BlockedArtistLookup,
): SeedArtist[] {
  const since = nowSeconds() - RECENT_PLAYS_WINDOW_SECONDS;
  const seeds = new Map<string, SeedArtist>();
  const localByNorm = new Map<string, { id: string; name: string; mbid: string | null; deezer_id: number | null }>();
  for (const a of listLibraryArtistsWithExternalIds()) {
    const norm = normalizeArtistName(a.name);
    if (norm) localByNorm.set(norm, a);
  }

  if (countRecentPlays(userId, since) >= MIN_RECENT_PLAYS_FOR_ACTIVITY) {
    for (const row of listTopPlayedArtistsSince(userId, since, 20)) {
      const name = String(row.resolved_name || "").trim();
      const norm = normalizeArtistName(name);
      if (!norm || seeds.has(norm)) continue;
      const local = localByNorm.get(norm);
      if (isArtistBlocked(blocked, name, local?.mbid, local?.deezer_id)) continue;
      seeds.set(norm, { id: row.resolved_artist_id || local?.id, name: local?.name || name, norm, weight: Math.max(1, Number(row.play_cnt) || 1) });
      if (seeds.size >= 5) break;
    }
  }

  if (seeds.size < 5) {
    for (const row of listTopFavoriteArtists(userId, 15)) {
      const norm = normalizeArtistName(row.name);
      if (!norm || seeds.has(norm) || isArtistBlocked(blocked, row.name, row.mbid, row.deezer_id)) continue;
      seeds.set(norm, { id: row.id, name: row.name, norm, weight: Math.max(1, Number(row.fav_cnt) || 1) });
      if (seeds.size >= 5) break;
    }
  }

  if (seeds.size < 5) {
    for (const row of listPersonalLibraryArtistsWeighted(userId, 15)) {
      const norm = normalizeArtistName(row.name);
      if (!norm || seeds.has(norm) || isArtistBlocked(blocked, row.name, row.mbid, row.deezer_id)) continue;
      seeds.set(norm, { id: row.id, name: row.name, norm, weight: Math.max(1, Number(row.weight_cnt) || 1) });
      if (seeds.size >= 5) break;
    }
  }

  return Array.from(seeds.values()).slice(0, 5);
}

export async function generateWeeklyDiscovery(
  userId: string,
  options: GenerateWeeklyDiscoveryOptions,
  getDiscoverWeeklyFn: (userId: string) => any,
) {
  const weekKey = options.weekKey || getCurrentIsoWeekKeyBRT();
  const existing = getWeeklyDiscoveryRow(userId);
  if (!options.force && existing && existing.week_key === weekKey) {
    return getDiscoverWeeklyFn(userId);
  }
  if (!options.ignoreActivityThreshold && !hasMinimumActivityForWeeklyDiscovery(userId)) {
    return { discovery: existing ? getDiscoverWeeklyFn(userId).discovery : null, tracks: [], skipped: true, reason: "insufficient_activity" };
  }

  const blocked = buildBlockedLookup(getBlockedArtists(userId));
  const seeds = resolveUserSeedArtists(userId, blocked);
  if (seeds.length === 0) {
    return { discovery: null, tracks: [], skipped: true, reason: "no_seed_artists" };
  }

  const seedNorms = new Set(seeds.map((s) => s.norm));
  const now = nowSeconds();
  const historyRows = getWeeklyHistorySince(userId, WEEKLY_CONTEXT_KEY, now - ANTI_REPEAT_WINDOW_SECONDS);
  const recentWeeklyTrackKeys = new Set(historyRows.map((h) => h.track_key));
  const recentWeeklyArtists = new Set(historyRows.map((h) => h.artist_name_norm));

  const playedTrackIds30d = new Set<string>();
  const playedTrackKeys30d = new Set<string>();
  for (const r of listPlayedTrackRefsSince(userId, now - RECENT_PLAYS_WINDOW_SECONDS)) {
    if (r.track_id) playedTrackIds30d.add(r.track_id);
    if (r.artist_name && r.title) playedTrackKeys30d.add(normalizeTrackKey(r.artist_name, r.title));
  }

  const mergedSimilars = new Map<string, SimilarArtistCandidate & { weightedScore: number }>();
  const maxSeedWeight = Math.max(...seeds.map((s) => s.weight), 1);
  for (const seed of seeds) {
    try {
      const sims = await getSimilarArtistsCached(seed.name, seed.id, 30);
      const seedFactor = 0.6 + 0.4 * (seed.weight / maxSeedWeight);
      for (const s of sims) {
        if (seedNorms.has(s.targetArtistNorm) || isArtistBlocked(blocked, s.targetName, s.targetMbid, s.targetDeezerId)) continue;
        const weighted = s.matchScore * seedFactor;
        const prev = mergedSimilars.get(s.targetArtistNorm);
        if (!prev) {
          mergedSimilars.set(s.targetArtistNorm, { ...s, weightedScore: weighted });
        } else {
          prev.weightedScore = Math.min(1.5, prev.weightedScore + weighted * 0.5);
          if (!prev.targetDeezerId && s.targetDeezerId) prev.targetDeezerId = s.targetDeezerId;
          if (!prev.targetMbid && s.targetMbid) prev.targetMbid = s.targetMbid;
        }
      }
    } catch (err: any) {
      console.warn(`[discover-weekly] Falha ao buscar similares para "${seed.name}":`, err?.message || err);
    }
  }

  const localArtistByNorm = new Map(listLibraryArtistsBasic().map((a) => [normalizeArtistName(a.name), a]));
  const diskTrackIdByKey = new Map(listAllDiskTrackKeysSummary().map((t) => [normalizeTrackKey(t.artist_name, t.title), t.id]));

  const localPool: WeeklyCandidate[] = [];
  const externalSimilarArtists: Array<SimilarArtistCandidate & { weightedScore: number }> = [];
  for (const sim of Array.from(mergedSimilars.values()).sort((a, b) => b.weightedScore - a.weightedScore)) {
    const localMatch = localArtistByNorm.get(sim.targetArtistNorm);
    if (localMatch) {
      for (const t of listLibraryTracksForArtistOnDisk(localMatch.id)) {
        const key = normalizeTrackKey(localMatch.name, t.title);
        if (recentWeeklyTrackKeys.has(key) || playedTrackIds30d.has(t.id) || playedTrackKeys30d.has(key)) continue;
        const artistPenalty = recentWeeklyArtists.has(sim.targetArtistNorm) ? 0.45 : 1.0;
        localPool.push({
          source: "local_rediscovery",
          trackId: t.id,
          artistName: t.artist_name || localMatch.name,
          artistNameNorm: sim.targetArtistNorm,
          title: t.title,
          album: t.album_title,
          duration: t.duration || undefined,
          isrc: t.isrc || undefined,
          score: sim.weightedScore * artistPenalty * (0.85 + Math.random() * 0.3),
          trackKey: key,
        });
      }
    } else {
      externalSimilarArtists.push(sim);
    }
  }

  const discoveryPool: WeeklyCandidate[] = [];
  const rankedExternal = externalSimilarArtists
    .sort((a, b) => b.weightedScore * (recentWeeklyArtists.has(b.targetArtistNorm) ? 0.35 : 1.0) - a.weightedScore * (recentWeeklyArtists.has(a.targetArtistNorm) ? 0.35 : 1.0))
    .slice(0, 18);

  for (const sim of rankedExternal) {
    if (discoveryPool.length >= 50) break;
    try {
      const dzId = sim.targetDeezerId ?? (await resolveDeezerArtistIdLocal(sim.targetName));
      if (!dzId) continue;
      for (const tr of await deezerGetArtistTopTracks(dzId, 6)) {
        const key = normalizeTrackKey(sim.targetName, tr.title);
        if (recentWeeklyTrackKeys.has(key) || playedTrackKeys30d.has(key)) continue;
        const existingId = diskTrackIdByKey.get(key);
        const artistPenalty = recentWeeklyArtists.has(sim.targetArtistNorm) ? 0.45 : 1.0;
        discoveryPool.push({
          source: existingId ? "local_rediscovery" : "discovery",
          trackId: existingId,
          artistName: tr.artist || sim.targetName,
          artistNameNorm: sim.targetArtistNorm,
          title: tr.title,
          album: tr.album || "Single",
          duration: tr.duration || undefined,
          albumCoverUrl: tr.albumImage || undefined,
          score: sim.weightedScore * artistPenalty * (0.85 + Math.random() * 0.3),
          trackKey: key,
        });
      }
    } catch (err: any) {
      console.warn(`[discover-weekly] Falha ao buscar faixas de "${sim.targetName}":`, err?.message || err);
    }
  }

  const { selected, pickFrom } = createWeeklyCandidatePicker();
  pickFrom(discoveryPool, WEEKLY_MAX_NEW_DOWNLOADS);
  pickFrom(localPool, WEEKLY_LOCAL_REDISCOVERY_TARGET);
  if (selected.length < WEEKLY_TARGET_SIZE) pickFrom(localPool, WEEKLY_TARGET_SIZE - selected.length);
  if (selected.length < WEEKLY_TARGET_SIZE) pickFrom(discoveryPool, WEEKLY_TARGET_SIZE - selected.length);

  if (selected.length < 10) {
    const fallbackCandidates: WeeklyCandidate[] = [];
    for (const r of listFallbackLibraryTracksOnDisk(60)) {
      const artistName = String(r.artist_name || "").trim();
      const norm = normalizeArtistName(artistName);
      if (!norm || isArtistBlocked(blocked, artistName, r.mbid, r.deezer_id)) continue;
      const key = normalizeTrackKey(artistName, r.title);
      if (recentWeeklyTrackKeys.has(key)) continue;
      fallbackCandidates.push({
        source: "local_rediscovery", trackId: r.id, artistName, artistNameNorm: norm,
        title: r.title, album: r.album_title, duration: r.duration || undefined,
        isrc: r.isrc || undefined, score: 0.2 + Math.random() * 0.2, trackKey: key,
      });
    }
    pickFrom(fallbackCandidates, WEEKLY_TARGET_SIZE - selected.length);
  }

  const ordered = interleaveWeeklyByArtist(selected);
  const discoveryId = existing?.id || generateId();
  const { oldPendingJobIds, pendingSlots } = saveWeeklyDiscoveryAndSlots({
    discoveryId,
    existing: Boolean(existing),
    userId,
    weekKey,
    contextKey: WEEKLY_CONTEXT_KEY,
    seedNamesJson: JSON.stringify(seeds.map((s) => s.name)),
    ordered,
    now,
  });

  cancelPendingJobs(oldPendingJobIds, "Superseded by new weekly discovery", now);

  for (const { position, candidate } of pendingSlots) {
    const job = enqueueJob(userId, "radio", {
      type: "track",
      origin: "radio",
      weeklyDiscoveryId: discoveryId,
      query: {
        artist: candidate.artistName,
        trackArtist: candidate.artistName,
        title: candidate.title,
        album: candidate.album || "Single",
        duration: candidate.duration,
        isrc: candidate.isrc,
        albumCoverUrl: candidate.albumCoverUrl,
      },
    });
    setWeeklySlotJobId(discoveryId, position, job.id);
  }

  recalculateWeeklyDiscoveryCounters(discoveryId);
  console.log(`[discover-weekly] Semana ${weekKey} gerada para user=${userId}: ${ordered.length} faixas (${pendingSlots.length} downloads novos).`);
  return getDiscoverWeeklyFn(userId);
}
