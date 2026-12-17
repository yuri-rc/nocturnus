export type SearchSectionKey = "artists" | "albums" | "tracks";

const DEFAULT_SECTION_ORDER: SearchSectionKey[] = [
  "artists",
  "albums",
  "tracks",
];

const DEFAULT_SECTION_INDEX: Record<SearchSectionKey, number> = {
  artists: 0,
  albums: 1,
  tracks: 2,
};

export function normalizeSearchText(value?: string | null): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(" ").filter(Boolean) : [];
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function fuzzyTokenScore(queryNorm: string, targetNorm: string): number {
  const qTokens = tokenize(queryNorm);
  const tTokens = tokenize(targetNorm);
  if (!qTokens.length || !tTokens.length) return 0;

  let matchedWeight = 0;
  for (const qt of qTokens) {
    let bestTokenSim = 0;
    for (const tt of tTokens) {
      if (tt === qt) {
        bestTokenSim = 1;
        break;
      }
      if (tt.startsWith(qt) || qt.startsWith(tt)) {
        const ratio = Math.min(qt.length, tt.length) / Math.max(qt.length, tt.length);
        bestTokenSim = Math.max(bestTokenSim, 0.85 * ratio);
        continue;
      }
      const maxLen = Math.max(qt.length, tt.length);
      if (maxLen < 3) continue;
      const dist = levenshtein(qt, tt);
      const maxAllowed = maxLen <= 4 ? 1 : 2;
      if (dist <= maxAllowed) {
        const sim = 1 - dist / maxLen;
        bestTokenSim = Math.max(bestTokenSim, sim);
      }
    }
    matchedWeight += bestTokenSim;
  }

  const avgSim = matchedWeight / qTokens.length;
  if (avgSim < 0.45) return 0;

  // Also check whole-string edit distance for short queries
  const wholeMax = Math.max(queryNorm.length, targetNorm.length);
  const wholeDist = wholeMax <= 40 ? levenshtein(queryNorm, targetNorm) : wholeMax;
  const wholeSim = wholeMax > 0 ? Math.max(0, 1 - wholeDist / wholeMax) : 0;

  const combined = Math.max(avgSim, wholeSim);
  return Math.min(44, Math.max(22, Math.round(22 + (combined - 0.45) * 40)));
}

/**
 * Computes a deterministic 0..100 textual proximity score between a query and a target string.
 * Exact = 100, prefix = 82..95, all-words = 68..79, substring = 50..64, fuzzy = 22..44.
 */
export function scoreSearchMatch(
  rawQuery?: string | null,
  rawTarget?: string | null,
): number {
  const q = normalizeSearchText(rawQuery);
  const t = normalizeSearchText(rawTarget);
  if (!q || !t) return 0;

  if (q === t) return 100;

  const lengthRatio = Math.min(q.length, t.length) / Math.max(q.length, t.length);

  if (t.startsWith(q)) {
    return Math.min(95, Math.max(82, Math.round(82 + 13 * lengthRatio)));
  }

  const qTokens = tokenize(q);
  const tTokens = tokenize(t);
  if (qTokens.length > 0 && tTokens.length > 0) {
    const allWordsPresent = qTokens.every((qt) =>
      tTokens.some((tt) => tt === qt || tt.startsWith(qt)),
    );
    if (allWordsPresent) {
      const tokenCoverage = Math.min(1, qTokens.length / tTokens.length);
      return Math.min(
        79,
        Math.max(68, Math.round(68 + 11 * ((tokenCoverage + lengthRatio) / 2))),
      );
    }
  }

  if (t.includes(q)) {
    return Math.min(64, Math.max(50, Math.round(50 + 14 * lengthRatio)));
  }

  return fuzzyTokenScore(q, t);
}

export function scoreIndirectMatch(
  rawQuery?: string | null,
  ...indirectTargets: Array<string | null | undefined>
): number {
  let best = 0;
  for (const target of indirectTargets) {
    const raw = scoreSearchMatch(rawQuery, target);
    if (raw > 0) {
      const capped = Math.min(18, Math.max(1, Math.round(raw * 0.18)));
      if (capped > best) best = capped;
    }
  }
  return best;
}

