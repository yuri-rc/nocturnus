const PROTECTED_WORK_REGEX =
  /\b(live|unplugged|remix(?:es)?|acoustic|instrumental|orchestral|demos?|b-?sides|rarities|commentary|karaoke|pt\.?\s*\d+|part\s*\d+|vol\.?\s*\d+|volume\s*\d+|disc\s*\d+)\b/i;

const EDITION_SUFFIX_REGEX =
  /\b(deluxe|super\s+deluxe|expanded|special\s+edition|anniversary|collector'?s\s+edition|bonus\s+tracks?|complete\s+edition|tour\s+edition|international\s+edition|platinum\s+edition|legacy\s+edition|definitive\s+edition|standard\s+edition|explicit|clean|edited|remaster(?:ed)?|reissue|dolby\s+atmos|spatial\s+audio|sony\s+360(?:\s*ra)?|stereo|mono|album\s+version|single\s+version|radio\s+edit|super\s+expanded|digital\s+edition|\d{4}\s+remaster(?:ed)?|\d+(?:st|nd|rd|th)\s+anniversary(?:\s+edition)?)\b/i;

function normDedupText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isEditionSegment(segment: string): boolean {
  const clean = segment.trim();
  if (!clean) return false;
  if (PROTECTED_WORK_REGEX.test(clean)) return false;
  if (EDITION_SUFFIX_REGEX.test(clean)) return true;
  if (/^(?:19|20)\d{2}$/.test(clean)) return true;
  return false;
}

/**
 * Strips packaging, edition, and mastering suffixes from an album title
 * while preserving distinct works (live, remix, acoustic, vol. 1/2, etc.).
 */
export function stripAlbumEditionSuffixes(rawTitle: string): string {
  let current = String(rawTitle || "").trim();
  if (!current) return "";

  let changed = true;
  while (changed) {
    changed = false;

    const parenMatch = /\s*\(([^()]*)\)\s*$/.exec(current);
    if (parenMatch && isEditionSegment(parenMatch[1])) {
      current = current.slice(0, parenMatch.index).trim();
      changed = true;
      continue;
    }

    const bracketMatch = /\s*\[([^\[\]]*)\]\s*$/.exec(current);
    if (bracketMatch && isEditionSegment(bracketMatch[1])) {
      current = current.slice(0, bracketMatch.index).trim();
      changed = true;
      continue;
    }

    const dashMatch = /\s+[-–—:]\s+([^-–—:]+)$/.exec(current);
    if (dashMatch && isEditionSegment(dashMatch[1])) {
      current = current.slice(0, dashMatch.index).trim();
      changed = true;
      continue;
    }
  }

  return current.replace(/[\s\-–—:]+$/, "").trim() || String(rawTitle || "").trim();
}

export function canonicalAlbumKey(
  artist: string,
  title: string,
  albumType?: string,
  totalTracks?: number,
): string {
  const normArtist = normDedupText(artist);
  const normBaseTitle = normDedupText(stripAlbumEditionSuffixes(title));
  const rawType = String(albumType || "album").toLowerCase();
  const isSingleTrack =
    rawType === "single" && (totalTracks === undefined || totalTracks <= 2);
  const bucket = isSingleTrack ? "single" : "release";
  return `${normArtist}::${normBaseTitle}::${bucket}`;
}

export interface CanonicalAlbumCandidate {
  title: string;
  artist?: string;
  artist_name?: string;
  albumType?: string;
  year?: number | null;
  releaseDate?: string | null;
  totalTracks?: number;
  total_tracks?: number;
  trackCount?: number;
  explicit?: boolean;
  mediaTags?: string[];
  popularity?: number;
  providerRank?: number;
  downloadedTracks?: number;
  downloaded_tracks?: number;
  isSaved?: boolean;
  is_saved?: boolean;
  localAlbumId?: string | null;
  externalId?: string | null;
  image?: string | null;
}

function getTrackCount(item: CanonicalAlbumCandidate): number {
  return Number(item.totalTracks ?? item.total_tracks ?? item.trackCount ?? 0) || 0;
}

function getLocalPresenceScore(item: CanonicalAlbumCandidate): number {
  const downloaded = Number(item.downloadedTracks ?? item.downloaded_tracks ?? 0) || 0;
  const saved = Boolean(item.isSaved ?? item.is_saved);
  if (downloaded > 0) return 2;
  if (saved || item.localAlbumId) return 1;
  return 0;
}

function isCensoredEdition(item: CanonicalAlbumCandidate): boolean {
  if (item.explicit === false && /\b(clean|edited)\b/i.test(item.title)) {
    return true;
  }
  return /\(\s*(clean|edited)(?:\s+version|\s+edition)?\s*\)|\[\s*(clean|edited)\s*\]|\bclean\s+version\b/i.test(
    item.title,
  );
}

function isAtmosOnlyEdition(item: CanonicalAlbumCandidate): boolean {
  const tags = Array.isArray(item.mediaTags)
    ? item.mediaTags.map((t) => String(t).toUpperCase())
    : [];
  if (tags.length > 0) {
    const hasStereoOrLossless = tags.some(
      (t) => t === "LOSSLESS" || t === "HIRES_LOSSLESS" || t === "STEREO",
    );
    const hasSpatial = tags.some(
      (t) => t === "DOLBY_ATMOS" || t === "SONY_360RA",
    );
    if (hasSpatial && !hasStereoOrLossless) return true;
  }
  return /\b(dolby\s+atmos|spatial\s+audio|sony\s+360)\b/i.test(item.title);
}

function extractValidYear(item: CanonicalAlbumCandidate): number | undefined {
  if (typeof item.year === "number" && item.year >= 1900 && item.year <= 2100) {
    return item.year;
  }
  if (item.releaseDate) {
    const y = parseInt(String(item.releaseDate).slice(0, 4), 10);
    if (Number.isFinite(y) && y >= 1900 && y <= 2100) return y;
  }
  return undefined;
}

function pickCanonicalWinner<T extends CanonicalAlbumCandidate>(group: T[]): T {
  const sorted = [...group].sort((a, b) => {
    const localDiff = getLocalPresenceScore(b) - getLocalPresenceScore(a);
    if (localDiff !== 0) return localDiff;

    const cleanDiff = Number(isCensoredEdition(a)) - Number(isCensoredEdition(b));
    if (cleanDiff !== 0) return cleanDiff;

    const explicitDiff =
      Number(b.explicit === true) - Number(a.explicit === true);
    if (explicitDiff !== 0) return explicitDiff;

    const atmosDiff =
      Number(isAtmosOnlyEdition(a)) - Number(isAtmosOnlyEdition(b));
    if (atmosDiff !== 0) return atmosDiff;

    const popA = typeof a.popularity === "number" ? a.popularity : undefined;
    const popB = typeof b.popularity === "number" ? b.popularity : undefined;
    if (popA !== undefined && popB !== undefined && Math.abs(popA - popB) >= 0.1) {
      return popB - popA;
    }

    const tracksDiff = getTrackCount(b) - getTrackCount(a);
    if (tracksDiff !== 0) return tracksDiff;

    if (popA !== undefined && popB !== undefined && popA !== popB) {
      return popB - popA;
    }

    const aCleanTitle = stripAlbumEditionSuffixes(a.title) === a.title ? 1 : 0;
    const bCleanTitle = stripAlbumEditionSuffixes(b.title) === b.title ? 1 : 0;
    if (bCleanTitle !== aCleanTitle) return bCleanTitle - aCleanTitle;

    const rankA = typeof a.providerRank === "number" ? a.providerRank : 9999;
    const rankB = typeof b.providerRank === "number" ? b.providerRank : 9999;
    if (rankA !== rankB) return rankA - rankB;

    return a.title.length - b.title.length;
  });

  const winner = { ...sorted[0] };

  let earliestYear: number | undefined;
  let earliestDate: string | undefined;
  for (const item of group) {
    const y = extractValidYear(item);
    if (y !== undefined && (earliestYear === undefined || y < earliestYear)) {
      earliestYear = y;
    }
    if (item.releaseDate && /^\d{4}/.test(item.releaseDate)) {
      if (!earliestDate || item.releaseDate.localeCompare(earliestDate) < 0) {
        earliestDate = item.releaseDate;
      }
    }
  }

  if (earliestYear !== undefined) {
    const winnerYear = extractValidYear(winner);
    if (winnerYear === undefined || earliestYear < winnerYear) {
      winner.year = earliestYear;
      if (earliestDate) {
        winner.releaseDate = earliestDate;
      } else if (winner.releaseDate) {
        winner.releaseDate = `${earliestYear}${winner.releaseDate.slice(4)}`;
      }
    }
  }

  // If winner is local and missing externalId or image, inherit from best external candidate
  if (!winner.externalId) {
    const ext = sorted.find((c) => c.externalId);
    if (ext?.externalId) winner.externalId = ext.externalId;
  }
  if (!winner.image) {
    const withImg = sorted.find((c) => c.image);
    if (withImg?.image) winner.image = withImg.image;
  }

  return winner;
}

/**
 * Collapses duplicate album editions (Deluxe, Expanded, Remastered, Explicit/Clean,
 * Atmos-only, reissues) into a single canonical entry while preserving distinct works.
 */
export function deduplicateCanonicalAlbums<T extends CanonicalAlbumCandidate>(
  items: T[],
): T[] {
  if (items.length <= 1) return items;
  const groups = new Map<string, T[]>();
  const order: string[] = [];

  for (const item of items) {
    const artist = item.artist ?? item.artist_name ?? "";
    const key = canonicalAlbumKey(
      artist,
      item.title,
      item.albumType,
      getTrackCount(item) || undefined,
    );
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
      order.push(key);
    }
    list.push(item);
  }

  return order.map((key) => pickCanonicalWinner(groups.get(key)!));
}
