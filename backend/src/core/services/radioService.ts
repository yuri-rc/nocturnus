import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  deezerSearchArtists,
  deezerGetRelatedArtists,
  deezerGetArtistTopTracks,
} from "../../infrastructure/providers/index.js";
import { enqueueJob } from "./jobQueueService.js";

const EMPTY_FETCH_COOLDOWN_SECONDS = 7 * 24 * 60 * 60; // 7 dias

const SIMILARITY_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 dias
const TARGET_RADIO_SIZE = 50;
const MAX_NEW_DOWNLOADS_PER_GENERATION = 20;
const MAX_TRACKS_PER_SIMILAR_ARTIST = 3;
const MAX_TRACKS_PER_SIMILAR_ARTIST_FALLBACK = 6;
const SEED_SHARE_TARGET = 12; // ~25%
const MAX_SEED_TRACKS = 16; // ~32% teto absoluto na compensação
const LOCAL_SIMILAR_TARGET = 18; // ~35%
const DISCOVERY_TARGET = 20; // ~40%
const REPEAT_PENALTY_FACTOR = 0.15;
const DEEZER_POOL_DELAY_MS = 120;

export interface SimilarArtistCandidate {
  targetArtistNorm: string;
  targetName: string;
  targetMbid: string | null;
  targetDeezerId: number | null;
  matchScore: number;
  provider: string;
}

export interface BlockedArtistRow {
  user_id: string;
  artist_name_norm: string;
  artist_name: string;
  mbid: string | null;
  deezer_id: number | null;
  created_at: number;
}

export interface CandidateTrack {
  source: "seed" | "local_similar" | "discovery";
  trackId?: string;
  artistName: string;
  artistNameNorm: string;
  title: string;
  album?: string;
  duration?: number;
  isrc?: string;
  albumCoverUrl?: string;
  score: number;
  trackKey: string;
}

export function normalizeArtistName(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTrackKey(artist: string, title: string): string {
  const a = normalizeArtistName(artist);
  const t = String(title || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*[\(\[]\s*(feat|ft|remaster(?:ed)?|live|deluxe|explicit|clean)[^\)\]]*[\)\]]/gi, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${a}::${t}`;
}

export function promoteTrackToLibrary(trackId: string): void {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.id, t.album_id, al.artist_id
       FROM tracks t
       LEFT JOIN albums al ON al.id = t.album_id
       WHERE t.id = ?`,
    )
    .get(trackId) as { id: string; album_id: string | null; artist_id: string | null } | undefined;

  if (!row) return;

  db.prepare("UPDATE tracks SET origin = 'library' WHERE id = ? AND origin != 'library'").run(row.id);
  if (row.album_id) {
    db.prepare("UPDATE albums SET origin = 'library' WHERE id = ? AND origin != 'library'").run(row.album_id);
  }
  if (row.artist_id) {
    db.prepare("UPDATE artists SET origin = 'library' WHERE id = ? AND origin != 'library'").run(row.artist_id);
  }
}

export function getBlockedArtists(
  userId: string,
  dbOverride?: ReturnType<typeof getDb>,
): BlockedArtistRow[] {
  const db = dbOverride ?? getDb();
  return db
    .prepare(
      `SELECT user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at
       FROM user_blocked_artists
       WHERE user_id = ?
       ORDER BY created_at DESC`,
    )
    .all(userId) as BlockedArtistRow[];
}

function getBlockedSet(
  userId: string,
  dbOverride?: ReturnType<typeof getDb>,
): {
  norms: Set<string>;
  mbids: Set<string>;
  deezerIds: Set<number>;
} {
  const rows = getBlockedArtists(userId, dbOverride);
  const norms = new Set<string>();
  const mbids = new Set<string>();
  const deezerIds = new Set<number>();
  for (const r of rows) {
    norms.add(r.artist_name_norm);
    if (r.mbid) mbids.add(r.mbid);
    if (r.deezer_id != null) deezerIds.add(Number(r.deezer_id));
  }
  return { norms, mbids, deezerIds };
}

export function isArtistBlocked(
  blocked: { norms: Set<string>; mbids: Set<string>; deezerIds: Set<number> },
  artistName: string,
  mbid?: string | null,
  deezerId?: number | null,
): boolean {
  const norm = normalizeArtistName(artistName);
  if (norm && blocked.norms.has(norm)) return true;
  if (mbid && blocked.mbids.has(mbid)) return true;
  if (deezerId != null && blocked.deezerIds.has(Number(deezerId))) return true;
  return false;
}

export function blockArtistForUser(
  userId: string,
  input: { artistName: string; mbid?: string | null; deezerId?: number | null },
): { blocked: BlockedArtistRow; removedRadioTracks: number } {
  const db = getDb();
  const cleanName = String(input.artistName || "").trim();
  const norm = normalizeArtistName(cleanName);
  if (!norm) {
    throw new Error("artistName is required");
  }

  // Enriquecer com mbid / deezer_id local se disponível
  const localArtist = db
    .prepare("SELECT mbid, deezer_id FROM artists WHERE LOWER(name) = LOWER(?) LIMIT 1")
    .get(cleanName) as { mbid: string | null; deezer_id: number | null } | undefined;

  const mbid = input.mbid ?? localArtist?.mbid ?? null;
  const deezerId = input.deezerId ?? localArtist?.deezer_id ?? null;
  const now = nowSeconds();

  db.prepare(
    `INSERT INTO user_blocked_artists (user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, artist_name_norm) DO UPDATE SET
       artist_name = excluded.artist_name,
       mbid = COALESCE(excluded.mbid, user_blocked_artists.mbid),
       deezer_id = COALESCE(excluded.deezer_id, user_blocked_artists.deezer_id)`,
  ).run(userId, norm, cleanName, mbid, deezerId, now);

  // Remover imediatamente faixas deste artista de todas as rádios ativas DO USUÁRIO ATUAL
  const affectedRadios = db
    .prepare(
      `SELECT DISTINCT ar.id AS radio_id
       FROM artist_radios ar
       JOIN artist_radio_tracks art ON art.radio_id = ar.id
       WHERE ar.user_id = ? AND art.artist_name_norm = ?`,
    )
    .all(userId, norm) as Array<{ radio_id: string }>;

  const delRes = db
    .prepare(
      `DELETE FROM artist_radio_tracks
       WHERE artist_name_norm = ?
         AND radio_id IN (SELECT id FROM artist_radios WHERE user_id = ?)`,
    )
    .run(norm, userId);

  for (const r of affectedRadios) {
    recalculateRadioCounters(r.radio_id);
  }

  // Remover também da Descobertas da Semana ativa do usuário atual (SPEC-28)
  let removedWeeklyTracks = 0;
  const hasWeeklyTable = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_discoveries'",
    )
    .get();
  if (hasWeeklyTable) {
    const userWeekly = db
      .prepare("SELECT id FROM weekly_discoveries WHERE user_id = ?")
      .get(userId) as { id: string } | undefined;
    if (userWeekly) {
      const pendingWeeklyJobs = db
        .prepare(
          `SELECT job_id FROM weekly_discovery_tracks
           WHERE discovery_id = ? AND artist_name_norm = ? AND status = 'pending' AND job_id IS NOT NULL`,
        )
        .all(userWeekly.id, norm) as Array<{ job_id: string }>;

      const weeklyDel = db
        .prepare(
          `DELETE FROM weekly_discovery_tracks
           WHERE discovery_id = ? AND artist_name_norm = ?`,
        )
        .run(userWeekly.id, norm);
      removedWeeklyTracks = weeklyDel.changes;

      if (pendingWeeklyJobs.length > 0) {
        const cancelStmt = db.prepare(
          `UPDATE jobs
           SET status = 'failed', error_message = 'Artist blocked by user', completed_at = ?
           WHERE id = ? AND status = 'pending'`,
        );
        for (const pj of pendingWeeklyJobs) {
          cancelStmt.run(now, pj.job_id);
        }
      }

      if (removedWeeklyTracks > 0) {
        const counts = db
          .prepare(
            `SELECT
               COUNT(*) AS total,
               SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_cnt,
               SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
               SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt
             FROM weekly_discovery_tracks
             WHERE discovery_id = ?`,
          )
          .get(userWeekly.id) as {
          total: number;
          ready_cnt: number | null;
          failed_cnt: number | null;
          pending_cnt: number | null;
        };
        const ready = counts?.ready_cnt || 0;
        const failed = counts?.failed_cnt || 0;
        const pending = counts?.pending_cnt || 0;
        const total = counts?.total || 0;
        const status =
          pending > 0 ? "generating" : ready > 0 ? "ready" : "failed";
        db.prepare(
          `UPDATE weekly_discoveries
           SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
           WHERE id = ?`,
        ).run(total, ready, failed, status, now, userWeekly.id);
      }
    }
  }

  const blocked = db
    .prepare(
      `SELECT user_id, artist_name_norm, artist_name, mbid, deezer_id, created_at
       FROM user_blocked_artists
       WHERE user_id = ? AND artist_name_norm = ?`,
    )
    .get(userId, norm) as BlockedArtistRow;

  return { blocked, removedRadioTracks: delRes.changes + removedWeeklyTracks };
}

