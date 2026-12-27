export const TARGET_RADIO_SIZE = 50;
export const MAX_NEW_DOWNLOADS_PER_GENERATION = 20;
export const MAX_TRACKS_PER_SIMILAR_ARTIST = 3;
export const MAX_TRACKS_PER_SIMILAR_ARTIST_FALLBACK = 6;
export const SEED_SHARE_TARGET = 12; // ~25%
export const MAX_SEED_TRACKS = 16; // ~32% teto absoluto na compensação
export const LOCAL_SIMILAR_TARGET = 18; // ~35%
export const DISCOVERY_TARGET = 20; // ~40%
export const REPEAT_PENALTY_FACTOR = 0.15;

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

export interface BlockedArtistLookup {
  norms: Set<string>;
  mbids: Set<string>;
  deezerIds: Set<number>;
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
    .replace(
      /\s*[\(\[]\s*(feat|ft|remaster(?:ed)?|live|deluxe|explicit|clean)[^\)\]]*[\)\]]/gi,
      "",
    )
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${a}::${t}`;
}

export function buildBlockedLookup(
  rows: BlockedArtistRow[],
): BlockedArtistLookup {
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
  blocked: BlockedArtistLookup,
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
      countPerArtist.set(
        c.artistNameNorm,
        (countPerArtist.get(c.artistNameNorm) || 0) + 1,
      );
      if (!c.trackId) newDownloadsCount++;
      selected.push(c);
      added++;
    }
  };

  // Rodada principal (limites padrão)
  trySelectFrom(seedCandidates, SEED_SHARE_TARGET, SEED_SHARE_TARGET);
  trySelectFrom(
    localSimilarCandidates,
    LOCAL_SIMILAR_TARGET,
    MAX_TRACKS_PER_SIMILAR_ARTIST,
  );
  trySelectFrom(
    discoveryCandidates,
    DISCOVERY_TARGET,
    MAX_TRACKS_PER_SIMILAR_ARTIST,
  );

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
    cap <= MAX_TRACKS_PER_SIMILAR_ARTIST_FALLBACK &&
    selected.length < TARGET_RADIO_SIZE;
    cap++
  ) {
    trySelectFrom(
      localSimilarCandidates,
      TARGET_RADIO_SIZE - selected.length,
      cap,
    );
    if (selected.length < TARGET_RADIO_SIZE) {
      trySelectFrom(
        discoveryCandidates,
        TARGET_RADIO_SIZE - selected.length,
        cap,
      );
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
