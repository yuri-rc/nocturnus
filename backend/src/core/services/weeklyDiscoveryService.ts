import {
  getDb,
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  deezerSearchArtists,
  deezerGetArtistTopTracks,
  lastfmGetTopTracks,
} from "../../infrastructure/providers/index.js";
import { config } from "../../config/index.js";
import { enqueueJob } from "./jobQueueService.js";
import {
  getBlockedArtists,
  getSimilarArtistsCached,
  isArtistBlocked,
  normalizeArtistName,
  normalizeTrackKey,
  promoteTrackToLibrary,
  type SimilarArtistCandidate,
} from "./radioService.js";

const WEEKLY_TARGET_SIZE = 30;
const WEEKLY_MAX_NEW_DOWNLOADS = 20;
const WEEKLY_LOCAL_REDISCOVERY_TARGET = 10;
const WEEKLY_MAX_TRACKS_PER_ARTIST = 2;
const RECENT_PLAYS_WINDOW_SECONDS = 30 * 24 * 60 * 60; // 30 dias
const ANTI_REPEAT_WINDOW_SECONDS = 56 * 24 * 60 * 60; // 8 semanas
const MIN_RECENT_PLAYS_FOR_ACTIVITY = 5;
const MIN_LIBRARY_ARTISTS_FOR_ACTIVITY = 3;
const CONTEXT_KEY = "discover_weekly";

interface SeedArtist {
  id?: string;
  name: string;
  norm: string;
  weight: number;
}

interface WeeklyCandidate {
  source: "local_rediscovery" | "discovery";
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

export interface GenerateWeeklyDiscoveryOptions {
  weekKey?: string;
  force?: boolean;
  ignoreActivityThreshold?: boolean;
}

/**
 * Calcula a chave da semana ISO (YYYY-Www) no fuso America/Sao_Paulo,
 * virando estritamente toda segunda-feira às 00:00 BRT.
 */
export function getCurrentIsoWeekKeyBRT(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);

  const utcDate = new Date(Date.UTC(year, month - 1, day));