export function unblockArtistForUser(userId: string, artistNameNorm: string): boolean {
  const db = getDb();
  const norm = normalizeArtistName(artistNameNorm) || artistNameNorm.trim().toLowerCase();
  const r = db
    .prepare("DELETE FROM user_blocked_artists WHERE user_id = ? AND artist_name_norm = ?")
    .run(userId, norm);
  return r.changes > 0;
}

async function resolveDeezerArtistId(artistName: string, artistId?: string): Promise<number | null> {
  const db = getDb();
  if (artistId) {
    const existing = db
      .prepare("SELECT deezer_id FROM artists WHERE id = ?")
      .get(artistId) as { deezer_id: number | null } | undefined;
    if (existing?.deezer_id) return Number(existing.deezer_id);
  }

  try {
    const candidates = await deezerSearchArtists(artistName, 5);
    if (!candidates.length) return null;
    const targetNorm = normalizeArtistName(artistName);
    const exact = candidates.find((c: any) => normalizeArtistName(c.name) === targetNorm);
    const picked = exact || candidates[0];
    const deezerId = Number(picked?.id);
    if (!Number.isFinite(deezerId) || deezerId <= 0) return null;

    if (artistId) {
      db.prepare("UPDATE artists SET deezer_id = ? WHERE id = ? AND deezer_id IS NULL").run(
        deezerId,
        artistId,
      );
    }
    return deezerId;
  } catch (err: any) {
    console.warn(`[radio] Falha ao resolver Deezer ID para "${artistName}":`, err?.message || err);
    return null;
  }
}

export async function getSimilarArtistsCached(
  artistName: string,
  artistId?: string,
  limit = 40,
): Promise<SimilarArtistCandidate[]> {
  const db = getDb();
  const sourceNorm = normalizeArtistName(artistName);
  if (!sourceNorm) return [];

  const minFetchedAt = nowSeconds() - SIMILARITY_CACHE_TTL_SECONDS;
  const cached = db
    .prepare(
      `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score, provider
       FROM artist_similarities
       WHERE source_artist_norm = ? AND fetched_at >= ?
       ORDER BY match_score DESC
       LIMIT ?`,
    )
    .all(sourceNorm, minFetchedAt, limit) as Array<{
    target_artist_norm: string;
    target_name: string;
    target_mbid: string | null;
    target_deezer_id: number | null;
    match_score: number;
    provider: string;
  }>;

  if (cached.length >= 5) {
    return cached.map((r) => ({
      targetArtistNorm: r.target_artist_norm,
      targetName: r.target_name,
      targetMbid: r.target_mbid,
      targetDeezerId: r.target_deezer_id,
      matchScore: r.match_score,
      provider: r.provider,
    }));
  }

  const now = nowSeconds();
  const state = db
    .prepare(
      `SELECT similarities_fetched_at
       FROM artist_enrichment_state
       WHERE artist_norm = ?`,
    )
    .get(sourceNorm) as { similarities_fetched_at: number | null } | undefined;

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
      provider: r.provider,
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
      provider: r.provider,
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
    console.warn(`[radio] Deezer related falhou para "${artistName}":`, err?.message || err);
  }

  const finalList = Array.from(resultsMap.values())
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, limit);

  const fetchedAt = nowSeconds();
  const tx = db.transaction((items: SimilarArtistCandidate[]) => {
    if (items.length > 0) {
      const upsert = db.prepare(
        `INSERT INTO artist_similarities (
           source_artist_norm, target_artist_norm, target_name,
           target_mbid, target_deezer_id, match_score, provider, fetched_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_artist_norm, target_artist_norm) DO UPDATE SET
           target_name = excluded.target_name,
           target_mbid = COALESCE(excluded.target_mbid, artist_similarities.target_mbid),
           target_deezer_id = COALESCE(excluded.target_deezer_id, artist_similarities.target_deezer_id),
           match_score = excluded.match_score,
           provider = excluded.provider,
           fetched_at = excluded.fetched_at`,
      );
      for (const it of items) {
        upsert.run(
          sourceNorm,
          it.targetArtistNorm,
          it.targetName,
          it.targetMbid,
          it.targetDeezerId,
          it.matchScore,
          it.provider,
          fetchedAt,
        );
      }
    }
    db.prepare(
      `INSERT INTO artist_enrichment_state (artist_norm, similarities_fetched_at)
       VALUES (?, ?)
       ON CONFLICT(artist_norm) DO UPDATE SET
         similarities_fetched_at = excluded.similarities_fetched_at`,
    ).run(sourceNorm, fetchedAt);
  });
  tx(finalList);

  return finalList;
}