export function rankItemsByScore<T>(
  items: T[],
  scoreFn: (item: T) => number,
): { items: T[]; maxScore: number } {
  const scored = items.map((item, idx) => ({
    item,
    idx,
    score: scoreFn(item),
  }));
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return {
    items: scored.map((s) => s.item),
    maxScore: scored.length > 0 ? scored[0].score : 0,
  };
}

export function computeSectionOrder(scores: {
  artists: number;
  albums: number;
  tracks: number;
}): SearchSectionKey[] {
  const entries = DEFAULT_SECTION_ORDER.map((key) => ({
    key,
    score: scores[key] || 0,
    defaultIdx: DEFAULT_SECTION_INDEX[key],
  }));

  if (entries.every((e) => e.score === 0)) {
    return [...DEFAULT_SECTION_ORDER];
  }

  // Sort strictly by score DESC, then default order
  entries.sort((a, b) => b.score - a.score || a.defaultIdx - b.defaultIdx);

  // Deterministic tie-breaker: if difference <= 3, preserve artists -> albums -> tracks
  for (let pass = 0; pass < entries.length; pass++) {
    for (let i = 0; i < entries.length - 1; i++) {
      const curr = entries[i];
      const next = entries[i + 1];
      if (
        curr.score > 0 &&
        next.score > 0 &&
        curr.score - next.score <= 3 &&
        next.defaultIdx < curr.defaultIdx
      ) {
        entries[i] = next;
        entries[i + 1] = curr;
      }
    }
  }

  return entries.map((e) => e.key);
}