  const dayNum = utcDate.getUTCDay() || 7; // Seg = 1 .. Dom = 7
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum); // Quinta-feira da semana ISO
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(
    ((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );

  return `${isoYear}-W${String(weekNo).padStart(2, "0")}`;
}

function buildBlockedLookup(userId: string) {
  const rows = getBlockedArtists(userId);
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

function interleaveByArtist(items: WeeklyCandidate[]): WeeklyCandidate[] {
  const remaining = [...items];
  const ordered: WeeklyCandidate[] = [];
  let lastArtistNorm = "";

  while (remaining.length > 0) {
    let pickIdx = remaining.findIndex(
      (c) => c.artistNameNorm !== lastArtistNorm,
    );
    if (pickIdx === -1) pickIdx = 0;
    const [picked] = remaining.splice(pickIdx, 1);
    ordered.push(picked);
    lastArtistNorm = picked.artistNameNorm;
  }

  return ordered;
}

async function resolveDeezerArtistIdLocal(
  artistName: string,
): Promise<number | null> {
  try {
    const candidates = await deezerSearchArtists(artistName, 5);
    if (!candidates.length) return null;
    const targetNorm = normalizeArtistName(artistName);
    const exact = candidates.find(
      (c: any) => normalizeArtistName(c.name) === targetNorm,
    );
    const picked = exact || candidates[0];
    const deezerId = Number(picked?.id);
    return Number.isFinite(deezerId) && deezerId > 0 ? deezerId : null;
  } catch {
    return null;
  }
}

export function hasMinimumActivityForWeeklyDiscovery(userId: string): boolean {
  const db = getDb();
  const since = nowSeconds() - RECENT_PLAYS_WINDOW_SECONDS;

  const recentPlays = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM plays WHERE user_id = ? AND played_at >= ?",
    )
    .get(userId, since) as { cnt: number };

  if ((recentPlays?.cnt || 0) >= MIN_RECENT_PLAYS_FOR_ACTIVITY) {
    return true;
  }

  const favArtists = db
    .prepare(
      `SELECT COUNT(DISTINCT al.artist_id) AS cnt
       FROM favorites f
       JOIN tracks t ON t.id = f.track_id
       JOIN albums al ON al.id = t.album_id
       WHERE f.user_id = ?`,
    )
    .get(userId) as { cnt: number };

  if ((favArtists?.cnt || 0) >= MIN_LIBRARY_ARTISTS_FOR_ACTIVITY) {
    return true;
  }

  const personalLibraryArtists = db
    .prepare(
      `SELECT COUNT(DISTINCT artist_id) AS cnt
       FROM (
         SELECT artist_id FROM user_saved_artists WHERE user_id = ?
         UNION
         SELECT al.artist_id
         FROM user_saved_albums usa
         JOIN albums al ON al.id = usa.album_id
         WHERE usa.user_id = ?
       )`,
    )
    .get(userId, userId) as { cnt: number };

  return (personalLibraryArtists?.cnt || 0) >= MIN_LIBRARY_ARTISTS_FOR_ACTIVITY;
}

function resolveUserSeedArtists(
  userId: string,
  blocked: { norms: Set<string>; mbids: Set<string>; deezerIds: Set<number> },
): SeedArtist[] {
  const db = getDb();
  const since = nowSeconds() - RECENT_PLAYS_WINDOW_SECONDS;
  const seeds = new Map<string, SeedArtist>();

  // Mapeia artistas locais por nome normalizado para reaproveitar ID/deezer_id
  const localArtists = db
    .prepare("SELECT id, name, mbid, deezer_id FROM artists WHERE origin = 'library'")
    .all() as Array<{
    id: string;
    name: string;
    mbid: string | null;
    deezer_id: number | null;
  }>;
  const localByNorm = new Map<
    string,
    { id: string; name: string; mbid: string | null; deezer_id: number | null }
  >();
  for (const a of localArtists) {
    const norm = normalizeArtistName(a.name);
    if (norm) localByNorm.set(norm, a);
  }

  // 1. Top 5 artistas mais ouvidos nos últimos 30 dias em plays
  const recentPlaysCount = (
    db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM plays WHERE user_id = ? AND played_at >= ?",
      )
      .get(userId, since) as { cnt: number }
  )?.cnt || 0;

  if (recentPlaysCount >= MIN_RECENT_PLAYS_FOR_ACTIVITY) {
    const topPlayed = db
      .prepare(
        `SELECT COALESCE(ar.name, t.artist_name, p.artist_name) AS resolved_name,
                al.artist_id AS resolved_artist_id,
                COUNT(*) AS play_cnt
         FROM plays p
         LEFT JOIN tracks t ON t.id = p.track_id
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE p.user_id = ? AND p.played_at >= ?
         GROUP BY LOWER(TRIM(COALESCE(ar.name, t.artist_name, p.artist_name)))
         ORDER BY play_cnt DESC
         LIMIT 20`,
      )
      .all(userId, since) as Array<{
      resolved_name: string | null;
      resolved_artist_id: string | null;
      play_cnt: number;
    }>;

    for (const row of topPlayed) {
      const name = String(row.resolved_name || "").trim();
      const norm = normalizeArtistName(name);
      if (!norm || seeds.has(norm)) continue;
      const local = localByNorm.get(norm);
      if (isArtistBlocked(blocked, name, local?.mbid, local?.deezer_id)) {
        continue;
      }
      seeds.set(norm, {
        id: row.resolved_artist_id || local?.id,
        name: local?.name || name,
        norm,
        weight: Math.max(1, Number(row.play_cnt) || 1),
      });
      if (seeds.size >= 5) break;
    }
  }

  // 2. Fallback: artistas das faixas em favorites do perfil
  if (seeds.size < 5) {
    const favRows = db
      .prepare(
        `SELECT ar.id, ar.name, ar.mbid, ar.deezer_id, COUNT(*) AS fav_cnt
         FROM favorites f
         JOIN tracks t ON t.id = f.track_id
         JOIN albums al ON al.id = t.album_id
         JOIN artists ar ON ar.id = al.artist_id
         WHERE f.user_id = ?
         GROUP BY ar.id
         ORDER BY fav_cnt DESC
         LIMIT 15`,
      )
      .all(userId) as Array<{
      id: string;
      name: string;
      mbid: string | null;
      deezer_id: number | null;
      fav_cnt: number;
    }>;

    for (const row of favRows) {
      const norm = normalizeArtistName(row.name);
      if (!norm || seeds.has(norm)) continue;
      if (isArtistBlocked(blocked, row.name, row.mbid, row.deezer_id)) continue;
      seeds.set(norm, {
        id: row.id,
        name: row.name,
        norm,
        weight: Math.max(1, Number(row.fav_cnt) || 1),
      });
      if (seeds.size >= 5) break;
    }
  }

  // 3. Fallback final: artistas seguidos e álbuns salvos do perfil
  if (seeds.size < 5) {
    const libRows = db
      .prepare(
        `SELECT a.id, a.name, a.mbid, a.deezer_id,
                (
                  CASE WHEN usa_ar.artist_id IS NOT NULL THEN 3 ELSE 0 END +
                  COUNT(DISTINCT usa_al.album_id)
                ) AS weight_cnt
         FROM artists a
         LEFT JOIN user_saved_artists usa_ar
           ON usa_ar.artist_id = a.id AND usa_ar.user_id = ?
         LEFT JOIN albums al ON al.artist_id = a.id
         LEFT JOIN user_saved_albums usa_al
           ON usa_al.album_id = al.id AND usa_al.user_id = ?
         WHERE usa_ar.artist_id IS NOT NULL OR usa_al.album_id IS NOT NULL
         GROUP BY a.id
         ORDER BY weight_cnt DESC, a.name COLLATE NOCASE ASC
         LIMIT 15`,
      )
      .all(userId, userId) as Array<{
      id: string;
      name: string;
      mbid: string | null;
      deezer_id: number | null;
      weight_cnt: number;
    }>;

    for (const row of libRows) {
      const norm = normalizeArtistName(row.name);
      if (!norm || seeds.has(norm)) continue;
      if (isArtistBlocked(blocked, row.name, row.mbid, row.deezer_id)) continue;
      seeds.set(norm, {
        id: row.id,
        name: row.name,
        norm,
        weight: Math.max(1, Number(row.weight_cnt) || 1),
      });
      if (seeds.size >= 5) break;
    }
  }

  return Array.from(seeds.values()).slice(0, 5);
}

