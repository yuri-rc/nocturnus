import { generateId, nowSeconds } from "../../infrastructure/database/client.js";
import { deezerGetArtistTopTracks } from "../../infrastructure/providers/index.js";
import {
  getArtistRadioRow,
  getArtistSummaryById,
  getRadioHistoryRows,
  getRadioSlotCounts,
  getReadyRadioTrackRows,
  listAllDiskTrackKeysSummary,
  listArtistTracksOnDisk,
  listLibraryArtistsBasic,
  saveArtistRadioAndSlots,
  setRadioSlotJobId,
  updateRadioCounters,
  updateSimilarTargetDeezerId,
} from "../../infrastructure/repositories/radioRepository.js";
import { enqueueJob } from "./jobQueueService.js";
import {
  REPEAT_PENALTY_FACTOR,
  buildBlockedLookup,
  interleaveByArtist,
  isArtistBlocked,
  normalizeArtistName,
  normalizeTrackKey,
  selectRadioCandidates,
  type CandidateTrack,
  type SimilarArtistCandidate,
} from "./radioNormalization.js";
import { listBlockedArtists } from "../../infrastructure/repositories/radioRepository.js";
import {
  getSimilarArtistsCached,
  resolveDeezerArtistId,
} from "./similarArtistsService.js";

const DEEZER_POOL_DELAY_MS = 120;

export function recalculateRadioCounters(radioId: string): void {
  const counts = getRadioSlotCounts(radioId);
  const ready = counts?.ready_cnt || 0;
  const failed = counts?.failed_cnt || 0;
  const pending = counts?.pending_cnt || 0;
  const total = counts?.total || 0;

  let status: "generating" | "ready" | "failed" = "generating";
  if (pending === 0) {
    status = ready > 0 ? "ready" : "failed";
  }

  updateRadioCounters(radioId, total, ready, failed, status, nowSeconds());
}

export function buildRadioResponse(userId: string, artistId: string) {
  const radio = getArtistRadioRow(userId, artistId);
  if (!radio) {
    return { radio: null, tracks: [] };
  }

  const artist = getArtistSummaryById(artistId);
  const rows = getReadyRadioTrackRows(radio.id);

  let featuredArtists: string[] = [];
  try {
    featuredArtists = radio.featured_artists_json
      ? JSON.parse(radio.featured_artists_json)
      : [];
  } catch {
    featuredArtists = [];
  }

  const tracks = rows.map((r) => ({
    id: r.id,
    album_id: r.album_id,
    album_title: r.album_title || "Álbum",
    album_year: r.album_year ?? null,
    album_cover: r.album_cover || null,
    artist_id: r.track_artist_id || "",
    artist_name: r.artist_name || r.album_artist_name || r.slot_artist_name,
    artist_cover: r.artist_cover || null,
    title: r.title || r.track_title,
    file_path: r.file_path,
    track_number: r.track_number ?? r.position + 1,
    duration: r.duration ?? 0,
    isrc: r.isrc ?? null,
    cover_path: r.cover_path || r.album_cover || null,
    origin: r.origin || "library",
    position: r.position,
  }));

  return {
    radio: {
      id: radio.id,
      userId: radio.user_id,
      artistId: radio.artist_id,
      artistName: artist?.name || "",
      artistCover: artist?.cover_path || null,
      status: radio.status,
      targetCount: radio.target_count,
      readyCount: radio.ready_count,
      failedCount: radio.failed_count,
      featuredArtists,
      generatedAt: radio.generated_at,
      updatedAt: radio.updated_at,
    },
    tracks,
  };
}