const EDITION_SUFFIX_TERMS_REGEX =
  /\b(remaster(?:ed)?|deluxe|super\s+deluxe|expanded|anniversary|special\s+edition|collector'?s\s+edition|bonus\s+tracks?|explicit|clean|single\s+version|album\s+version|radio\s+edit|mono|stereo|original\s+motion\s+picture\s+soundtrack|\d{4}\s+remaster(?:ed)?|\d+(?:st|nd|rd|th)\s+anniversary(?:\s+edition)?)\b/i;

export function stripEditionSuffixes(rawTitle?: string | null): string {
  let current = String(rawTitle || "").trim();
  if (!current) return "";

  let changed = true;
  while (changed) {
    changed = false;

    const parenMatch = /\s*\(([^()]*)\)\s*$/.exec(current);
    if (parenMatch && EDITION_SUFFIX_TERMS_REGEX.test(parenMatch[1])) {
      current = current.slice(0, parenMatch.index).trim();
      changed = true;
      continue;
    }

    const bracketMatch = /\s*\[([^\[\]]*)\]\s*$/.exec(current);
    if (bracketMatch && EDITION_SUFFIX_TERMS_REGEX.test(bracketMatch[1])) {
      current = current.slice(0, bracketMatch.index).trim();
      changed = true;
      continue;
    }

    const dashMatch = /\s+[-–—]\s+([^-–—]+)$/.exec(current);
    if (dashMatch && EDITION_SUFFIX_TERMS_REGEX.test(dashMatch[1])) {
      current = current.slice(0, dashMatch.index).trim();
      changed = true;
      continue;
    }
  }

  return current.replace(/[\s\-–—]+$/, "").trim() || String(rawTitle || "").trim();
}

export function scoreTitleMatch(
  rawQuery?: string | null,
  rawTitle?: string | null,
): number {
  const raw = String(rawTitle || "");
  const rawScore = scoreSearchMatch(rawQuery, raw);
  const cleaned = stripEditionSuffixes(raw);
  if (cleaned && cleaned !== raw) {
    const cleanScore = scoreSearchMatch(rawQuery, cleaned);
    return Math.max(rawScore, Math.max(0, cleanScore - 1));
  }
  return rawScore;
}

export function scoreCombinedMatch(
  rawQuery?: string | null,
  rawPrimary?: string | null,
  rawSecondary?: string | null,
): number {
  const q = normalizeSearchText(rawQuery);
  const p = normalizeSearchText(rawPrimary);
  const s = normalizeSearchText(rawSecondary);
  if (!q || !p || !s) return 0;

  const qTokens = tokenize(q);
  if (qTokens.length < 2) return 0;

  const pTokens = tokenize(p);
  const sTokens = tokenize(s);
  if (!pTokens.length || !sTokens.length) return 0;

  const tokenMatches = (qt: string, tokens: string[]) => {
    if (tokens.some((t) => t === qt)) return 1.0;
    if (tokens.some((t) => t.startsWith(qt))) return 0.85;
    return 0;
  };

  // Require both sides to contribute (neither alone covers 100% of query tokens)
  const primaryCoversAll = qTokens.every((qt) => tokenMatches(qt, pTokens) > 0);
  const secondaryCoversAll = qTokens.every((qt) => tokenMatches(qt, sTokens) > 0);
  if (primaryCoversAll || secondaryCoversAll) return 0;

  let sumQuality = 0;
  let usedPrimary = false;
  let usedSecondary = false;
  for (const qt of qTokens) {
    const pq = tokenMatches(qt, pTokens);
    const sq = tokenMatches(qt, sTokens);
    const best = Math.max(pq, sq);
    if (best === 0) return 0;
    if (pq >= sq && pq > 0) usedPrimary = true;
    if (sq >= pq && sq > 0) usedSecondary = true;
    sumQuality += best;
  }

  if (!usedPrimary || !usedSecondary) return 0;

  const avgQuality = sumQuality / qTokens.length;
  return Math.min(96, Math.max(86, Math.round(86 + 10 * ((avgQuality - 0.85) / 0.15))));
}

const HARD_JUNK_TERMS = [
  "karaoke",
  "tribute",
  "originally performed by",
  "made famous by",
  "in the style of",
  "ringtone",
  "lullaby",
  "8 bit",
  "music box",
  "midi",
  "soundalike",
  "backing track",
  "vocal version of",
];

const SOFT_DERIVATIVE_TERMS = [
  "sped up",
  "slowed",
  "reverb",
  "nightcore",
  "lo fi",
  "lofi",
  "cover",
  "instrumental",
  "acoustic",
  "live at",
  "live from",
  "live in",
  "remix",
  "demo",
  "mashup",
  "piano version",
  "guitar version",
];

function containsNormalizedTerm(haystackNorm: string, term: string): boolean {
  if (!haystackNorm) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystackNorm);
}

export function computeNoisePenalty(
  rawQuery?: string | null,
  rawTitle?: string | null,
  rawArtist?: string | null,
): number {
  const qNorm = normalizeSearchText(rawQuery);
  const targetNorm = `${normalizeSearchText(rawTitle)} ${normalizeSearchText(rawArtist)}`.trim();
  if (!targetNorm) return 0;

  for (const term of HARD_JUNK_TERMS) {
    if (
      containsNormalizedTerm(targetNorm, term) &&
      !containsNormalizedTerm(qNorm, term)
    ) {
      return -28;
    }
  }

  for (const term of SOFT_DERIVATIVE_TERMS) {
    if (
      containsNormalizedTerm(targetNorm, term) &&
      !containsNormalizedTerm(qNorm, term)
    ) {
      return -10;
    }
  }

  return 0;
}