export function recalculateWeeklyDiscoveryCounters(discoveryId: string): void {
  const db = getDb();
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
    .get(discoveryId) as {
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
    `UPDATE weekly_discoveries
     SET target_count = ?, ready_count = ?, failed_count = ?, status = ?, updated_at = ?
     WHERE id = ?`,
  ).run(total, ready, failed, status, nowSeconds(), discoveryId);
}

export function onWeeklyDiscoveryTrackReady(
  jobId: string,
  trackId: string,
): void {
  const db = getDb();
  const slot = db
    .prepare(
      "SELECT discovery_id, position FROM weekly_discovery_tracks WHERE job_id = ?",
    )
    .get(jobId) as { discovery_id: string; position: number } | undefined;

  if (!slot) return;

  db.prepare(
    `UPDATE weekly_discovery_tracks
     SET track_id = ?, status = 'ready'
     WHERE discovery_id = ? AND position = ?`,
  ).run(trackId, slot.discovery_id, slot.position);

  recalculateWeeklyDiscoveryCounters(slot.discovery_id);
}

export function onWeeklyDiscoveryTrackFailed(jobId: string): void {
  const db = getDb();
  const slot = db
    .prepare(
      "SELECT discovery_id, position FROM weekly_discovery_tracks WHERE job_id = ?",
    )
    .get(jobId) as { discovery_id: string; position: number } | undefined;

  if (!slot) return;

  db.prepare(
    `UPDATE weekly_discovery_tracks
     SET status = 'failed'
     WHERE discovery_id = ? AND position = ?`,
  ).run(slot.discovery_id, slot.position);

  recalculateWeeklyDiscoveryCounters(slot.discovery_id);
}

