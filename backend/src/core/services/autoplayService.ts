import type Database from "better-sqlite3";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import {
  getArtistEnrichmentStatesForNorms,
  listAllTracksOnDiskForAutoplay,
  listSameArtistTracksOnDiskForAutoplay,
  listSeedTrackArtistRows,
  listTrackTitlesAndArtistsByIds,
  type AutoplayTrackDbRow,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  interleaveByArtist,
  isArtistBlocked,
  normalizeArtistName,
  normalizeTrackKey,
} from "./radioNormalization.js";
import { getBlockedSet } from "./artistBlockService.js";
import {
  EMPTY_FETCH_COOLDOWN_SECONDS,
  getSimilarArtistsCached,
} from "./similarArtistsService.js";
import {
  computeSimilarityScores,
  type SeedArtistProfile,
} from "./autoplaySimilarityGraph.js";

const AUTOPLAY_MAX_SEEDS = 100;
const AUTOPLAY_MAX_EXCLUDE = 5000;
const AUTOPLAY_MAX_SEED_ARTISTS = 15;
const AUTOPLAY_MAX_PER_ARTIST = 2;
const AUTOPLAY_WARMUP_MAX_PER_REQ = 2;
const AUTOPLAY_ON_DEMAND_WARMUP_TIMEOUT_MS = 2500;

function stripInternalAutoplayFields(
  row: AutoplayTrackDbRow,
): Record<string, any> {
  const { _artist_mbid, _artist_deezer_id, ...clean } = row;
  return clean;
}

