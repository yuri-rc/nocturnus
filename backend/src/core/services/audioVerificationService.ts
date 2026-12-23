import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "../../config/index.js";
import {
  lookupAcoustIdCandidates,
  type AcoustIdLookupCandidate,
} from "../../infrastructure/providers/acoustid.js";

const execFileAsync = promisify(execFile);

const CATALOG_SUFFIX_RE =
  /\s*[\(\[]\s*(?:remaster(?:ed)?(?:\s+\d{4})?|radio\s+edit|album\s+version|single\s+version|explicit|clean|feat\.?[^\)\]]*|ft\.?[^\)\]]*|with\s+[^\)\]]*|mono|stereo|official\s+(?:audio|video|music\s+video|lyric\s+video)|lyrics?|audio|\d{4})\s*[\)\]]/gi;

const NON_LATIN_SCRIPT_RE = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const ANY_PARENTHETICAL_RE = /\s*[\(\[][^\)\]]*[\)\]]/g;

const VERSION_QUALIFIER_RE =
  /\b(?:acoustic|live|instrumental|remix|rework|slowed|sped\s+up|nightcore|karaoke|cover|demo|vip|dub|mashup|edit|extended|unplugged|a\s*capella|acapella)\b/i;

export interface AudioFingerprintResult {
  duration: number;
  fingerprint: string;
}

export interface AudioVerifyExpected {
  title: string;
  artist: string;
  trackArtist?: string;
  alternateTitles?: string[];
  recordingIds?: string[];
  duration?: number;
}

export interface AudioVerifyResult {
  verdict: "verified" | "skipped" | "mismatch";
  reason: string;
  detectedTitle?: string;
  detectedArtist?: string;
  score?: number;
}

export interface AudioVerifyDeps {
  enabled?: boolean;
  apiKey?: string;
  minScore?: number;
  timeoutMs?: number;
  extractFingerprint?: (
    filePath: string,
    timeoutMs: number,
  ) => Promise<AudioFingerprintResult | null>;
  lookupCandidates?: (
    fingerprint: string,
    duration: number,
    timeoutMs: number,
  ) => Promise<AcoustIdLookupCandidate[]>;
}

/**
 * Normalizes a track or artist label preserving non-Latin scripts (Hangul, CJK, Cyrillic)
 * while stripping Latin diacritics, catalog parentheticals, and punctuation.
 */
