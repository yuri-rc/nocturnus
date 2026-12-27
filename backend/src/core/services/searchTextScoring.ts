export function normalizeSearchText(value?: string | null): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(normalized: string): string[] {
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
        const ratio =
          Math.min(qt.length, tt.length) / Math.max(qt.length, tt.length);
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

  const wholeMax = Math.max(queryNorm.length, targetNorm.length);
  const wholeDist =
    wholeMax <= 40 ? levenshtein(queryNorm, targetNorm) : wholeMax;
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

  return (
    current.replace(/[\s\-–—]+$/, "").trim() || String(rawTitle || "").trim()
  );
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

  const primaryCoversAll = qTokens.every((qt) => tokenMatches(qt, pTokens) > 0);
  const secondaryCoversAll = qTokens.every(
    (qt) => tokenMatches(qt, sTokens) > 0,
  );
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
  return Math.min(
    96,
    Math.max(86, Math.round(86 + 10 * ((avgQuality - 0.85) / 0.15))),
  );
}