function dedupeIds(raw: string[], max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const id = String(r || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

export async function getAutoplayTracks(
  userId: string,
  seedTrackIdsInput: string | string[],
  excludeIds: string[] = [],
  limit = 10,
  dbOverride?: Database.Database,
): Promise<Array<Record<string, any>>> {
  const db = dbOverride ?? getDb();
  const safeLimit = Math.max(1, Math.min(20, Math.floor(Number(limit) || 10)));

  const rawSeeds = Array.isArray(seedTrackIdsInput)
    ? seedTrackIdsInput
    : [seedTrackIdsInput];
  const seedTrackIds = dedupeIds(rawSeeds, AUTOPLAY_MAX_SEEDS);
  if (seedTrackIds.length === 0) return [];

  const cleanExclude = dedupeIds(excludeIds, AUTOPLAY_MAX_EXCLUDE);
  const excludeSet = new Set<string>([...cleanExclude, ...seedTrackIds]);

  const excludeTrackKeys = new Set<string>();
  for (const r of listTrackTitlesAndArtistsByIds(Array.from(excludeSet), db)) {
    const key = normalizeTrackKey(r.artist_name || "", r.title || "");
    if (key) excludeTrackKeys.add(key);
  }

  const seedArtistMap = new Map<string, SeedArtistProfile>();
  const seedAlbumIds = new Set<string>();
  for (const row of listSeedTrackArtistRows(seedTrackIds, db)) {
    if (row.album_id) seedAlbumIds.add(row.album_id);
    const artistName = row.artist_name?.trim() || "";
    const artistNorm = normalizeArtistName(artistName);
    if (!artistNorm) continue;
    let entry = seedArtistMap.get(artistNorm);
    if (!entry) {
      entry = { artistNorm, artistName, artistId: row.artist_id || null, count: 0, weight: 0, albumIds: new Set<string>() };
      seedArtistMap.set(artistNorm, entry);
    }
    entry.count += 1;
    if (!entry.artistId && row.artist_id) entry.artistId = row.artist_id;
    if (row.album_id) entry.albumIds.add(row.album_id);
  }

  const seedArtistsAll = Array.from(seedArtistMap.values())
    .map((a) => ({ ...a, weight: Math.sqrt(a.count) }))
    .sort((a, b) => b.weight - a.weight);
  const topSeedArtists = seedArtistsAll.slice(0, AUTOPLAY_MAX_SEED_ARTISTS);
  const weightSum = topSeedArtists.reduce((acc, a) => acc + a.weight, 0);
  if (weightSum > 0) {
    for (const a of topSeedArtists) a.weight = a.weight / weightSum;
  }

  const blocked = getBlockedSet(userId, db);
  const picked: AutoplayTrackDbRow[] = [];
  const pickedIds = new Set<string>();
  const perArtistCount = new Map<string, number>();

  const isEligible = (row: AutoplayTrackDbRow): boolean => {
    if (!row.id || excludeSet.has(row.id) || pickedIds.has(row.id)) return false;
    const key = normalizeTrackKey(row.artist_name || "", row.title || "");
    if (key && excludeTrackKeys.has(key)) return false;
    return !isArtistBlocked(blocked, row.artist_name || "", row._artist_mbid, row._artist_deezer_id);
  };

  const acceptRow = (row: AutoplayTrackDbRow) => {
    picked.push(row);
    pickedIds.add(row.id);
    const key = normalizeTrackKey(row.artist_name || "", row.title || "");
    if (key) excludeTrackKeys.add(key);
    const norm = normalizeArtistName(row.artist_name || "");
    if (norm) perArtistCount.set(norm, (perArtistCount.get(norm) ?? 0) + 1);
  };

  // Passo 0: Aquecimento sob demanda com timeout curto (apenas quando !dbOverride)
  if (!dbOverride && topSeedArtists.length > 0) {
    try {
      const minValid = nowSeconds() - EMPTY_FETCH_COOLDOWN_SECONDS;
      const stateMap = new Map(
        getArtistEnrichmentStatesForNorms(topSeedArtists.map((s) => s.artistNorm), db).map((r) => [r.artist_norm, r]),
      );
      const warmupTargets = topSeedArtists
        .filter((s) => {
          const st = stateMap.get(s.artistNorm);
          return !(st?.similarities_fetched_at && st.similarities_fetched_at >= minValid);
        })
        .slice(0, AUTOPLAY_WARMUP_MAX_PER_REQ);
      if (warmupTargets.length > 0) {
        await Promise.race([
          Promise.allSettled(warmupTargets.map((t) => getSimilarArtistsCached(t.artistName, t.artistId || undefined, 40))),
          new Promise<void>((resolve) => setTimeout(resolve, AUTOPLAY_ON_DEMAND_WARMUP_TIMEOUT_MS)),
        ]);
      }
    } catch {
      // Nunca interromper autoplay por falha no warmup
    }
  }

  // Nível 1: Grafo de Similaridade (1º grau direto + 1º grau reverso + 2º grau)
  if (topSeedArtists.length > 0) {
    const similarScoreMap = computeSimilarityScores(db, topSeedArtists, blocked);
    if (similarScoreMap.size > 0) {
      const now = nowSeconds();
      const scored = listAllTracksOnDiskForAutoplay(db)
        .filter((row) => isEligible(row) && similarScoreMap.has(normalizeArtistName(row.artist_name || "")))
        .map((row) => {
          const baseScore = similarScoreMap.get(normalizeArtistName(row.artist_name || "")) ?? 0;
          const lastPlayed = row.last_played_at ?? 0;
          const ageDays = lastPlayed > 0 ? Math.max(0, (now - lastPlayed) / 86400) : 999;
          const freshness = lastPlayed === 0 ? 1.0 : Math.min(1.0, 0.4 + (ageDays / 30) * 0.6);
          return { row, rankScore: baseScore * freshness * (0.88 + Math.random() * 0.24) };
        })
        .sort((a, b) => b.rankScore - a.rankScore);

      for (const item of scored) {
        if (picked.length >= safeLimit) break;
        if (!isEligible(item.row)) continue;
        const norm = normalizeArtistName(item.row.artist_name || "");
        if ((perArtistCount.get(norm) ?? 0) >= AUTOPLAY_MAX_PER_ARTIST) continue;
        acceptRow(item.row);
      }
    }
  }

  // Nível 2: Outras faixas dos próprios artistas do contexto original
  if (picked.length < safeLimit && seedArtistsAll.length > 0) {
    const artistIds = seedArtistsAll.map((a) => a.artistId).filter((id): id is string => Boolean(id));
    const artistNamesLower = seedArtistsAll.map((a) => a.artistName.toLowerCase());
    const sameArtistRows = listSameArtistTracksOnDiskForAutoplay(artistIds, artistNamesLower, db);
    sameArtistRows.sort((a, b) => {
      const aInSeed = a.album_id && seedAlbumIds.has(a.album_id) ? 1 : 0;
      const bInSeed = b.album_id && seedAlbumIds.has(b.album_id) ? 1 : 0;
      return aInSeed !== bInSeed ? aInSeed - bInSeed : (a.last_played_at ?? 0) - (b.last_played_at ?? 0);
    });

    if (seedArtistsAll.length > 1) {
      for (const row of sameArtistRows) {
        if (picked.length >= safeLimit) break;
        if (!isEligible(row)) continue;
        if ((perArtistCount.get(normalizeArtistName(row.artist_name || "")) ?? 0) >= AUTOPLAY_MAX_PER_ARTIST) continue;
        acceptRow(row);
      }
    }
    if (picked.length < safeLimit) {
      for (const row of sameArtistRows) {
        if (picked.length >= safeLimit) break;
        if (isEligible(row)) acceptRow(row);
      }
    }
  }

  if (picked.length === 0) return [];
  return interleaveByArtist(picked, (t) => normalizeArtistName(t.artist_name || "")).map(stripInternalAutoplayFields);
}