export function normalizeTrackText(value: string): string {
  if (!value) return "";
  return value
    .normalize("NFKC")
    .replace(CATALOG_SUFFIX_RE, " ")
    .toLowerCase()
    .replace(/\$/g, "s")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSymbolOnlyTitle(value: string): string {
  if (!value) return "";
  return value
    .normalize("NFKC")
    .replace(CATALOG_SUFFIX_RE, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length];
}

function isTypoCompatible(exp: string, cand: string): boolean {
  const maxLen = Math.max(exp.length, cand.length);
  if (maxLen < 10) return false;
  if (/\d$/.test(exp) !== /\d$/.test(cand)) return false;
  if (/\d$/.test(exp) && exp.slice(0, -1) === cand.slice(0, -1)) return false;

  const dist = levenshteinDistance(exp, cand);
  if (dist > 2) return false;
  return 1 - dist / maxLen >= 0.88;
}

function getRelevantTokens(normalized: string): string[] {
  if (!normalized) return [];
  return normalized.split(" ").filter((token) => {
    if (!token) return false;
    if (token.length === 1 && !NON_LATIN_SCRIPT_RE.test(token)) {
      return false;
    }
    return true;
  });
}

function isPairTitleCompatible(exp: string, cand: string): boolean {
  if (!exp || !cand) return false;
  if (exp === cand) return true;

  const shorter = exp.length <= cand.length ? exp : cand;
  const minContainsLen = NON_LATIN_SCRIPT_RE.test(shorter) ? 2 : 3;
  if (
    shorter.length >= minContainsLen &&
    (exp.includes(cand) || cand.includes(exp))
  ) {
    return true;
  }

  const expTokens = getRelevantTokens(exp);
  const candTokens = getRelevantTokens(cand);
  if (!expTokens.length || !candTokens.length) return false;

  const expSet = new Set(expTokens);
  const candSet = new Set(candTokens);

  let intersection = 0;
  for (const token of expSet) {
    if (candSet.has(token)) intersection += 1;
  }

  const minSetSize = Math.min(expSet.size, candSet.size);
  const minCoverage = intersection / minSetSize;
  const dice = (2 * intersection) / (expSet.size + candSet.size);

  if (minCoverage >= 0.6 && dice >= 0.5) {
    return true;
  }

  return isTypoCompatible(exp, cand);
}

export function isTitleCompatible(
  expectedTitles: string[],
  candidateTitle: string,
): boolean {
  const cand = normalizeTrackText(candidateTitle);
  const candRaw = normalizeSymbolOnlyTitle(candidateTitle);

  if (!cand && !candRaw) return false;

  for (const rawExpected of expectedTitles) {
    const exp = normalizeTrackText(rawExpected);
    if (exp && cand && isPairTitleCompatible(exp, cand)) {
      return true;
    }
    if (!exp && !cand) {
      const expRaw = normalizeSymbolOnlyTitle(rawExpected);
      if (expRaw && candRaw && expRaw === candRaw) {
        return true;
      }
    }
  }
  return false;
}

function splitArtistNames(artists: string[]): string[] {
  const out: string[] = [];
  for (const item of artists) {
    if (!item) continue;
    const parts = item.split(/(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)/i);
    for (const part of parts) {
      const normalized = normalizeTrackText(part);
      if (normalized) out.push(normalized);
    }
  }
  return out;
}

export function isArtistCompatible(
  expectedArtists: string[],
  candidateArtists: string[],
): boolean {
  const expList = splitArtistNames(expectedArtists);
  const candList = splitArtistNames(candidateArtists);

  if (!expList.length || !candList.length) {
    return true;
  }

  for (const exp of expList) {
    for (const cand of candList) {
      if (exp === cand || exp.includes(cand) || cand.includes(exp)) {
        return true;
      }
    }
  }
  return false;
}

export async function extractAudioFingerprint(
  filePath: string,
  timeoutMs: number,
): Promise<AudioFingerprintResult | null> {
  try {
    const { stdout } = await execFileAsync("fpcalc", ["-json", filePath], {
      timeout: timeoutMs,
    });
    const parsed = JSON.parse(stdout || "{}") as {
      duration?: unknown;
      fingerprint?: unknown;
    };
    if (
      typeof parsed.duration === "number" &&
      Number.isFinite(parsed.duration) &&
      typeof parsed.fingerprint === "string" &&
      parsed.fingerprint.trim().length > 0
    ) {
      return {
        duration: parsed.duration,
        fingerprint: parsed.fingerprint.trim(),
      };
    }
    console.warn(
      "[verify] fpcalc retornou payload incompleto; seguindo sem verificação acústica",
    );
    return null;
  } catch {
    console.warn(
      "[verify] fpcalc indisponível/falhou; seguindo sem verificação acústica",
    );
    return null;
  }
}

function isCrossScriptArtistMatch(
  expected: AudioVerifyExpected,
  expectedTitles: string[],
  rec: { title: string; artists: string[] },
  fpDuration: number,
  score: number,
): boolean {
  if (score < 0.9) return false;
  const candIsNonLatin = NON_LATIN_SCRIPT_RE.test(rec.title);
  const expHasNonLatin = expectedTitles.some((t) =>
    NON_LATIN_SCRIPT_RE.test(t),
  );
  if (candIsNonLatin === expHasNonLatin) return false;

  const expectedArtists = [expected.artist, expected.trackArtist || ""].filter(
    Boolean,
  );
  if (
    expectedArtists.length > 0 &&
    rec.artists.length > 0 &&
    !isArtistCompatible(expectedArtists, rec.artists)
  ) {
    return false;
  }

  if (
    typeof expected.duration === "number" &&
    expected.duration > 0 &&
    Math.abs(fpDuration - expected.duration) > 15
  ) {
    return false;
  }

  return true;
}

function isBaseTitleArtistMatch(
  expected: AudioVerifyExpected,
  expectedTitles: string[],
  rec: { title: string; artists: string[] },
  fpDuration: number,
  score: number,
): boolean {
  if (score < 0.9) return false;

  const candParens = (rec.title.match(ANY_PARENTHETICAL_RE) || []).join(" ");
  if (VERSION_QUALIFIER_RE.test(candParens)) return false;

  const candBase = normalizeTrackText(rec.title.replace(ANY_PARENTHETICAL_RE, " "));
  if (!candBase || candBase.length < 3) return false;

  const baseMatches = expectedTitles.some((rawExpected) => {
    const expParens = (rawExpected.match(ANY_PARENTHETICAL_RE) || []).join(" ");
    if (!expParens && !candParens) return false;
    if (VERSION_QUALIFIER_RE.test(expParens)) return false;
    const expBase = normalizeTrackText(rawExpected.replace(ANY_PARENTHETICAL_RE, " "));
    return Boolean(expBase) && isPairTitleCompatible(expBase, candBase);
  });
  if (!baseMatches) return false;

  const expectedArtists = [expected.artist, expected.trackArtist || ""].filter(
    Boolean,
  );
  if (
    expectedArtists.length > 0 &&
    rec.artists.length > 0 &&
    !isArtistCompatible(expectedArtists, rec.artists)
  ) {
    return false;
  }

  if (
    typeof expected.duration === "number" &&
    expected.duration > 0 &&
    Math.abs(fpDuration - expected.duration) > 15
  ) {
    return false;
  }

  return true;
}

export async function verifyDownloadedAudio(
  filePath: string,
  expected: AudioVerifyExpected,
  deps: AudioVerifyDeps = {},
): Promise<AudioVerifyResult> {
  const enabled = deps.enabled ?? config.audioVerifyEnabled;
  const apiKey = deps.apiKey ?? config.acoustidApiKey;
  const minScore = deps.minScore ?? config.audioVerifyMinScore;
  const timeoutMs = deps.timeoutMs ?? config.audioVerifyTimeoutMs;

  if (!enabled || !apiKey?.trim() || !expected.title?.trim()) {
    return { verdict: "skipped", reason: "disabled_or_missing_config" };
  }

  const extractFn = deps.extractFingerprint ?? extractAudioFingerprint;
  const fp = await extractFn(filePath, timeoutMs);
  if (!fp) {
    return { verdict: "skipped", reason: "fpcalc_unavailable" };
  }

  const lookupFn = deps.lookupCandidates ?? lookupAcoustIdCandidates;
  let candidates: AcoustIdLookupCandidate[] = [];
  try {
    candidates = await lookupFn(fp.fingerprint, fp.duration, timeoutMs);
  } catch {
    return { verdict: "skipped", reason: "acoustid_unavailable_or_unmatched" };
  }

  if (!candidates.length) {
    return { verdict: "skipped", reason: "acoustid_unavailable_or_unmatched" };
  }

  const confidentResults = candidates
    .filter(
      (result) =>
        result.score >= minScore &&
        result.recordings.some((rec) => Boolean(rec.title?.trim())),
    )
    .sort((a, b) => b.score - a.score);

  if (!confidentResults.length) {
    return { verdict: "skipped", reason: "below_confidence_threshold" };
  }

  const expectedTitles = [
    expected.title,
    ...(expected.alternateTitles || []),
  ].filter(Boolean);
  const expectedRecordingIds = new Set(
    (expected.recordingIds || []).filter(Boolean),
  );

  for (const result of confidentResults) {
    for (const rec of result.recordings) {
      if (expectedRecordingIds.has(rec.id)) {
        return {
          verdict: "verified",
          reason: "musicbrainz_recording_id_match",
          detectedTitle: rec.title,
          detectedArtist: rec.artists.join(", ") || undefined,
          score: result.score,
        };
      }
      if (rec.title && isTitleCompatible(expectedTitles, rec.title)) {
        return {
          verdict: "verified",
          reason: "title_match",
          detectedTitle: rec.title,
          detectedArtist: rec.artists.join(", ") || undefined,
          score: result.score,
        };
      }
      if (
        rec.title &&
        isCrossScriptArtistMatch(
          expected,
          expectedTitles,
          { title: rec.title, artists: rec.artists },
          fp.duration,
          result.score,
        )
      ) {
        return {
          verdict: "verified",
          reason: "cross_script_artist_match",
          detectedTitle: rec.title,
          detectedArtist: rec.artists.join(", ") || undefined,
          score: result.score,
        };
      }
      if (
        rec.title &&
        isBaseTitleArtistMatch(
          expected,
          expectedTitles,
          { title: rec.title, artists: rec.artists },
          fp.duration,
          result.score,
        )
      ) {
        return {
          verdict: "verified",
          reason: "base_title_artist_match",
          detectedTitle: rec.title,
          detectedArtist: rec.artists.join(", ") || undefined,
          score: result.score,
        };
      }
    }
  }

  const bestResult = confidentResults[0];
  const bestRec = bestResult.recordings.find((rec) => Boolean(rec.title?.trim()));

  return {
    verdict: "mismatch",
    reason: "acoustid_contradiction",
    detectedTitle: bestRec?.title,
    detectedArtist: bestRec?.artists.join(", ") || undefined,
    score: bestResult.score,
  };
}