function wouldBeValidSwap<T>(
  ordered: T[],
  i: number,
  j: number,
  getArtistNorm: (item: T) => string,
): boolean {
  const normAt = (idx: number): string => {
    if (idx === i) return getArtistNorm(ordered[j]);
    if (idx === j) return getArtistNorm(ordered[i]);
    return getArtistNorm(ordered[idx]);
  };

  for (const pos of [i, j]) {
    const cur = normAt(pos);
    if (pos - 1 >= 0 && cur === normAt(pos - 1)) return false;
    if (pos + 1 < ordered.length && cur === normAt(pos + 1)) return false;
  }
  return true;
}

/**
 * Distribui faixas proporcionalmente ao longo da fila por artista, evitando blocos
 * contíguos, alternância mecânica 1-em-1 e repetições consecutivas.
 */
export function interleaveByArtist<T>(
  items: T[],
  getArtistNorm: (item: T) => string = (item: any) => item.artistNameNorm || "",
): T[] {
  if (items.length <= 1) return [...items];

  const groups = new Map<string, T[]>();
  for (const item of items) {
    const norm = getArtistNorm(item);
    const list = groups.get(norm);
    if (list) {
      list.push(item);
    } else {
      groups.set(norm, [item]);
    }
  }

  const positioned: Array<{ item: T; pos: number }> = [];
  for (const group of groups.values()) {
    // Embaralhamento interno por artista para variar a ordem entre gerações
    for (let k = group.length - 1; k > 0; k--) {
      const r = Math.floor(Math.random() * (k + 1));
      [group[k], group[r]] = [group[r], group[k]];
    }

    const count = group.length;
    const phase = 0.2 + Math.random() * 0.6;
    for (let i = 0; i < count; i++) {
      const jitter = (Math.random() * 2 - 1) * 0.18;
      const pos = (i + phase + jitter) / count;
      positioned.push({ item: group[i], pos });
    }
  }

  positioned.sort((a, b) => a.pos - b.pos);
  const ordered = positioned.map((p) => p.item);

  // Passo curto de segurança anti-adjacência
  for (let i = 1; i < ordered.length; i++) {
    if (getArtistNorm(ordered[i]) !== getArtistNorm(ordered[i - 1])) continue;
    for (let j = 0; j < ordered.length; j++) {
      if (j === i || j === i - 1) continue;
      if (wouldBeValidSwap(ordered, i, j, getArtistNorm)) {
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        break;
      }
    }
  }

  return ordered;
}