export function removeBlockedArtistFromWeeklyDiscovery(
  userId: string,
  artistNameNorm: string,
): number {
  const db = getDb();
  const tableExists = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_discoveries'",
    )
    .get();
  if (!tableExists) return 0;

  const disc = db
    .prepare("SELECT id FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as { id: string } | undefined;
  if (!disc) return 0;

  // Cancela eventuais jobs pendentes deste artista na semana ativa
  const pendingJobs = db
    .prepare(
      `SELECT job_id FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ? AND status = 'pending' AND job_id IS NOT NULL`,
    )
    .all(disc.id, artistNameNorm) as Array<{ job_id: string }>;

  const res = db
    .prepare(
      `DELETE FROM weekly_discovery_tracks
       WHERE discovery_id = ? AND artist_name_norm = ?`,
    )
    .run(disc.id, artistNameNorm);

  if (pendingJobs.length > 0) {
    const cancelStmt = db.prepare(
      `UPDATE jobs
       SET status = 'failed', error_message = 'Artist blocked by user', completed_at = ?
       WHERE id = ? AND status = 'pending'`,
    );
    const now = nowSeconds();
    for (const pj of pendingJobs) {
      cancelStmt.run(now, pj.job_id);
    }
  }

  if (res.changes > 0) {
    recalculateWeeklyDiscoveryCounters(disc.id);
  }

  return res.changes;
}

