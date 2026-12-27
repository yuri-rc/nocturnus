export const WEEKLY_TARGET_SIZE = 30;
export const WEEKLY_MAX_NEW_DOWNLOADS = 20;
export const WEEKLY_LOCAL_REDISCOVERY_TARGET = 10;
export const WEEKLY_MAX_TRACKS_PER_ARTIST = 2;
export const RECENT_PLAYS_WINDOW_SECONDS = 30 * 24 * 60 * 60; // 30 dias
export const ANTI_REPEAT_WINDOW_SECONDS = 56 * 24 * 60 * 60; // 8 semanas
export const MIN_RECENT_PLAYS_FOR_ACTIVITY = 5;
export const MIN_LIBRARY_ARTISTS_FOR_ACTIVITY = 3;
export const WEEKLY_CONTEXT_KEY = "discover_weekly";

export interface SeedArtist {
  id?: string;
  name: string;
  norm: string;
  weight: number;
}

export interface WeeklyCandidate {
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

export function interleaveWeeklyByArtist(
  items: WeeklyCandidate[],
): WeeklyCandidate[] {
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

export function createWeeklyCandidatePicker() {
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
      if (
        (countPerArtist.get(c.artistNameNorm) || 0) >=
        WEEKLY_MAX_TRACKS_PER_ARTIST
      ) {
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

  return { selected, pickFrom };
}
