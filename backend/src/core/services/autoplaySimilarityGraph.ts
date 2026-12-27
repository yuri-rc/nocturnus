import type Database from "better-sqlite3";
import { nowSeconds } from "../../infrastructure/database/client.js";
import {
  listBridgeSimilaritiesForChunk,
  listDirectSimilarities,
  listLocalArtistNamesOnDisk,
  listReverseSimilarities,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  isArtistBlocked,
  normalizeArtistName,
  type BlockedArtistLookup,
} from "./radioNormalization.js";
import { SIMILARITY_CACHE_TTL_SECONDS } from "./similarArtistsService.js";

const AUTOPLAY_REVERSE_SIMILARITY_WEIGHT = 0.75;
const AUTOPLAY_SECOND_DEGREE_WEIGHT = 0.45;
const AUTOPLAY_SQL_CHUNK = 500;

export interface SeedArtistProfile {
  artistNorm: string;
  artistName: string;
  artistId: string | null;
  count: number;
  weight: number;
  albumIds: Set<string>;
}

export function computeSimilarityScores(
  db: Database.Database,
  topSeedArtists: SeedArtistProfile[],
  blocked: BlockedArtistLookup,
): Map<string, number> {
  const minFetchedAt = nowSeconds() - SIMILARITY_CACHE_TTL_SECONDS;
  const seedNorms = topSeedArtists.map((s) => s.artistNorm);
  const seedByNorm = new Map(topSeedArtists.map((s) => [s.artistNorm, s]));

  const localArtistNorms = new Set<string>();
  for (const r of listLocalArtistNamesOnDisk(db)) {
    const norm = normalizeArtistName(r.name || "");
    if (norm) localArtistNorms.add(norm);
  }

  const directRows = listDirectSimilarities(seedNorms, minFetchedAt, db);
  const reverseRows = listReverseSimilarities(seedNorms, minFetchedAt, db);

  const aggMap = new Map<
    string,
    { rawScore: number; matchedSeeds: Set<string> }
  >();
  const addContribution = (
    targetNorm: string,
    seedNorm: string,
    contribution: number,
  ) => {
    if (contribution <= 0) return;
    let agg = aggMap.get(targetNorm);
    if (!agg) {
      agg = { rawScore: 0, matchedSeeds: new Set<string>() };
      aggMap.set(targetNorm, agg);
    }
    agg.rawScore += contribution;
    agg.matchedSeeds.add(seedNorm);
  };

  const seedNeighbors = new Map<
    string,
    Array<{ seedNorm: string; seedWeight: number; scoreAX: number }>
  >();

  // 1º grau direto (A -> B)
  for (const sim of directRows) {
    if (
      isArtistBlocked(
        blocked,
        sim.target_name,
        sim.target_mbid,
        sim.target_deezer_id,
      )
    ) {
      continue;
    }
    const sourceSeed = seedByNorm.get(sim.source_artist_norm);
    if (!sourceSeed) continue;
    addContribution(
      sim.target_artist_norm,
      sim.source_artist_norm,
      sim.match_score * sourceSeed.weight,
    );
    let list = seedNeighbors.get(sim.target_artist_norm);
    if (!list) {
      list = [];
      seedNeighbors.set(sim.target_artist_norm, list);
    }
    list.push({
      seedNorm: sim.source_artist_norm,
      seedWeight: sourceSeed.weight,
      scoreAX: sim.match_score,
    });
  }

  // 1º grau reverso (B -> A)
  for (const rev of reverseRows) {
    if (!localArtistNorms.has(rev.source_artist_norm)) continue;
    if (isArtistBlocked(blocked, rev.source_artist_norm)) continue;
    const targetSeed = seedByNorm.get(rev.target_artist_norm);
    if (!targetSeed) continue;
    addContribution(
      rev.source_artist_norm,
      rev.target_artist_norm,
      AUTOPLAY_REVERSE_SIMILARITY_WEIGHT * rev.match_score * targetSeed.weight,
    );
  }

  // 2º grau (A -> X <- B e A -> X -> B)
  if (seedNeighbors.size > 0 && localArtistNorms.size > 0) {
    const neighborNorms = Array.from(seedNeighbors.keys());
    const secondDegreeBridges = new Map<
      string,
      {
        seedNorm: string;
        seedWeight: number;
        targetNorm: string;
        scores: number[];
      }
    >();

    const recordBridge = (
      neighbors: Array<{
        seedNorm: string;
        seedWeight: number;
        scoreAX: number;
      }>,
      targetNorm: string,
      matchScore: number,
    ) => {
      for (const sn of neighbors) {
        if (targetNorm === sn.seedNorm) continue;
        const pairKey = `${sn.seedNorm}::${targetNorm}`;
        let entry = secondDegreeBridges.get(pairKey);
        if (!entry) {
          entry = {
            seedNorm: sn.seedNorm,
            seedWeight: sn.seedWeight,
            targetNorm,
            scores: [],
          };
          secondDegreeBridges.set(pairKey, entry);
        }
        entry.scores.push(
          AUTOPLAY_SECOND_DEGREE_WEIGHT *
            Math.sqrt(sn.scoreAX * matchScore) *
            sn.seedWeight,
        );
      }
    };

    for (let i = 0; i < neighborNorms.length; i += AUTOPLAY_SQL_CHUNK) {
      const chunk = neighborNorms.slice(i, i + AUTOPLAY_SQL_CHUNK);
      for (const br of listBridgeSimilaritiesForChunk(chunk, minFetchedAt, db)) {
        const neighborsFromTarget = seedNeighbors.get(br.target_artist_norm);
        if (
          neighborsFromTarget &&
          localArtistNorms.has(br.source_artist_norm) &&
          br.source_artist_norm !== br.target_artist_norm &&
          !isArtistBlocked(blocked, br.source_artist_norm)
        ) {
          recordBridge(neighborsFromTarget, br.source_artist_norm, br.match_score);
        }

        const neighborsFromSource = seedNeighbors.get(br.source_artist_norm);
        if (
          neighborsFromSource &&
          localArtistNorms.has(br.target_artist_norm) &&
          br.target_artist_norm !== br.source_artist_norm &&
          !isArtistBlocked(
            blocked,
            br.target_name,
            br.target_mbid,
            br.target_deezer_id,
          )
        ) {
          recordBridge(neighborsFromSource, br.target_artist_norm, br.match_score);
        }
      }
    }

    for (const entry of secondDegreeBridges.values()) {
      entry.scores.sort((a, b) => b - a);
      const top3Sum = entry.scores.slice(0, 3).reduce((acc, v) => acc + v, 0);
      const capped = Math.min(
        top3Sum,
        AUTOPLAY_REVERSE_SIMILARITY_WEIGHT * entry.seedWeight,
      );
      addContribution(entry.targetNorm, entry.seedNorm, capped);
    }
  }

  const similarScoreMap = new Map<string, number>();
  const singleSeedArtist = topSeedArtists.length === 1;
  for (const [targetNorm, agg] of aggMap.entries()) {
    if (singleSeedArtist && seedByNorm.has(targetNorm)) continue;
    const intersectionBonus = 1 + 0.35 * (agg.matchedSeeds.size - 1);
    let finalScore = agg.rawScore * intersectionBonus;
    if (!singleSeedArtist && seedByNorm.has(targetNorm)) {
      finalScore *= 0.6;
    }
    if (finalScore > 0) similarScoreMap.set(targetNorm, finalScore);
  }
  return similarScoreMap;
}