export function getDiscoverWeekly(userId: string) {
  const db = getDb();
  const discovery = db
    .prepare("SELECT * FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as any;

  if (!discovery) {
    return { discovery: null, tracks: [] };
  }

  const rows = db
    .prepare(
      `SELECT wdt.position, wdt.track_id, wdt.job_id, wdt.status AS slot_status,
              wdt.artist_name AS slot_artist_name, wdt.artist_name_norm, wdt.track_title,
              t.id, t.album_id, t.title, t.file_path, t.track_number, t.duration,
              t.isrc, t.cover_path, t.artist_name, t.origin,
              al.title AS album_title, al.year AS album_year, al.cover_path AS album_cover,
              al.artist_id AS track_artist_id, ar.name AS album_artist_name, ar.cover_path AS artist_cover
       FROM weekly_discovery_tracks wdt
       LEFT JOIN tracks t ON t.id = wdt.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE wdt.discovery_id = ? AND wdt.status = 'ready' AND t.id IS NOT NULL AND t.file_path IS NOT NULL
       ORDER BY wdt.position ASC`,
    )
    .all(discovery.id) as any[];

  let seedArtists: string[] = [];
  try {
    seedArtists = discovery.seed_artists_json
      ? JSON.parse(discovery.seed_artists_json)
      : [];
  } catch {
    seedArtists = [];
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

  // Até 4 capas distintas das faixas prontas para compor mosaico 2x2 no card/header
  const covers: string[] = [];
  for (const t of tracks) {
    if (t.cover_path && !covers.includes(t.cover_path)) {
      covers.push(t.cover_path);
      if (covers.length >= 4) break;
    }
  }

  return {
    discovery: {
      id: discovery.id,
      userId: discovery.user_id,
      weekKey: discovery.week_key,
      status: discovery.status,
      targetCount: discovery.target_count,
      readyCount: discovery.ready_count,
      failedCount: discovery.failed_count,
      seedArtists,
      covers,
      generatedAt: discovery.generated_at,
      updatedAt: discovery.updated_at,
    },
    tracks,
  };
}

export async function generateWeeklyDiscoveryForUser(
  userId: string,
  options: GenerateWeeklyDiscoveryOptions = {},
) {
  const db = getDb();
  const weekKey = options.weekKey || getCurrentIsoWeekKeyBRT();

  const existing = db
    .prepare("SELECT * FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as any;

  if (!options.force && existing && existing.week_key === weekKey) {
    return getDiscoverWeekly(userId);
  }

  if (
    !options.ignoreActivityThreshold &&
    !hasMinimumActivityForWeeklyDiscovery(userId)
  ) {
    return { discovery: existing ? getDiscoverWeekly(userId).discovery : null, tracks: [], skipped: true, reason: "insufficient_activity" };
  }

  const blocked = buildBlockedLookup(userId);
  const seeds = resolveUserSeedArtists(userId, blocked);
  if (seeds.length === 0) {
    return { discovery: null, tracks: [], skipped: true, reason: "no_seed_artists" };
  }

  const seedNorms = new Set(seeds.map((s) => s.norm));
  const now = nowSeconds();

  // Anti-repetição das últimas 8 semanas (56 dias) via radio_history
  const historyRows = db
    .prepare(
      `SELECT track_key, artist_name_norm, used_at
       FROM radio_history
       WHERE user_id = ? AND context_key = ? AND used_at >= ?`,
    )
    .all(userId, CONTEXT_KEY, now - ANTI_REPEAT_WINDOW_SECONDS) as Array<{
    track_key: string;
    artist_name_norm: string;
    used_at: number;
  }>;
  const recentWeeklyTrackKeys = new Set(historyRows.map((h) => h.track_key));
  const recentWeeklyArtists = new Set(
    historyRows.map((h) => h.artist_name_norm),
  );

  // Faixas ouvidas pelo usuário nos últimos 30 dias (evitar sugerir na redescoberta local)
  const playedLast30Rows = db
    .prepare(
      `SELECT p.track_id, COALESCE(t.title, p.track_title) AS title,
              COALESCE(t.artist_name, ar.name, p.artist_name) AS artist_name
       FROM plays p
       LEFT JOIN tracks t ON t.id = p.track_id
       LEFT JOIN albums al ON al.id = t.album_id
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE p.user_id = ? AND p.played_at >= ?`,
    )
    .all(userId, now - RECENT_PLAYS_WINDOW_SECONDS) as Array<{
    track_id: string | null;
    title: string | null;
    artist_name: string | null;
  }>;
  const playedTrackIds30d = new Set<string>();
  const playedTrackKeys30d = new Set<string>();
  for (const r of playedLast30Rows) {
    if (r.track_id) playedTrackIds30d.add(r.track_id);
    if (r.artist_name && r.title) {
      playedTrackKeys30d.add(normalizeTrackKey(r.artist_name, r.title));
    }
  }

  // 1. Consolidar artistas similares a partir das sementes (reaproveitando cache 30d da SPEC-26)
  const mergedSimilars = new Map<
    string,
    SimilarArtistCandidate & { weightedScore: number }
  >();
  const maxSeedWeight = Math.max(...seeds.map((s) => s.weight), 1);

  for (const seed of seeds) {
    try {
      const sims = await getSimilarArtistsCached(seed.name, seed.id, 30);
      const seedFactor = 0.6 + 0.4 * (seed.weight / maxSeedWeight);
      for (const s of sims) {
        if (seedNorms.has(s.targetArtistNorm)) continue;
        if (
          isArtistBlocked(blocked, s.targetName, s.targetMbid, s.targetDeezerId)
        ) {
          continue;
        }
        const weighted = s.matchScore * seedFactor;
        const prev = mergedSimilars.get(s.targetArtistNorm);
        if (!prev) {
          mergedSimilars.set(s.targetArtistNorm, {
            ...s,
            weightedScore: weighted,
          });
        } else {
          // Artista similar a múltiplas sementes ganha bônus de afinidade
          prev.weightedScore = Math.min(1.5, prev.weightedScore + weighted * 0.5);
          if (!prev.targetDeezerId && s.targetDeezerId) {
            prev.targetDeezerId = s.targetDeezerId;
          }
          if (!prev.targetMbid && s.targetMbid) {
            prev.targetMbid = s.targetMbid;
          }
        }
      }
    } catch (err: any) {
      console.warn(
        `[discover-weekly] Falha ao buscar similares para "${seed.name}":`,
        err?.message || err,
      );
    }
  }

  const allSimilars = Array.from(mergedSimilars.values()).sort(
    (a, b) => b.weightedScore - a.weightedScore,
  );

  // Índice de artistas locais e faixas já presentes em disco
  const localArtists = db
    .prepare("SELECT id, name FROM artists WHERE origin = 'library'")
    .all() as Array<{ id: string; name: string }>;
  const localArtistByNorm = new Map<string, { id: string; name: string }>();
  for (const a of localArtists) {
    localArtistByNorm.set(normalizeArtistName(a.name), a);
  }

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

  // 2. Pool local (redescoberta: similares na biblioteca não ouvidas nos últimos 30 dias)
  const localPool: WeeklyCandidate[] = [];
  const externalSimilarArtists: Array<
    SimilarArtistCandidate & { weightedScore: number }
  > = [];

  for (const sim of allSimilars) {
    const localMatch = localArtistByNorm.get(sim.targetArtistNorm);
    if (localMatch) {
      const tracks = db
        .prepare(
          `SELECT t.id, t.title, t.duration, t.isrc, COALESCE(t.artist_name, ar.name) AS artist_name,
                  al.title AS album_title
           FROM tracks t
           JOIN albums al ON al.id = t.album_id
           JOIN artists ar ON ar.id = al.artist_id
           WHERE al.artist_id = ? AND t.origin = 'library' AND t.file_path IS NOT NULL`,
        )
        .all(localMatch.id) as any[];

      for (const t of tracks) {
        const key = normalizeTrackKey(localMatch.name, t.title);
        if (recentWeeklyTrackKeys.has(key)) continue;
        if (playedTrackIds30d.has(t.id) || playedTrackKeys30d.has(key)) {
          continue;
        }
        const artistPenalty = recentWeeklyArtists.has(sim.targetArtistNorm)
          ? 0.45
          : 1.0;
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

  // 3. Pool externo (até 20 faixas novas via Deezer / Last.fm, excluindo últimas 8 semanas)
  const discoveryPool: WeeklyCandidate[] = [];
  const rankedExternal = externalSimilarArtists
    .sort((a, b) => {
      const pa = recentWeeklyArtists.has(a.targetArtistNorm) ? 0.35 : 1.0;
      const pb = recentWeeklyArtists.has(b.targetArtistNorm) ? 0.35 : 1.0;
      return b.weightedScore * pb - a.weightedScore * pa;
    })
    .slice(0, 18);

  for (const sim of rankedExternal) {
    if (discoveryPool.length >= 50) break;
    try {
      let dzId = sim.targetDeezerId;
      if (!dzId) {
        dzId = await resolveDeezerArtistIdLocal(sim.targetName);
      }

      if (dzId) {
        const top = await deezerGetArtistTopTracks(dzId, 6);
        for (const tr of top) {
          const key = normalizeTrackKey(sim.targetName, tr.title);
          if (recentWeeklyTrackKeys.has(key) || playedTrackKeys30d.has(key)) {
            continue;
          }
          const existingId = diskTrackIdByKey.get(key);
          const artistPenalty = recentWeeklyArtists.has(sim.targetArtistNorm)
            ? 0.45
            : 1.0;
          discoveryPool.push({
            source: existingId ? "local_rediscovery" : "discovery",
            trackId: existingId,
            artistName: tr.artist || sim.targetName,
            artistNameNorm: sim.targetArtistNorm,
            title: tr.title,
            album: tr.album || "Single",
            duration: tr.duration || undefined,
            albumCoverUrl: tr.albumImage || undefined,
            score:
              sim.weightedScore * artistPenalty * (0.85 + Math.random() * 0.3),
            trackKey: key,
          });
        }
      } else if (config.lastfmApiKey) {
        const top = await lastfmGetTopTracks(sim.targetName, 6);
        for (const tr of top) {
          const key = normalizeTrackKey(sim.targetName, tr.title);
          if (recentWeeklyTrackKeys.has(key) || playedTrackKeys30d.has(key)) {
            continue;
          }
          const existingId = diskTrackIdByKey.get(key);
          const artistPenalty = recentWeeklyArtists.has(sim.targetArtistNorm)
            ? 0.45
            : 1.0;
          discoveryPool.push({
            source: existingId ? "local_rediscovery" : "discovery",
            trackId: existingId,
            artistName: tr.artist || sim.targetName,
            artistNameNorm: sim.targetArtistNorm,
            title: tr.title,
            album: "Single",
            duration: tr.duration || undefined,
            score:
              sim.weightedScore * artistPenalty * (0.85 + Math.random() * 0.3),
            trackKey: key,
          });
        }
      }
    } catch (err: any) {
      console.warn(
        `[discover-weekly] Falha ao buscar faixas de "${sim.targetName}":`,
        err?.message || err,
      );
    }
  }

  // 4. Montagem de até 30 faixas: até 20 novas + até 10 locais, máx 2 por artista
  const selected: WeeklyCandidate[] = [];
  const usedTrackKeys = new Set<string>();
  const countPerArtist = new Map<string, number>();
  let newDownloadsCount = 0;

  const pickFrom = (pool: WeeklyCandidate[], maxToAdd: number) => {
    const sorted = [...pool].sort((a, b) => b.score - a.score);
    let added = 0;
    for (const c of sorted) {
      if (added >= maxToAdd || selected.length >= WEEKLY_TARGET_SIZE) break;
      if (usedTrackKeys.has(c.trackKey)) continue;
      if ((countPerArtist.get(c.artistNameNorm) || 0) >= WEEKLY_MAX_TRACKS_PER_ARTIST) {
        continue;
      }
      if (!c.trackId && newDownloadsCount >= WEEKLY_MAX_NEW_DOWNLOADS) {
        continue;
      }
      usedTrackKeys.add(c.trackKey);
      countPerArtist.set(
        c.artistNameNorm,
        (countPerArtist.get(c.artistNameNorm) || 0) + 1,
      );
      if (!c.trackId) newDownloadsCount++;
      selected.push(c);
      added++;
    }
  };

  pickFrom(discoveryPool, WEEKLY_MAX_NEW_DOWNLOADS);
  pickFrom(localPool, WEEKLY_LOCAL_REDISCOVERY_TARGET);

  // Compensação se um dos pools ficou abaixo do alvo (sempre respeitando teto de 20 downloads)
  if (selected.length < WEEKLY_TARGET_SIZE) {
    pickFrom(localPool, WEEKLY_TARGET_SIZE - selected.length);
  }
  if (selected.length < WEEKLY_TARGET_SIZE) {
    pickFrom(discoveryPool, WEEKLY_TARGET_SIZE - selected.length);
  }

  // Fallback suave para bibliotecas muito pequenas: faixas locais da biblioteca não ouvidas recentemente
  if (selected.length < 10) {
    const fallbackRows = db
      .prepare(
        `SELECT t.id, t.title, t.duration, t.isrc,
                COALESCE(t.artist_name, ar.name) AS artist_name,
                ar.mbid, ar.deezer_id, al.title AS album_title
         FROM tracks t
         JOIN albums al ON al.id = t.album_id
         JOIN artists ar ON ar.id = al.artist_id
         WHERE t.origin = 'library' AND t.file_path IS NOT NULL
         ORDER BY COALESCE(t.last_played_at, 0) ASC, RANDOM()
         LIMIT 60`,
      )
      .all() as any[];

    const fallbackCandidates: WeeklyCandidate[] = [];
    for (const r of fallbackRows) {
      const artistName = String(r.artist_name || "").trim();
      const norm = normalizeArtistName(artistName);
      if (!norm || isArtistBlocked(blocked, artistName, r.mbid, r.deezer_id)) {
        continue;
      }
      const key = normalizeTrackKey(artistName, r.title);
      if (recentWeeklyTrackKeys.has(key)) continue;
      fallbackCandidates.push({
        source: "local_rediscovery",
        trackId: r.id,
        artistName,
        artistNameNorm: norm,
        title: r.title,
        album: r.album_title,
        duration: r.duration || undefined,
        isrc: r.isrc || undefined,
        score: 0.2 + Math.random() * 0.2,
        trackKey: key,
      });
    }
    pickFrom(fallbackCandidates, WEEKLY_TARGET_SIZE - selected.length);
  }

  const ordered = interleaveByArtist(selected);
  const discoveryId = existing?.id || generateId();
  const seedNamesJson = JSON.stringify(seeds.map((s) => s.name));

  // 5. Sobrescrita atômica da semana ativa + coleta de jobs pendentes antigos para cancelamento
  let oldPendingJobIds: string[] = [];
  const pendingSlots: Array<{ position: number; candidate: WeeklyCandidate }> =
    [];

  const saveTx = db.transaction(() => {
    if (existing) {
      oldPendingJobIds = (
        db
          .prepare(
            `SELECT job_id FROM weekly_discovery_tracks
             WHERE discovery_id = ? AND status = 'pending' AND job_id IS NOT NULL`,
          )
          .all(discoveryId) as Array<{ job_id: string }>
      ).map((r) => r.job_id);

      db.prepare(
        "DELETE FROM weekly_discovery_tracks WHERE discovery_id = ?",
      ).run(discoveryId);

      db.prepare(
        `UPDATE weekly_discoveries
         SET week_key = ?, status = 'generating', target_count = ?, ready_count = 0,
             failed_count = 0, seed_artists_json = ?, generated_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        weekKey,
        ordered.length,
        seedNamesJson,
        now,
        now,
        discoveryId,
      );
    } else {
      db.prepare(
        `INSERT INTO weekly_discoveries (
           id, user_id, week_key, status, target_count, ready_count, failed_count,
           seed_artists_json, generated_at, updated_at
         ) VALUES (?, ?, ?, 'generating', ?, 0, 0, ?, ?, ?)`,
      ).run(
        discoveryId,
        userId,
        weekKey,
        ordered.length,
        seedNamesJson,
        now,
        now,
      );
    }

    const insertSlot = db.prepare(
      `INSERT INTO weekly_discovery_tracks (
         discovery_id, position, track_id, job_id, status, artist_name, artist_name_norm, track_title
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
          discoveryId,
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
          discoveryId,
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
      upsertHistory.run(userId, CONTEXT_KEY, cand.trackKey, cand.artistNameNorm, now);
    });
  });

  saveTx();

  // Cancelar jobs pending da semana anterior que ainda não rodaram
  if (oldPendingJobIds.length > 0) {
    const cancelStmt = db.prepare(
      `UPDATE jobs
       SET status = 'failed', error_message = 'Superseded by new weekly discovery', completed_at = ?
       WHERE id = ? AND status = 'pending'`,
    );
    for (const oldJobId of oldPendingJobIds) {
      cancelStmt.run(now, oldJobId);
    }
  }

  // Enfileirar novos jobs type = 'radio' (prioridade menor que downloads manuais)
  const updateSlotJob = db.prepare(
    "UPDATE weekly_discovery_tracks SET job_id = ? WHERE discovery_id = ? AND position = ?",
  );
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
    updateSlotJob.run(job.id, discoveryId, position);
  }

  recalculateWeeklyDiscoveryCounters(discoveryId);
  console.log(
    `[discover-weekly] Semana ${weekKey} gerada para user=${userId}: ${ordered.length} faixas (${pendingSlots.length} downloads novos).`,
  );
  return getDiscoverWeekly(userId);
}

export function saveDiscoverWeeklyAsPlaylist(
  userId: string,
  customName?: string,
) {
  const db = getDb();
  const discovery = db
    .prepare("SELECT * FROM weekly_discoveries WHERE user_id = ?")
    .get(userId) as any;

  if (!discovery) {
    const err: any = new Error("Discover Weekly not found");
    err.statusCode = 404;
    throw err;
  }

  const readyTracks = db
    .prepare(
      `SELECT wdt.track_id
       FROM weekly_discovery_tracks wdt
       JOIN tracks t ON t.id = wdt.track_id
       WHERE wdt.discovery_id = ? AND wdt.status = 'ready' AND t.file_path IS NOT NULL
       ORDER BY wdt.position ASC`,
    )
    .all(discovery.id) as Array<{ track_id: string }>;

  if (readyTracks.length === 0) {
    const err: any = new Error("No ready tracks to save");
    err.statusCode = 400;
    throw err;
  }

  const playlistId = generateId();
  const name =
    String(customName || "").trim() ||
    `Descobertas da Semana (${discovery.week_key})`;
  const now = nowSeconds();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO playlists (id, user_id, name, description, cover_path, is_radio, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(
      playlistId,
      userId,
      name,
      `Salva a partir de Descobertas da Semana (${discovery.week_key})`,
      null,
      now,
    );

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