function buildRadioResponse(userId: string, artistId: string) {
  const db = getDb();
  const radio = db
    .prepare("SELECT * FROM artist_radios WHERE user_id = ? AND artist_id = ?")
    .get(userId, artistId) as any;

  if (!radio) {
    return { radio: null, tracks: [] };
  }

  const artist = db
    .prepare("SELECT id, name, cover_path FROM artists WHERE id = ?")
    .get(artistId) as { id: string; name: string; cover_path: string | null } | undefined;

  const rows = db
    .prepare(
      `SELECT art.position, art.track_id, art.job_id, art.status AS slot_status,
              art.artist_name AS slot_artist_name, art.artist_name_norm, art.track_title,
              t.id, t.album_id, t.title, t.file_path, t.track_number, t.duration,
              t.isrc, t.cover_path, t.artist_name, t.origin,
              al.title AS album_title, al.year AS album_year, al.cover_path AS album_cover,
              al.artist_id AS track_artist_id, ar.name AS album_artist_name, ar.cover_path AS artist_cover
       FROM artist_radio_tracks art
       LEFT JOIN tracks t ON t.id = art.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE art.radio_id = ? AND art.status = 'ready' AND t.id IS NOT NULL AND t.file_path IS NOT NULL
       ORDER BY art.position ASC`,
    )
    .all(radio.id) as any[];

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

export function getArtistRadio(userId: string, artistId: string) {
  return buildRadioResponse(userId, artistId);
}

export function recalculateRadioCounters(radioId: string): void {
  const db = getDb();
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_cnt,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt
       FROM artist_radio_tracks
       WHERE radio_id = ?`,
    )
    .get(radioId) as {
    total: number;
    ready_cnt: number | null;
    failed_cnt: number | null;
    pending_cnt: number | null;
  };

  const ready = counts?.ready_cnt || 0;
  const failed = counts?.failed_cnt || 0;
  const pending = counts?.pending_cnt || 0;
  const total = counts?.total || 0;

  let status: "generating" | "ready" | "failed" = "generating";
  if (pending === 0) {
    status = ready > 0 ? "ready" : "failed";
  }

  db.prepare(
    `UPDATE artist_radios
     SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(total, ready, failed, status, nowSeconds(), radioId);
}

export function onRadioTrackReady(jobId: string, trackId: string): void {
  const db = getDb();
  const slot = db
    .prepare("SELECT radio_id, position FROM artist_radio_tracks WHERE job_id = ?")
    .get(jobId) as { radio_id: string; position: number } | undefined;

  if (!slot) return;

  db.prepare(
    `UPDATE artist_radio_tracks
     SET track_id = ?, status = 'ready'
     WHERE radio_id = ? AND position = ?`,
  ).run(trackId, slot.radio_id, slot.position);

  recalculateRadioCounters(slot.radio_id);
}

export function onRadioTrackFailed(jobId: string): void {
  const db = getDb();
  const slot = db
    .prepare("SELECT radio_id, position FROM artist_radio_tracks WHERE job_id = ?")
    .get(jobId) as { radio_id: string; position: number } | undefined;

  if (!slot) return;

  db.prepare(
    `UPDATE artist_radio_tracks
     SET status = 'failed'
     WHERE radio_id = ? AND position = ?`,
  ).run(slot.radio_id, slot.position);

  recalculateRadioCounters(slot.radio_id);
}

/**
 * Seleciona até TARGET_RADIO_SIZE faixas balanceadas entre semente, similares locais
 * e descobertas, aplicando compensação progressiva por artista similar antes de
 * ampliar a semente até o teto absoluto MAX_SEED_TRACKS.
 */
export function selectRadioCandidates(
  seedCandidates: CandidateTrack[],
  localSimilarCandidates: CandidateTrack[],
  discoveryCandidates: CandidateTrack[],
  seedNorm: string,
): CandidateTrack[] {
  const selected: CandidateTrack[] = [];
  const usedTrackKeys = new Set<string>();
  const countPerArtist = new Map<string, number>();
  let newDownloadsCount = 0;

  const trySelectFrom = (
    pool: CandidateTrack[],
    maxToAdd: number,
    perArtistCap: number,
  ) => {
    if (maxToAdd <= 0 || selected.length >= TARGET_RADIO_SIZE) return;
    const sorted = [...pool].sort((a, b) => b.score - a.score);
    let added = 0;
    for (const c of sorted) {
      if (added >= maxToAdd || selected.length >= TARGET_RADIO_SIZE) break;
      if (usedTrackKeys.has(c.trackKey)) continue;
      if (c.artistNameNorm !== seedNorm) {
        const cur = countPerArtist.get(c.artistNameNorm) || 0;
        if (cur >= perArtistCap) continue;
      }
      if (!c.trackId && newDownloadsCount >= MAX_NEW_DOWNLOADS_PER_GENERATION) {
        continue;
      }
      usedTrackKeys.add(c.trackKey);
      countPerArtist.set(c.artistNameNorm, (countPerArtist.get(c.artistNameNorm) || 0) + 1);
      if (!c.trackId) newDownloadsCount++;
      selected.push(c);
      added++;
    }
  };

  // Rodada principal (limites padrão)
  trySelectFrom(seedCandidates, SEED_SHARE_TARGET, SEED_SHARE_TARGET);
  trySelectFrom(localSimilarCandidates, LOCAL_SIMILAR_TARGET, MAX_TRACKS_PER_SIMILAR_ARTIST);
  trySelectFrom(discoveryCandidates, DISCOVERY_TARGET, MAX_TRACKS_PER_SIMILAR_ARTIST);

  // Compensação Nível 1 (mantendo 3/artista)
  if (selected.length < TARGET_RADIO_SIZE) {
    trySelectFrom(
      localSimilarCandidates,
      TARGET_RADIO_SIZE - selected.length,
      MAX_TRACKS_PER_SIMILAR_ARTIST,
    );
  }
  if (selected.length < TARGET_RADIO_SIZE) {
    trySelectFrom(
      discoveryCandidates,
      TARGET_RADIO_SIZE - selected.length,
      MAX_TRACKS_PER_SIMILAR_ARTIST,
    );
  }

  // Compensação Nível 2 (ampliando gradualmente o teto de similares de 4 até 6)
  for (
    let cap = MAX_TRACKS_PER_SIMILAR_ARTIST + 1;
    cap <= MAX_TRACKS_PER_SIMILAR_ARTIST_FALLBACK && selected.length < TARGET_RADIO_SIZE;
    cap++
  ) {
    trySelectFrom(localSimilarCandidates, TARGET_RADIO_SIZE - selected.length, cap);
    if (selected.length < TARGET_RADIO_SIZE) {
      trySelectFrom(discoveryCandidates, TARGET_RADIO_SIZE - selected.length, cap);
    }
  }

  // Compensação Nível 3 (semente com teto rígido MAX_SEED_TRACKS, salvo ausência total de similares)
  if (selected.length < TARGET_RADIO_SIZE) {
    const hasValidSimilars =
      localSimilarCandidates.length > 0 || discoveryCandidates.length > 0;
    const seedCap = hasValidSimilars ? MAX_SEED_TRACKS : TARGET_RADIO_SIZE;
    const seedUsed = countPerArtist.get(seedNorm) || 0;
    const remainingSeedQuota = Math.max(0, seedCap - seedUsed);
    trySelectFrom(
      seedCandidates,
      Math.min(TARGET_RADIO_SIZE - selected.length, remainingSeedQuota),
      seedCap,
    );
  }

  return selected;
}

export async function generateArtistRadio(userId: string, artistId: string) {
  const db = getDb();
  const seedArtist = db
    .prepare("SELECT id, name, cover_path, mbid, deezer_id FROM artists WHERE id = ?")
    .get(artistId) as
    | { id: string; name: string; cover_path: string | null; mbid: string | null; deezer_id: number | null }
    | undefined;

  if (!seedArtist) {
    const err: any = new Error("Artist not found");
    err.statusCode = 404;
    throw err;
  }

  const existingRadio = db
    .prepare("SELECT * FROM artist_radios WHERE user_id = ? AND artist_id = ?")
    .get(userId, artistId) as any;

  if (existingRadio?.status === "generating") {
    const err: any = new Error("Radio generation already in progress");
    err.statusCode = 409;
    throw err;
  }

  const contextKey = `artist:${artistId}`;
  const blocked = getBlockedSet(userId);
  const seedNorm = normalizeArtistName(seedArtist.name);

  // Histórico anti-repetição para este usuário + artista semente
  const historyRows = db
    .prepare(
      `SELECT track_key, artist_name_norm, used_at
       FROM radio_history
       WHERE user_id = ? AND context_key = ?
       ORDER BY used_at DESC
       LIMIT 200`,
    )
    .all(userId, contextKey) as Array<{
    track_key: string;
    artist_name_norm: string;
    used_at: number;
  }>;

  const recentTrackKeys = new Set(historyRows.map((h) => h.track_key));
  const recentArtistNorms = new Set(
    historyRows.filter((h) => h.artist_name_norm !== seedNorm).map((h) => h.artist_name_norm),
  );

  // 1. Buscar similares (cache 30 dias -> Last.fm -> Deezer)
  const rawSimilars = await getSimilarArtistsCached(seedArtist.name, seedArtist.id, 40);
  const validSimilars = rawSimilars.filter(
    (s) => !isArtistBlocked(blocked, s.targetName, s.targetMbid, s.targetDeezerId),
  );

  // 2. Pool A: Faixas do Artista Semente já presentes localmente (~25%)
  const seedLocalRows = db
    .prepare(
      `SELECT t.id, t.title, t.duration, t.isrc, COALESCE(t.artist_name, ar.name) AS artist_name,
              al.title AS album_title, COALESCE(t.play_count, 0) AS play_count
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE al.artist_id = ? AND t.file_path IS NOT NULL`,
    )
    .all(artistId) as any[];

  const seedCandidates: CandidateTrack[] = seedLocalRows.map((t) => {
    const key = normalizeTrackKey(seedArtist.name, t.title);
    const playBoost = t.play_count > 0 ? 0.9 : 0.75; // mistura hits e menos ouvidas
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
  });

  // 3. Pool B: Artistas similares que já existem na biblioteca local (~35%)
  const allLocalArtists = db
    .prepare("SELECT id, name FROM artists WHERE origin = 'library'")
    .all() as Array<{ id: string; name: string }>;
  const localArtistByNorm = new Map<string, { id: string; name: string }>();
  for (const a of allLocalArtists) {
    localArtistByNorm.set(normalizeArtistName(a.name), a);
  }

  const localSimilarCandidates: CandidateTrack[] = [];
  const discoverySimilars: SimilarArtistCandidate[] = [];

  for (const sim of validSimilars) {
    const localMatch = localArtistByNorm.get(sim.targetArtistNorm);
    if (localMatch) {
      const tracks = db
        .prepare(
          `SELECT t.id, t.title, t.duration, t.isrc, COALESCE(t.artist_name, ar.name) AS artist_name,
                  al.title AS album_title, COALESCE(t.play_count, 0) AS play_count
           FROM tracks t
           JOIN albums al ON al.id = t.album_id
           JOIN artists ar ON ar.id = al.artist_id
           WHERE al.artist_id = ? AND t.file_path IS NOT NULL`,
        )
        .all(localMatch.id) as any[];

      if (tracks.length > 0) {
        for (const t of tracks) {
          const key = normalizeTrackKey(localMatch.name, t.title);
          const trackPenalty = recentTrackKeys.has(key) ? REPEAT_PENALTY_FACTOR : 1.0;
          const artistPenalty = recentArtistNorms.has(sim.targetArtistNorm) ? 0.5 : 1.0;
          const jitter = 0.85 + Math.random() * 0.3;
          localSimilarCandidates.push({
            source: "local_similar",
            trackId: t.id,
            artistName: t.artist_name || localMatch.name,
            artistNameNorm: sim.targetArtistNorm,
            title: t.title,
            album: t.album_title,
            duration: t.duration || undefined,
            isrc: t.isrc || undefined,
            score: sim.matchScore * trackPenalty * artistPenalty * jitter,
            trackKey: key,
          });
        }
      } else {
        discoverySimilars.push(sim);
      }
    } else {
      discoverySimilars.push(sim);
    }
  }

  // Índice de todas as faixas já presentes em disco (library ou radio) para evitar redownload
  const existingDiskTracks = db
    .prepare(
      `SELECT t.id, t.title, COALESCE(t.artist_name, ar.name) AS artist_name
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL`,
    )
    .all() as Array<{ id: string; title: string; artist_name: string }>;

  const diskTrackIdByKey = new Map<string, string>();
  for (const t of existingDiskTracks) {
    diskTrackIdByKey.set(normalizeTrackKey(t.artist_name, t.title), t.id);
  }

  // 4. Pool C: Descobertas novas via Deezer (teto rígido de MAX_NEW_DOWNLOADS_PER_GENERATION)
  const discoveryCandidates: CandidateTrack[] = [];
  const discoverySourceArtists = [...discoverySimilars].sort((a, b) => {
    const pa = recentArtistNorms.has(a.targetArtistNorm) ? REPEAT_PENALTY_FACTOR : 1.0;
    const pb = recentArtistNorms.has(b.targetArtistNorm) ? REPEAT_PENALTY_FACTOR : 1.0;
    return b.matchScore * pb - a.matchScore * pa;
  });

  const cacheTargetDeezerId = db.prepare(
    "UPDATE artist_similarities SET target_deezer_id = ? WHERE target_artist_norm = ? AND target_deezer_id IS NULL",
  );

  for (let idx = 0; idx < discoverySourceArtists.length; idx++) {
    if (discoveryCandidates.length >= 45) break;
    const sim = discoverySourceArtists[idx];
    let addedForArtist = 0;

    if (idx > 0) {
      await new Promise((r) => setTimeout(r, DEEZER_POOL_DELAY_MS));
    }

    let dzId = sim.targetDeezerId;
    if (!dzId) {
      dzId = await resolveDeezerArtistId(sim.targetName);
      if (dzId) {
        sim.targetDeezerId = dzId;
        cacheTargetDeezerId.run(dzId, sim.targetArtistNorm);
      }
    }

    if (dzId) {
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
          addedForArtist++;
        }
      } catch (err: any) {
        console.warn(`[radio] Deezer top tracks falhou para "${sim.targetName}":`, err?.message || err);
      }
    }
  }

  if (discoverySimilars.length > 0 && discoveryCandidates.length === 0) {
    console.warn(
      `[radio] Nenhum candidato de descoberta encontrado para "${seedArtist.name}" (${discoverySimilars.length} similares consultados).`,
    );
  }

  // 5. Seleção balanceada com teto por artista similar, teto da semente e teto de novos downloads
  const selected = selectRadioCandidates(
    seedCandidates,
    localSimilarCandidates,
    discoveryCandidates,
    seedNorm,
  );

  // Intercalar para nunca tocar duas faixas do mesmo artista seguidas
  const ordered = interleaveByArtist(selected);

  // Artistas similares em destaque para subtítulo do card ("Com X, Y e mais")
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

  // Persistir rádio e faixas; enfileirar downloads com type = 'radio' para faixas novas
  const pendingSlots: Array<{ position: number; candidate: CandidateTrack }> = [];

  const saveTx = db.transaction(() => {
    if (!existingRadio) {
      db.prepare(
        `INSERT INTO artist_radios (
           id, user_id, artist_id, status, target_count, ready_count, failed_count,
           featured_artists_json, generated_at, updated_at
         ) VALUES (?, ?, ?, 'generating', ?, 0, 0, ?, ?, ?)`,
      ).run(radioId, userId, artistId, ordered.length, JSON.stringify(featuredArtists), now, now);
    } else {
      db.prepare("DELETE FROM artist_radio_tracks WHERE radio_id = ?").run(radioId);
      db.prepare(
        `UPDATE artist_radios
         SET status = 'generating', target_count = ?, ready_count = 0, failed_count = 0,
             featured_artists_json = ?, generated_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(ordered.length, JSON.stringify(featuredArtists), now, now, radioId);
    }

    const insertSlot = db.prepare(
      `INSERT INTO artist_radio_tracks (
         radio_id, position, track_id, job_id, status, artist_name, artist_name_norm, track_title
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const upsertHistory = db.prepare(
      `INSERT INTO radio_history (user_id, context_key, track_key, artist_name_norm, used_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, context_key, track_key) DO UPDATE SET used_at = excluded.used_at`,
    );

    ordered.forEach((cand, idx) => {
      if (cand.trackId) {
        insertSlot.run(
          radioId,
          idx,
          cand.trackId,
          null,
          "ready",
          cand.artistName,
          cand.artistNameNorm,
          cand.title,
        );
      } else {
        insertSlot.run(
          radioId,
          idx,
          null,
          null,
          "pending",
          cand.artistName,
          cand.artistNameNorm,
          cand.title,
        );
        pendingSlots.push({ position: idx, candidate: cand });
      }

      upsertHistory.run(userId, contextKey, cand.trackKey, cand.artistNameNorm, now);
    });
  });

  saveTx();

  // Enfileirar jobs type = 'radio' fora da transação de criação de slots
  const updateSlotJob = db.prepare(
    "UPDATE artist_radio_tracks SET job_id = ? WHERE radio_id = ? AND position = ?",
  );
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
    updateSlotJob.run(job.id, radioId, position);
  }

  recalculateRadioCounters(radioId);
  return buildRadioResponse(userId, artistId);
}

export function saveArtistRadioAsPlaylist(
  userId: string,
  artistId: string,
  customName?: string,
) {
  const db = getDb();
  const radio = db
    .prepare("SELECT * FROM artist_radios WHERE user_id = ? AND artist_id = ?")
    .get(userId, artistId) as any;

  if (!radio) {
    const err: any = new Error("Radio not found");
    err.statusCode = 404;
    throw err;
  }

  const artist = db
    .prepare("SELECT id, name FROM artists WHERE id = ?")
    .get(artistId) as { id: string; name: string } | undefined;

  const readyTracks = db
    .prepare(
      `SELECT art.track_id
       FROM artist_radio_tracks art
       JOIN tracks t ON t.id = art.track_id
       WHERE art.radio_id = ? AND art.status = 'ready' AND t.file_path IS NOT NULL
       ORDER BY art.position ASC`,
    )
    .all(radio.id) as Array<{ track_id: string }>;

  if (readyTracks.length === 0) {
    const err: any = new Error("No ready tracks to save");
    err.statusCode = 400;
    throw err;
  }

  const playlistId = generateId();
  const name =
    String(customName || "").trim() ||
    `Rádio de ${artist?.name || "Artista"}`;
  const now = nowSeconds();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO playlists (id, user_id, name, description, cover_path, is_radio, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(playlistId, userId, name, `Salva a partir da Rádio de ${artist?.name || "Artista"}`, null, now);

    const insertPt = db.prepare(
      `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at)
       VALUES (?, ?, ?, ?)`,
    );

    readyTracks.forEach((row, idx) => {
      insertPt.run(playlistId, row.track_id, idx, now);
      promoteTrackToLibrary(row.track_id);
    });
  });

  tx();

  const created = db
    .prepare("SELECT * FROM playlists WHERE id = ?")
    .get(playlistId) as any;

  return {
    ...created,
    track_count: readyTracks.length,
  };
}