export async function generateArtistRadio(userId: string, artistId: string) {
  const seedArtist = getArtistSummaryById(artistId);
  if (!seedArtist) {
    const err: any = new Error("Artist not found");
    err.statusCode = 404;
    throw err;
  }

  const existingRadio = getArtistRadioRow(userId, artistId);
  if (existingRadio?.status === "generating") {
    const err: any = new Error("Radio generation already in progress");
    err.statusCode = 409;
    throw err;
  }

  const contextKey = `artist:${artistId}`;
  const blocked = buildBlockedLookup(listBlockedArtists(userId));
  const seedNorm = normalizeArtistName(seedArtist.name);

  const historyRows = getRadioHistoryRows(userId, contextKey, 200);
  const recentTrackKeys = new Set(historyRows.map((h) => h.track_key));
  const recentArtistNorms = new Set(
    historyRows
      .filter((h) => h.artist_name_norm !== seedNorm)
      .map((h) => h.artist_name_norm),
  );

  // 1. Buscar similares (cache 30 dias -> Deezer)
  const rawSimilars = await getSimilarArtistsCached(
    seedArtist.name,
    seedArtist.id,
    40,
  );
  const validSimilars = rawSimilars.filter(
    (s) =>
      !isArtistBlocked(blocked, s.targetName, s.targetMbid, s.targetDeezerId),
  );

  // 2. Pool A: Faixas do Artista Semente já presentes localmente (~25%)
  const seedCandidates: CandidateTrack[] = listArtistTracksOnDisk(artistId).map(
    (t) => {
      const key = normalizeTrackKey(seedArtist.name, t.title);
      const playBoost = t.play_count > 0 ? 0.9 : 0.75;
      const jitter = 0.8 + Math.random() * 0.4;
      const penalty = recentTrackKeys.has(key) ? REPEAT_PENALTY_FACTOR : 1.0;
      return {
        source: "seed",
        trackId: t.id,
        artistName: t.artist_name || seedArtist.name,
        artistNameNorm: seedNorm,
        title: t.title,
        album: t.album_title,
        duration: t.duration || undefined,
        isrc: t.isrc || undefined,
        score: playBoost * jitter * penalty,
        trackKey: key,
      };
    },
  );

  // 3. Pool B: Artistas similares que já existem na biblioteca local (~35%)
  const localArtistByNorm = new Map<string, { id: string; name: string }>();
  for (const a of listLibraryArtistsBasic()) {
    localArtistByNorm.set(normalizeArtistName(a.name), a);
  }

  const localSimilarCandidates: CandidateTrack[] = [];
  const discoverySimilars: SimilarArtistCandidate[] = [];

  for (const sim of validSimilars) {
    const localMatch = localArtistByNorm.get(sim.targetArtistNorm);
    const tracks = localMatch ? listArtistTracksOnDisk(localMatch.id) : [];
    if (localMatch && tracks.length > 0) {
      for (const t of tracks) {
        const key = normalizeTrackKey(localMatch.name, t.title);
        const trackPenalty = recentTrackKeys.has(key) ? REPEAT_PENALTY_FACTOR : 1.0;
        const artistPenalty = recentArtistNorms.has(sim.targetArtistNorm) ? 0.5 : 1.0;
        localSimilarCandidates.push({
          source: "local_similar",
          trackId: t.id,
          artistName: t.artist_name || localMatch.name,
          artistNameNorm: sim.targetArtistNorm,
          title: t.title,
          album: t.album_title,
          duration: t.duration || undefined,
          isrc: t.isrc || undefined,
          score: sim.matchScore * trackPenalty * artistPenalty * (0.85 + Math.random() * 0.3),
          trackKey: key,
        });
      }
    } else {
      discoverySimilars.push(sim);
    }
  }

  // Índice de todas as faixas já presentes em disco para evitar redownload
  const diskTrackIdByKey = new Map<string, string>();
  for (const t of listAllDiskTrackKeysSummary()) {
    diskTrackIdByKey.set(normalizeTrackKey(t.artist_name, t.title), t.id);
  }

  // 4. Pool C: Descobertas novas via Deezer (teto rígido de MAX_NEW_DOWNLOADS_PER_GENERATION)
  const discoveryCandidates: CandidateTrack[] = [];
  const discoverySourceArtists = [...discoverySimilars].sort((a, b) => {
    const pa = recentArtistNorms.has(a.targetArtistNorm) ? REPEAT_PENALTY_FACTOR : 1.0;
    const pb = recentArtistNorms.has(b.targetArtistNorm) ? REPEAT_PENALTY_FACTOR : 1.0;
    return b.matchScore * pb - a.matchScore * pa;
  });

  for (let idx = 0; idx < discoverySourceArtists.length; idx++) {
    if (discoveryCandidates.length >= 45) break;
    const sim = discoverySourceArtists[idx];
    if (idx > 0) {
      await new Promise((r) => setTimeout(r, DEEZER_POOL_DELAY_MS));
    }

    let dzId = sim.targetDeezerId;
    if (!dzId) {
      dzId = await resolveDeezerArtistId(sim.targetName);
      if (dzId) {
        sim.targetDeezerId = dzId;
        updateSimilarTargetDeezerId(sim.targetArtistNorm, dzId);
      }
    }
    if (!dzId) continue;

    try {
      const top = await deezerGetArtistTopTracks(dzId, 8);
      for (const tr of top) {
        const key = normalizeTrackKey(sim.targetName, tr.title);
        const existingId = diskTrackIdByKey.get(key);
        const penalty = recentTrackKeys.has(key) ? REPEAT_PENALTY_FACTOR : 1.0;
        const artistPenalty = recentArtistNorms.has(sim.targetArtistNorm) ? 0.5 : 1.0;
        discoveryCandidates.push({
          source: existingId ? "local_similar" : "discovery",
          trackId: existingId,
          artistName: tr.artist || sim.targetName,
          artistNameNorm: sim.targetArtistNorm,
          title: tr.title,
          album: tr.album || "Single",
          duration: tr.duration || undefined,
          albumCoverUrl: tr.albumImage || undefined,
          score: sim.matchScore * penalty * artistPenalty * (0.85 + Math.random() * 0.3),
          trackKey: key,
        });
      }
    } catch (err: any) {
      console.warn(
        `[radio] Deezer top tracks falhou para "${sim.targetName}":`,
        err?.message || err,
      );
    }
  }

  if (discoverySimilars.length > 0 && discoveryCandidates.length === 0) {
    console.warn(
      `[radio] Nenhum candidato de descoberta encontrado para "${seedArtist.name}" (${discoverySimilars.length} similares consultados).`,
    );
  }

  // 5. Seleção balanceada + intercalação anti-adjacência
  const selected = selectRadioCandidates(
    seedCandidates,
    localSimilarCandidates,
    discoveryCandidates,
    seedNorm,
  );
  const ordered = interleaveByArtist(selected);

  const featuredArtists: string[] = [];
  const seenFeatured = new Set<string>([seedNorm]);
  for (const item of ordered) {
    if (!seenFeatured.has(item.artistNameNorm)) {
      seenFeatured.add(item.artistNameNorm);
      featuredArtists.push(item.artistName);
      if (featuredArtists.length >= 4) break;
    }
  }

  const now = nowSeconds();
  const radioId = existingRadio?.id || generateId();
  const pendingSlots = saveArtistRadioAndSlots({
    radioId,
    existing: Boolean(existingRadio),
    userId,
    artistId,
    contextKey,
    featuredArtists,
    ordered,
    now,
  });

  // Enfileirar jobs type = 'radio' fora da transação de criação de slots
  for (const { position, candidate } of pendingSlots) {
    const job = enqueueJob(userId, "radio", {
      type: "track",
      origin: "radio",
      radioId,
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
    setRadioSlotJobId(radioId, position, job.id);
  }

  recalculateRadioCounters(radioId);
  return buildRadioResponse(userId, artistId);
}