export function clamp01(value?: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

interface ScoredCandidate<T> {
  item: T;
  idx: number;
  textScore: number;
  effectivePop: number;
  finalScore: number;
  isTopHit: boolean;
  providerRank?: number;
}

function computeRelevanceFactor(
  textScore: number,
  isTopHit: boolean,
  isExactArtistIndirect: boolean,
): number {
  if (textScore >= 45 || isTopHit || isExactArtistIndirect) return 1.0;
  if (textScore >= 20) return 0.65;
  if (textScore > 0) return 0.35;
  return 0.25;
}

export function filterBottomNoise<
  T extends { isTopHit?: boolean; providerRank?: number },
>(scored: Array<ScoredCandidate<T>>): Array<ScoredCandidate<T>> {
  if (scored.length <= 1) return scored;
  const hasProviderRank = scored.some(
    (s) => typeof s.providerRank === "number",
  );
  if (!hasProviderRank) return scored;

  const hasStrongMatch = scored.some(
    (s) => s.textScore >= 50 || s.isTopHit,
  );
  if (!hasStrongMatch) return scored;

  const filtered = scored.filter((s) => {
    const isBottomNoise =
      s.textScore === 0 &&
      !s.isTopHit &&
      s.effectivePop < 0.15 &&
      (s.providerRank ?? 99) >= 5;
    return !isBottomNoise;
  });

  return filtered.length > 0 ? filtered : scored;
}

export interface SearchRankableArtist {
  name?: string | null;
  popularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  is_followed?: boolean;
  isFollowed?: boolean;
}

export interface SearchRankableAlbum {
  title?: string | null;
  artist?: string | null;
  artist_name?: string | null;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  is_saved?: boolean;
  isSaved?: boolean;
}

export interface SearchRankableTrack {
  title?: string | null;
  artist?: string | null;
  artist_name?: string | null;
  album?: string | null;
  album_title?: string | null;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  play_count?: number;
}

export function rankSearchGroup<
  TArtist extends SearchRankableArtist,
  TAlbum extends SearchRankableAlbum,
  TTrack extends SearchRankableTrack,
>(
  query: string,
  group: {
    artists: TArtist[];
    albums: TAlbum[];
    tracks: TTrack[];
  },
): {
  artists: TArtist[];
  albums: TAlbum[];
  tracks: TTrack[];
  sectionOrder: SearchSectionKey[];
} {
  const scoredArtists: Array<ScoredCandidate<TArtist>> = group.artists.map(
    (a, idx) => {
      const textScore = scoreSearchMatch(query, a.name);
      const effectivePop = clamp01(a.popularity);
      const isTopHit = Boolean(a.isTopHit);
      const rf = computeRelevanceFactor(textScore, isTopHit, false);
      const popBoost = effectivePop * 32 * rf;
      const topHitBoost = isTopHit ? 18 : 0;
      const providerRankBoost =
        typeof a.providerRank === "number"
          ? (6 / (1 + Math.max(0, a.providerRank) * 0.35)) * rf
          : 0;
      const localAffinityBoost = a.is_followed || a.isFollowed ? 6 : 0;
      const noisePenalty = computeNoisePenalty(query, a.name, undefined);
      const finalScore =
        textScore +
        popBoost +
        topHitBoost +
        providerRankBoost +
        localAffinityBoost +
        noisePenalty;
      return {
        item: a,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: a.providerRank,
      };
    },
  );
  scoredArtists.sort(
    (a, b) =>
      b.finalScore - a.finalScore ||
      b.effectivePop - a.effectivePop ||
      a.idx - b.idx,
  );
  const filteredArtists = filterBottomNoise(scoredArtists);

  const scoredAlbums: Array<ScoredCandidate<TAlbum>> = group.albums.map(
    (al, idx) => {
      const artistName = al.artist_name || al.artist;
      const direct = scoreTitleMatch(query, al.title);
      const combined = scoreCombinedMatch(query, artistName, al.title);
      const indirect = scoreIndirectMatch(query, artistName);
      const textScore = Math.max(direct, combined, indirect);
      const isExactArtistIndirect = scoreSearchMatch(query, artistName) >= 80;

      const hasAlbumPop = typeof al.popularity === "number";
      const hasArtistPop = typeof al.artistPopularity === "number";
      const effectivePop =
        hasAlbumPop && hasArtistPop
          ? 0.7 * clamp01(al.popularity) + 0.3 * clamp01(al.artistPopularity)
          : hasAlbumPop
            ? clamp01(al.popularity)
            : hasArtistPop
              ? clamp01(al.artistPopularity) * 0.75
              : 0;

      const isTopHit = Boolean(al.isTopHit);
      const rf = computeRelevanceFactor(
        textScore,
        isTopHit,
        isExactArtistIndirect,
      );
      const popBoost = effectivePop * 32 * rf;
      const topHitBoost = isTopHit ? 18 : 0;
      const providerRankBoost =
        typeof al.providerRank === "number"
          ? (6 / (1 + Math.max(0, al.providerRank) * 0.35)) * rf
          : 0;
      const localAffinityBoost = al.is_saved || al.isSaved ? 6 : 0;
      const noisePenalty = computeNoisePenalty(query, al.title, artistName);
      const finalScore =
        textScore +
        popBoost +
        topHitBoost +
        providerRankBoost +
        localAffinityBoost +
        noisePenalty;

      return {
        item: al,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: al.providerRank,
      };
    },
  );
  scoredAlbums.sort(
    (a, b) =>
      b.finalScore - a.finalScore ||
      b.effectivePop - a.effectivePop ||
      a.idx - b.idx,
  );
  const filteredAlbums = filterBottomNoise(scoredAlbums);

  const scoredTracks: Array<ScoredCandidate<TTrack>> = group.tracks.map(
    (t, idx) => {
      const artistName = t.artist_name || t.artist;
      const albumTitle = t.album_title || t.album;
      const direct = scoreTitleMatch(query, t.title);
      const combinedArtist = scoreCombinedMatch(query, artistName, t.title);
      const combinedAlbum = scoreCombinedMatch(query, albumTitle, t.title);
      const indirect = scoreIndirectMatch(query, artistName, albumTitle);
      const textScore = Math.max(
        direct,
        combinedArtist,
        combinedAlbum,
        indirect,
      );
      const isExactArtistIndirect = scoreSearchMatch(query, artistName) >= 80;

      const hasTrackPop = typeof t.popularity === "number";
      const hasArtistPop = typeof t.artistPopularity === "number";
      const effectivePop =
        hasTrackPop && hasArtistPop
          ? 0.8 * clamp01(t.popularity) + 0.2 * clamp01(t.artistPopularity)
          : hasTrackPop
            ? clamp01(t.popularity)
            : hasArtistPop
              ? clamp01(t.artistPopularity) * 0.7
              : 0;

      const isTopHit = Boolean(t.isTopHit);
      const rf = computeRelevanceFactor(
        textScore,
        isTopHit,
        isExactArtistIndirect,
      );
      const popBoost = effectivePop * 32 * rf;
      const topHitBoost = isTopHit ? 18 : 0;
      const providerRankBoost =
        typeof t.providerRank === "number"
          ? (6 / (1 + Math.max(0, t.providerRank) * 0.35)) * rf
          : 0;
      const playCount = Number(t.play_count) || 0;
      const localAffinityBoost =
        playCount > 0 ? Math.min(8, Math.log10(playCount + 1) * 4) : 0;
      const noisePenalty = computeNoisePenalty(query, t.title, artistName);
      const finalScore =
        textScore +
        popBoost +
        topHitBoost +
        providerRankBoost +
        localAffinityBoost +
        noisePenalty;

      return {
        item: t,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: t.providerRank,
      };
    },
  );
  scoredTracks.sort(
    (a, b) =>
      b.finalScore - a.finalScore ||
      b.effectivePop - a.effectivePop ||
      a.idx - b.idx,
  );
  const filteredTracks = filterBottomNoise(scoredTracks);

  const sectionOrder = computeSectionOrder({
    artists: filteredArtists.length > 0 ? filteredArtists[0].finalScore : 0,
    albums: filteredAlbums.length > 0 ? filteredAlbums[0].finalScore : 0,
    tracks: filteredTracks.length > 0 ? filteredTracks[0].finalScore : 0,
  });

  return {
    artists: filteredArtists.map((s) => s.item),
    albums: filteredAlbums.map((s) => s.item),
    tracks: filteredTracks.map((s) => s.item),
    sectionOrder,
  };
}
