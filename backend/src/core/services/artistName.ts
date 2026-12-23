const COMMA_ARTIST_ALLOWLIST = new Set([
  "tyler, the creator",
  "earth, wind & fire",
  "crosby, stills & nash",
  "crosby, stills, nash & young",
  "emerson, lake & palmer",
  "peter, paul and mary",
  "portugal, the man",
  "now, now",
  "black, white & blues",
]);

/**
 * Extracts the primary artist name from a comma-separated credit string
 * (e.g., "FBC, Go Dassisti" -> "FBC"), preserving known band names that
 * legitimately contain commas.
 */
export function extractPrimaryArtist(raw: string | null | undefined): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed || !trimmed.includes(",")) return trimmed;

  const lower = trimmed.toLowerCase();
  for (const allowed of COMMA_ARTIST_ALLOWLIST) {
    if (lower === allowed || lower.startsWith(`${allowed},`)) {
      return trimmed.slice(0, allowed.length).trim();
    }
  }

  const first = trimmed.split(",")[0]?.trim();
  return first || trimmed;
}
