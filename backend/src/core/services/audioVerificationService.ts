import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "../../config/index.js";
import { downloadCpuLimiter } from "./asyncLimiter.js";
import {
  lookupAcoustIdCandidates,
  type AcoustIdLookupCandidate,
} from "../../infrastructure/providers/acoustid.js";
import {
  isArtistCompatible,
  isBaseTitleArtistMatch,
  isCrossScriptArtistMatch,
  isTitleCompatible,
  normalizeTrackText,
  type AudioVerifyExpected,
} from "./audioVerificationMatcher.js";

const execFileAsync = promisify(execFile);

export {
  isArtistCompatible,
  isTitleCompatible,
  normalizeTrackText,
  type AudioVerifyExpected,
};

export interface AudioFingerprintResult {
  duration: number;
  fingerprint: string;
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

export async function extractAudioFingerprint(
  filePath: string,
  timeoutMs: number,
): Promise<AudioFingerprintResult | null> {
  try {
    const { stdout } = await downloadCpuLimiter.run(() =>
      execFileAsync("fpcalc", ["-json", filePath], {
        timeout: timeoutMs,
      }),
    );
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
  const bestRec = bestResult.recordings.find((rec) =>
    Boolean(rec.title?.trim()),
  );

  return {
    verdict: "mismatch",
    reason: "acoustid_contradiction",
    detectedTitle: bestRec?.title,
    detectedArtist: bestRec?.artists.join(", ") || undefined,
    score: bestResult.score,
  };
}
