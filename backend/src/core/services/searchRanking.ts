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

export function rankSearchGroup<
  TArtist extends { name?: string | null },
  TAlbum extends { title?: string | null; artist?: string | null; artist_name?: string | null },
  TTrack extends {
    title?: string | null;
    artist?: string | null;
    artist_name?: string | null;
    album?: string | null;
    album_title?: string | null;
  },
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
  const rankedArtists = rankItemsByScore(group.artists, (a) =>
    scoreSearchMatch(query, a.name),
  );

  const rankedAlbums = rankItemsByScore(group.albums, (al) => {
    const direct = scoreSearchMatch(query, al.title);
    const artistRaw = scoreSearchMatch(query, al.artist_name || al.artist);
    const indirect = scoreIndirectMatch(query, al.artist_name || al.artist);
    const artistBoost =
      rankedArtists.maxScore >= 85 && artistRaw >= 85
        ? Math.round(artistRaw * 0.85)
        : 0;
    return Math.max(direct, indirect, artistBoost);
  });

  const rankedTracks = rankItemsByScore(group.tracks, (t) => {
    const direct = scoreSearchMatch(query, t.title);
    const indirect = scoreIndirectMatch(
      query,
      t.artist_name || t.artist,
      t.album_title || t.album,
    );
    return Math.max(direct, indirect);
  });

  const sectionOrder = computeSectionOrder({
    artists: rankedArtists.maxScore,
    albums: rankedAlbums.maxScore,
    tracks: rankedTracks.maxScore,
  });

  return {
    artists: rankedArtists.items,
    albums: rankedAlbums.items,
    tracks: rankedTracks.items,
    sectionOrder,
  };
}
