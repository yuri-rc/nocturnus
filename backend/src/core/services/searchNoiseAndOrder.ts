import { normalizeSearchText } from "./searchTextScoring.js";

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
  const targetNorm =
    `${normalizeSearchText(rawTitle)} ${normalizeSearchText(rawArtist)}`.trim();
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

export interface ScoredCandidate<T> {
  item: T;
  idx: number;
  textScore: number;
  effectivePop: number;
  finalScore: number;
  isTopHit: boolean;
  providerRank?: number;
}

export function computeRelevanceFactor(
  textScore: number,
  isTopHit: boolean,
  isExactArtistIndirect: boolean,
): number {
  if (textScore >= 45 || isTopHit || isExactArtistIndirect) return 1.0;
  if (textScore >= 20) return 0.65;
  if (textScore > 0) return 0.35;
  return 0.25;
}

export function computeCandidateFinalScore(params: {
  textScore: number;
  effectivePop: number;
  isTopHit: boolean;
  isExactArtistIndirect: boolean;
  providerRank?: number;
  localAffinityBoost: number;
  noisePenalty: number;
}): number {
  const {
    textScore,
    effectivePop,
    isTopHit,
    isExactArtistIndirect,
    providerRank,
    localAffinityBoost,
    noisePenalty,
  } = params;
  const rf = computeRelevanceFactor(textScore, isTopHit, isExactArtistIndirect);
  const popBoost = effectivePop * 32 * rf;
  const topHitBoost = isTopHit ? 18 : 0;
  const providerRankBoost =
    typeof providerRank === "number"
      ? (6 / (1 + Math.max(0, providerRank) * 0.35)) * rf
      : 0;
  return (
    textScore +
    popBoost +
    topHitBoost +
    providerRankBoost +
    localAffinityBoost +
    noisePenalty
  );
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