interface AutoplayTrackRow {
  id: string;
  album_id: string | null;
  artist_name: string | null;
  artist_cover: string | null;
  album_title: string | null;
  last_played_at: number | null;
  _artist_mbid?: string | null;
  _artist_deezer_id?: number | null;
  [key: string]: any;
}

function stripInternalAutoplayFields(row: AutoplayTrackRow): Record<string, any> {
  const { _artist_mbid, _artist_deezer_id, ...clean } = row;
  return clean;
}

const AUTOPLAY_MAX_SEEDS = 100;
const AUTOPLAY_MAX_EXCLUDE = 5000;
const AUTOPLAY_MAX_SEED_ARTISTS = 15;
const AUTOPLAY_MAX_PER_ARTIST = 2;
const AUTOPLAY_WARMUP_MAX_PER_REQ = 2;
const AUTOPLAY_ON_DEMAND_WARMUP_TIMEOUT_MS = 2500;
const AUTOPLAY_REVERSE_SIMILARITY_WEIGHT = 0.75;
const AUTOPLAY_SECOND_DEGREE_WEIGHT = 0.45;
const AUTOPLAY_SQL_CHUNK = 500;

export async function getAutoplayTracks(
  userId: string,
  seedTrackIdsInput: string | string[],
  excludeIds: string[] = [],
  limit = 10,
  dbOverride?: ReturnType<typeof getDb>,
): Promise<Array<Record<string, any>>> {
  const db = dbOverride ?? getDb();
  const safeLimit = Math.max(1, Math.min(20, Math.floor(Number(limit) || 10)));

  const rawSeeds = Array.isArray(seedTrackIdsInput)
    ? seedTrackIdsInput
    : [seedTrackIdsInput];
  const seedTrackIds: string[] = [];
  const seedTrackIdSet = new Set<string>();
  for (const raw of rawSeeds) {
    const id = String(raw || "").trim();
    if (!id || seedTrackIdSet.has(id)) continue;
    seedTrackIdSet.add(id);
    seedTrackIds.push(id);
    if (seedTrackIds.length >= AUTOPLAY_MAX_SEEDS) break;
  }

  if (seedTrackIds.length === 0) {
    return [];
  }

  const cleanExclude: string[] = [];
  const excludeSet = new Set<string>();
  for (const raw of excludeIds) {
    const id = String(raw || "").trim();
    if (!id || excludeSet.has(id)) continue;
    excludeSet.add(id);
    cleanExclude.push(id);
    if (cleanExclude.length >= AUTOPLAY_MAX_EXCLUDE) break;
  }
  for (const sid of seedTrackIds) {
    excludeSet.add(sid);
  }

  // Montar excludeTrackKeys em chunks de 500 para deduplicar versões deluxe/coletâneas
  const excludeTrackKeys = new Set<string>();
  const allExcludedIds = Array.from(excludeSet);
  for (let i = 0; i < allExcludedIds.length; i += AUTOPLAY_SQL_CHUNK) {
    const chunk = allExcludedIds.slice(i, i + AUTOPLAY_SQL_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = db
      .prepare(
        `SELECT t.title, COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id IN (${placeholders})`,
      )
      .all(...chunk) as Array<{ title: string | null; artist_name: string | null }>;
    for (const r of rows) {
      const key = normalizeTrackKey(r.artist_name || "", r.title || "");
      if (key) excludeTrackKeys.add(key);
    }
  }

  // Extrair perfil do contexto original (seedTrackIds) em lote
  interface SeedArtistProfile {
    artistNorm: string;
    artistName: string;
    artistId: string | null;
    count: number;
    weight: number;
    albumIds: Set<string>;
  }
  const seedArtistMap = new Map<string, SeedArtistProfile>();
  const seedAlbumIds = new Set<string>();

  for (let i = 0; i < seedTrackIds.length; i += AUTOPLAY_SQL_CHUNK) {
    const chunk = seedTrackIds.slice(i, i + AUTOPLAY_SQL_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const seedRows = db
      .prepare(
        `SELECT t.id, t.album_id, COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.id AS artist_id
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id IN (${placeholders})`,
      )
      .all(...chunk) as Array<{
      id: string;
      album_id: string | null;
      artist_name: string | null;
      artist_id: string | null;
    }>;

    for (const row of seedRows) {
      if (row.album_id) seedAlbumIds.add(row.album_id);
      const artistName = row.artist_name?.trim() || "";
      const artistNorm = normalizeArtistName(artistName);
      if (!artistNorm) continue;

      let entry = seedArtistMap.get(artistNorm);
      if (!entry) {
        entry = {
          artistNorm,
          artistName,
          artistId: row.artist_id || null,
          count: 0,
          weight: 0,
          albumIds: new Set<string>(),
        };
        seedArtistMap.set(artistNorm, entry);
      }
      entry.count += 1;
      if (!entry.artistId && row.artist_id) {
        entry.artistId = row.artist_id;
      }
      if (row.album_id) {
        entry.albumIds.add(row.album_id);
      }
    }
  }

  // Calcular pesos sqrt(count), selecionar top 15 e normalizar soma = 1.0
  const seedArtistsAll = Array.from(seedArtistMap.values()).map((a) => ({
    ...a,
    weight: Math.sqrt(a.count),
  }));
  seedArtistsAll.sort((a, b) => b.weight - a.weight);
  const topSeedArtists = seedArtistsAll.slice(0, AUTOPLAY_MAX_SEED_ARTISTS);
  const weightSum = topSeedArtists.reduce((acc, a) => acc + a.weight, 0);
  if (weightSum > 0) {
    for (const a of topSeedArtists) {
      a.weight = a.weight / weightSum;
    }
  }

  const blocked = getBlockedSet(userId, db);
  const picked: AutoplayTrackRow[] = [];
  const pickedIds = new Set<string>();
  const perArtistCount = new Map<string, number>();

  const isEligible = (row: AutoplayTrackRow): boolean => {
    if (!row.id || excludeSet.has(row.id) || pickedIds.has(row.id)) return false;
    const key = normalizeTrackKey(row.artist_name || "", row.title || "");
    if (key && excludeTrackKeys.has(key)) return false;
    if (
      isArtistBlocked(
        blocked,
        row.artist_name || "",
        row._artist_mbid,
        row._artist_deezer_id,
      )
    ) {
      return false;
    }
    return true;
  };

  const acceptRow = (row: AutoplayTrackRow) => {
    picked.push(row);
    pickedIds.add(row.id);
    const key = normalizeTrackKey(row.artist_name || "", row.title || "");
    if (key) excludeTrackKeys.add(key);
    const norm = normalizeArtistName(row.artist_name || "");
    if (norm) {
      perArtistCount.set(norm, (perArtistCount.get(norm) ?? 0) + 1);
    }
  };

  const baseSelect = `
    SELECT t.*, al.title AS album_title,
           COALESCE(t.artist_name, ar.name) AS artist_name,
           ar.cover_path AS artist_cover,
           ar.mbid AS _artist_mbid,
           ar.deezer_id AS _artist_deezer_id
    FROM tracks t
    LEFT JOIN albums al ON al.id = t.album_id
    LEFT JOIN artists ar ON ar.id = al.artist_id
  `;

  // Passo 0: Aquecimento sob demanda com timeout curto (apenas quando !dbOverride)
  if (!dbOverride && topSeedArtists.length > 0) {
    try {
      const now = nowSeconds();
      const minValid = now - EMPTY_FETCH_COOLDOWN_SECONDS;
      const seedNorms = topSeedArtists.map((s) => s.artistNorm);
      const placeholders = seedNorms.map(() => "?").join(", ");
      const stateRows = db
        .prepare(
          `SELECT artist_norm, similarities_fetched_at
           FROM artist_enrichment_state
           WHERE artist_norm IN (${placeholders})`,
        )
        .all(...seedNorms) as Array<{
        artist_norm: string;
        similarities_fetched_at: number | null;
      }>;
      const stateMap = new Map(stateRows.map((r) => [r.artist_norm, r]));

      const warmupTargets: Array<{ artistName: string; artistId: string | null }> = [];
      for (const s of topSeedArtists) {
        if (warmupTargets.length >= AUTOPLAY_WARMUP_MAX_PER_REQ) break;
        const st = stateMap.get(s.artistNorm);
        const hasSims = Boolean(st?.similarities_fetched_at && st.similarities_fetched_at >= minValid);
        if (!hasSims) {
          warmupTargets.push({ artistName: s.artistName, artistId: s.artistId });
        }
      }

      if (warmupTargets.length > 0) {
        const warmupPromises = warmupTargets.map((target) =>
          getSimilarArtistsCached(target.artistName, target.artistId || undefined, 40),
        );
        await Promise.race([
          Promise.allSettled(warmupPromises),
          new Promise<void>((resolve) =>
            setTimeout(resolve, AUTOPLAY_ON_DEMAND_WARMUP_TIMEOUT_MS),
          ),
        ]);
      }
    } catch {
      // Nunca interromper autoplay por falha no warmup
    }
  }

  // Nível 1: Grafo de Similaridade (1º grau direto + 1º grau reverso + 2º grau)
  if (topSeedArtists.length > 0) {
    const minFetchedAt = nowSeconds() - SIMILARITY_CACHE_TTL_SECONDS;
    const seedNorms = topSeedArtists.map((s) => s.artistNorm);
    const placeholders = seedNorms.map(() => "?").join(", ");
    const seedByNorm = new Map(topSeedArtists.map((s) => [s.artistNorm, s]));

    const localArtistRows = db
      .prepare(
        `SELECT DISTINCT COALESCE(t.artist_name, ar.name) AS name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.file_path IS NOT NULL`,
      )
      .all() as Array<{ name: string | null }>;
    const localArtistNorms = new Set<string>();
    for (const r of localArtistRows) {
      const norm = normalizeArtistName(r.name || "");
      if (norm) localArtistNorms.add(norm);
    }

    const directRows = db
      .prepare(
        `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
         FROM artist_similarities
         WHERE source_artist_norm IN (${placeholders}) AND fetched_at >= ?
         ORDER BY match_score DESC`,
      )
      .all(...seedNorms, minFetchedAt) as Array<{
      source_artist_norm: string;
      target_artist_norm: string;
      target_name: string;
      target_mbid: string | null;
      target_deezer_id: number | null;
      match_score: number;
    }>;

    const reverseRows = db
      .prepare(
        `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
         FROM artist_similarities
         WHERE target_artist_norm IN (${placeholders}) AND fetched_at >= ?
         ORDER BY match_score DESC`,
      )
      .all(...seedNorms, minFetchedAt) as Array<{
      source_artist_norm: string;
      target_artist_norm: string;
      target_name: string;
      target_mbid: string | null;
      target_deezer_id: number | null;
      match_score: number;
    }>;

    const aggMap = new Map<
      string,
      { rawScore: number; matchedSeeds: Set<string> }
    >();
    const addContribution = (targetNorm: string, seedNorm: string, contribution: number) => {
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
        { seedNorm: string; seedWeight: number; targetNorm: string; scores: number[] }
      >();

      for (let i = 0; i < neighborNorms.length; i += AUTOPLAY_SQL_CHUNK) {
        const chunk = neighborNorms.slice(i, i + AUTOPLAY_SQL_CHUNK);
        const ph = chunk.map(() => "?").join(", ");
        const bridgeRows = db
          .prepare(
            `SELECT source_artist_norm, target_artist_norm, target_name, target_mbid, target_deezer_id, match_score
             FROM artist_similarities
             WHERE (target_artist_norm IN (${ph}) OR source_artist_norm IN (${ph}))
               AND fetched_at >= ?`,
          )
          .all(...chunk, ...chunk, minFetchedAt) as Array<{
          source_artist_norm: string;
          target_artist_norm: string;
          target_name: string;
          target_mbid: string | null;
          target_deezer_id: number | null;
          match_score: number;
        }>;

        for (const br of bridgeRows) {
          // A -> X <- B
          const neighborsFromTarget = seedNeighbors.get(br.target_artist_norm);
          if (
            neighborsFromTarget &&
            localArtistNorms.has(br.source_artist_norm) &&
            br.source_artist_norm !== br.target_artist_norm &&
            !isArtistBlocked(blocked, br.source_artist_norm)
          ) {
            for (const sn of neighborsFromTarget) {
              if (br.source_artist_norm === sn.seedNorm) continue;
              const pairKey = `${sn.seedNorm}::${br.source_artist_norm}`;
              let entry = secondDegreeBridges.get(pairKey);
              if (!entry) {
                entry = {
                  seedNorm: sn.seedNorm,
                  seedWeight: sn.seedWeight,
                  targetNorm: br.source_artist_norm,
                  scores: [],
                };
                secondDegreeBridges.set(pairKey, entry);
              }
              entry.scores.push(
                AUTOPLAY_SECOND_DEGREE_WEIGHT *
                  Math.sqrt(sn.scoreAX * br.match_score) *
                  sn.seedWeight,
              );
            }
          }

          // A -> X -> B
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
            for (const sn of neighborsFromSource) {
              if (br.target_artist_norm === sn.seedNorm) continue;
              const pairKey = `${sn.seedNorm}::${br.target_artist_norm}`;
              let entry = secondDegreeBridges.get(pairKey);
              if (!entry) {
                entry = {
                  seedNorm: sn.seedNorm,
                  seedWeight: sn.seedWeight,
                  targetNorm: br.target_artist_norm,
                  scores: [],
                };
                secondDegreeBridges.set(pairKey, entry);
              }
              entry.scores.push(
                AUTOPLAY_SECOND_DEGREE_WEIGHT *
                  Math.sqrt(sn.scoreAX * br.match_score) *
                  sn.seedWeight,
              );
            }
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
      if (singleSeedArtist && seedByNorm.has(targetNorm)) {
        continue; // Artista único entra no Nível 3
      }
      const intersectionBonus = 1 + 0.35 * (agg.matchedSeeds.size - 1);
      let finalScore = agg.rawScore * intersectionBonus;
      if (!singleSeedArtist && seedByNorm.has(targetNorm)) {
        finalScore *= 0.6; // Prioriza descoberta antes de repetir artistas já na semente
      }
      if (finalScore > 0) {
        similarScoreMap.set(targetNorm, finalScore);
      }
    }

    if (similarScoreMap.size > 0) {
      const now = nowSeconds();
      const candidates = db
        .prepare(
          `${baseSelect}
           WHERE t.file_path IS NOT NULL
           ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()`,
        )
        .all() as AutoplayTrackRow[];

      const scored = candidates
        .filter((row) => {
          if (!isEligible(row)) return false;
          const norm = normalizeArtistName(row.artist_name || "");
          return similarScoreMap.has(norm);
        })
        .map((row) => {
          const norm = normalizeArtistName(row.artist_name || "");
          const baseScore = similarScoreMap.get(norm) ?? 0;
          const lastPlayed = row.last_played_at ?? 0;
          const ageDays = lastPlayed > 0 ? Math.max(0, (now - lastPlayed) / 86400) : 999;
          const freshness = lastPlayed === 0 ? 1.0 : Math.min(1.0, 0.4 + (ageDays / 30) * 0.6);
          const jitter = 0.88 + Math.random() * 0.24;
          return {
            row,
            rankScore: baseScore * freshness * jitter,
          };
        })
        .sort((a, b) => b.rankScore - a.rankScore);

      for (const item of scored) {
        if (picked.length >= safeLimit) break;
        if (!isEligible(item.row)) continue;
        const norm = normalizeArtistName(item.row.artist_name || "");
        const count = perArtistCount.get(norm) ?? 0;
        if (count >= AUTOPLAY_MAX_PER_ARTIST) continue;
        acceptRow(item.row);
      }
    }
  }

  // Nível 2: Outras faixas dos próprios artistas do contexto original
  if (picked.length < safeLimit && seedArtistsAll.length > 0) {
    const artistIds = seedArtistsAll
      .map((a) => a.artistId)
      .filter((id): id is string => Boolean(id));
    const artistNamesLower = seedArtistsAll.map((a) =>
      a.artistName.toLowerCase(),
    );

    const conditions: string[] = [];
    const params: any[] = [];
    if (artistIds.length > 0) {
      conditions.push(`ar.id IN (${artistIds.map(() => "?").join(", ")})`);
      params.push(...artistIds);
    }
    if (artistNamesLower.length > 0) {
      conditions.push(
        `LOWER(COALESCE(t.artist_name, ar.name)) IN (${artistNamesLower.map(() => "?").join(", ")})`,
      );
      params.push(...artistNamesLower);
    }

    if (conditions.length > 0) {
      const sameArtistRows = db
        .prepare(
          `${baseSelect}
           WHERE t.file_path IS NOT NULL
             AND (${conditions.join(" OR ")})
           ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()`,
        )
        .all(...params) as AutoplayTrackRow[];

      // Priorizar álbuns fora de seedAlbumIds
      sameArtistRows.sort((a, b) => {
        const aInSeed = a.album_id && seedAlbumIds.has(a.album_id) ? 1 : 0;
        const bInSeed = b.album_id && seedAlbumIds.has(b.album_id) ? 1 : 0;
        if (aInSeed !== bInSeed) return aInSeed - bInSeed;
        return (a.last_played_at ?? 0) - (b.last_played_at ?? 0);
      });

      const enforcePerArtistCap = seedArtistsAll.length > 1;
      if (enforcePerArtistCap) {
        for (const row of sameArtistRows) {
          if (picked.length >= safeLimit) break;
          if (!isEligible(row)) continue;
          const norm = normalizeArtistName(row.artist_name || "");
          if ((perArtistCount.get(norm) ?? 0) >= AUTOPLAY_MAX_PER_ARTIST) continue;
          acceptRow(row);
        }
      }

      // Relaxar teto se ainda faltarem faixas
      if (picked.length < safeLimit) {
        for (const row of sameArtistRows) {
          if (picked.length >= safeLimit) break;
          if (!isEligible(row)) continue;
          acceptRow(row);
        }
      }
    }
  }

  if (picked.length === 0) {
    return [];
  }

  return interleaveByArtist(picked, (t) =>
    normalizeArtistName(t.artist_name || ""),
  ).map(stripInternalAutoplayFields);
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
        const db = getDb();
        const now = nowSeconds();
        const minValid = now - EMPTY_FETCH_COOLDOWN_SECONDS;

        const artists = db
          .prepare(
            `SELECT DISTINCT ar.id, ar.name
             FROM artists ar
             JOIN albums al ON al.artist_id = ar.id
             JOIN tracks t ON t.album_id = al.id
             WHERE t.file_path IS NOT NULL`,
          )
          .all() as Array<{ id: string; name: string }>;

        const states = db
          .prepare(
            `SELECT artist_norm, similarities_fetched_at
             FROM artist_enrichment_state`,
          )
          .all() as Array<{
          artist_norm: string;
          similarities_fetched_at: number | null;
        }>;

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
