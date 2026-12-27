import type {
  ArtistSprintEntry,
  PeriodType,
  RetrospectivePayload,
  TopAlbumItem,
  TopArtistItem,
  TopTrackItem,
} from "../types/retrospective.js";

export {
  calculateHonorableMentions,
  calculateListeningAge,
  calculateRhythm,
  determineArchetype,
} from "./retrospectiveInsights.js";

export function checkEligibility(periodType: PeriodType, plays: any[]): boolean {
  const totalPlays = plays.length;
  const totalSeconds = plays.reduce((acc, p) => acc + (p.listened_seconds || 0), 0);
  const uniqueArtists = new Set(plays.map((p) => p.artist_name)).size;
  return periodType === "monthly"
    ? totalPlays >= 10 && totalSeconds >= 1800
    : totalPlays >= 30 && uniqueArtists >= 3;
}

export function resolveTimeRange(
  periodType: PeriodType,
  periodKey: string,
): { startEpoch: number; endEpoch: number } | null {
  if (periodType === "monthly") {
    const parts = periodKey.split("-");
    if (parts.length !== 2) return null;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    if (isNaN(year) || isNaN(month) || month < 0 || month > 11) return null;
    const start = new Date(Date.UTC(year, month, 1, 3, 0, 0));
    const end = new Date(Date.UTC(year, month + 1, 1, 2, 59, 59));
    return {
      startEpoch: Math.floor(start.getTime() / 1000),
      endEpoch: Math.floor(end.getTime() / 1000),
    };
  }
  const year = parseInt(periodKey, 10);
  if (isNaN(year)) return null;
  const start = new Date(Date.UTC(year, 0, 1, 3, 0, 0));
  const end = new Date(Date.UTC(year, 11, 1, 2, 59, 59));
  return {
    startEpoch: Math.floor(start.getTime() / 1000),
    endEpoch: Math.floor(end.getTime() / 1000),
  };
}

export function formatCoverUrl(coverPath?: string | null): string | null {
  if (!coverPath) return null;
  const filename = coverPath.split("/").pop();
  return filename ? `/covers/${filename}` : null;
}

export function toBrtDateStr(epochSeconds: number): string {
  return new Date((epochSeconds - 3 * 3600) * 1000).toISOString().split("T")[0];
}

export function formatPeriodLabel(periodType: PeriodType, periodKey: string): string {
  if (periodType === "annual") return periodKey;
  const months = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
  ];
  const [year, monthStr] = periodKey.split("-");
  const monthIndex = parseInt(monthStr, 10) - 1;
  return `${months[monthIndex] ?? periodKey} ${year}`;
}

export function getPreviousPeriodKey(
  periodType: PeriodType,
  periodKey: string,
): string | null {
  if (periodType === "annual") {
    const y = parseInt(periodKey, 10);
    return isNaN(y) ? null : String(y - 1);
  }
  const parts = periodKey.split("-");
  let y = parseInt(parts[0], 10);
  let m = parseInt(parts[1], 10) - 1;
  if (m === 0) {
    y -= 1;
    m = 12;
  }
  return `${y}-${m.toString().padStart(2, "0")}`;
}

export function calculateTotals(
  plays: any[],
  prevTotalSeconds: number | null,
): RetrospectivePayload["totals"] {
  const totalSeconds = plays.reduce((acc, p) => acc + (p.listened_seconds || 0), 0);
  const deltaVsPreviousPercent =
    prevTotalSeconds != null && prevTotalSeconds > 0
      ? Math.round(((totalSeconds - prevTotalSeconds) / prevTotalSeconds) * 100)
      : null;

  return {
    totalSeconds,
    totalMinutes: Math.floor(totalSeconds / 60),
    totalHours: Number((totalSeconds / 3600).toFixed(1)),
    totalPlays: plays.length,
    uniqueTracks: new Set(plays.map((p) => p.track_id || p.track_title)).size,
    uniqueArtists: new Set(plays.map((p) => p.artist_name)).size,
    uniqueAlbums: new Set(plays.map((p) => p.album_title)).size,
    activeDays: new Set(plays.map((p) => toBrtDateStr(p.played_at))).size,
    deltaVsPreviousPercent,
  };
}

export function calculateTopTracks(plays: any[]): TopTrackItem[] {
  const map = new Map<string, any>();
  for (const p of plays) {
    const key = p.track_id || `${p.track_title}-${p.artist_name}`;
    const existing = map.get(key) || {
      trackId: p.track_id || key,
      title: p.track_title,
      artistName: p.artist_name,
      albumTitle: p.album_title,
      coverUrl: formatCoverUrl(p.cover_path),
      plays: 0,
      totalSeconds: 0,
      duration: p.duration || 0,
      completedCount: 0,
      dayCounts: {} as Record<string, number>,
    };
    existing.plays += 1;
    existing.totalSeconds += p.listened_seconds || 0;
    if (p.completed) existing.completedCount += 1;
    const dayStr = toBrtDateStr(p.played_at);
    existing.dayCounts[dayStr] = (existing.dayCounts[dayStr] || 0) + 1;
    map.set(key, existing);
  }

  return Array.from(map.values())
    .sort((a, b) => b.plays - a.plays || b.totalSeconds - a.totalSeconds)
    .map((item, index) => {
      let peakDay = "";
      let peakDayPlays = 0;
      for (const [day, count] of Object.entries(item.dayCounts as Record<string, number>)) {
        if (count > peakDayPlays) {
          peakDayPlays = count;
          peakDay = day;
        }
      }
      return {
        rank: index + 1,
        trackId: item.trackId,
        title: item.title,
        artistName: item.artistName,
        albumTitle: item.albumTitle,
        coverUrl: item.coverUrl,
        plays: item.plays,
        totalSeconds: item.totalSeconds,
        duration: item.duration,
        completionRate: Number((item.completedCount / item.plays).toFixed(2)),
        peakDay,
        peakDayPlays,
      };
    });
}

export function calculateTopArtists(
  plays: any[],
  grandTotalSeconds: number,
): TopArtistItem[] {
  const map = new Map<string, any>();
  for (const p of plays) {
    const existing = map.get(p.artist_name) || {
      artistId: p.artist_id || null,
      name: p.artist_name,
      coverUrl: formatCoverUrl(p.artist_cover_path),
      plays: 0,
      totalSeconds: 0,
      trackCounts: {} as Record<string, { id: string | null; title: string; count: number }>,
    };
    if (!existing.artistId && p.artist_id) existing.artistId = p.artist_id;
    if (!existing.coverUrl && p.artist_cover_path) existing.coverUrl = formatCoverUrl(p.artist_cover_path);
    existing.plays += 1;
    existing.totalSeconds += p.listened_seconds || 0;
    const tKey = p.track_id || p.track_title;
    existing.trackCounts[tKey] ||= { id: p.track_id, title: p.track_title, count: 0 };
    existing.trackCounts[tKey].count += 1;
    map.set(p.artist_name, existing);
  }

  return Array.from(map.values())
    .sort((a, b) => b.totalSeconds - a.totalSeconds || b.plays - a.plays)
    .map((item, index) => {
      let topTrackId: string | null = null;
      let topTrackTitle: string | null = null;
      let maxCount = -1;
      for (const t of Object.values(item.trackCounts as Record<string, any>)) {
        if (t.count > maxCount) {
          maxCount = t.count;
          topTrackId = t.id || null;
          topTrackTitle = t.title;
        }
      }
      return {
        rank: index + 1,
        artistId: item.artistId,
        name: item.name,
        coverUrl: item.coverUrl,
        plays: item.plays,
        totalSeconds: item.totalSeconds,
        sharePercent: grandTotalSeconds > 0 ? Number(((item.totalSeconds / grandTotalSeconds) * 100).toFixed(1)) : 0,
        topTrackId,
        topTrackTitle,
      };
    });
}

export function calculateTopAlbums(
  plays: any[],
  albumTrackCounts: Map<string, number>,
): TopAlbumItem[] {
  const map = new Map<string, any>();
  for (const p of plays) {
    const key = `${p.album_title}-${p.artist_name}`;
    const existing = map.get(key) || {
      albumId: p.album_id || null,
      title: p.album_title,
      artistName: p.artist_name,
      coverUrl: formatCoverUrl(p.album_cover_path || p.cover_path),
      year: p.album_year || null,
      plays: 0,
      totalSeconds: 0,
      tracksHeard: new Set<string>(),
      trackCounts: {} as Record<string, number>,
    };
    existing.plays += 1;
    existing.totalSeconds += p.listened_seconds || 0;
    existing.tracksHeard.add(p.track_id || p.track_title);
    const tKey = p.track_id || p.track_title;
    existing.trackCounts[tKey] = (existing.trackCounts[tKey] || 0) + 1;
    map.set(key, existing);
  }

  return Array.from(map.values())
    .map((item) => {
      const dbCount = item.albumId ? albumTrackCounts.get(item.albumId) : undefined;
      const totalAlbumTracks = dbCount && dbCount > 0 ? dbCount : Math.max(item.tracksHeard.size, 10);
      const coverageRatio = Number(Math.min(1, item.tracksHeard.size / Math.max(1, totalAlbumTracks)).toFixed(2));
      let score = item.totalSeconds * (0.4 + 0.6 * coverageRatio);
      if (item.tracksHeard.size >= 3) score *= 1.15;

      let topTrackId: string | null = null;
      let maxCount = -1;
      for (const [tId, count] of Object.entries(item.trackCounts as Record<string, number>)) {
        if (count > maxCount) {
          maxCount = count;
          topTrackId = tId;
        }
      }
      return { item, totalAlbumTracks, coverageRatio, topTrackId, score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item, totalAlbumTracks, coverageRatio, topTrackId }, index) => ({
      rank: index + 1,
      albumId: item.albumId,
      title: item.title,
      artistName: item.artistName,
      coverUrl: item.coverUrl,
      year: item.year,
      plays: item.plays,
      totalSeconds: item.totalSeconds,
      distinctTracksHeard: item.tracksHeard.size,
      totalAlbumTracks,
      coverageRatio,
      topTrackId,
    }));
}

export function buildArtistSprintFromMonthlyPlays(
  topArtists: TopArtistItem[],
  monthlyData: Array<{ month: string; plays: Array<{ artist_name: string; listened_seconds: number }> }>,
): ArtistSprintEntry[] {
  const top5 = topArtists.slice(0, 5);
  if (top5.length === 0) return [];
  const top5Names = top5.map((a) => a.name);
  const runningTotals: Record<string, number> = {};
  top5Names.forEach((n) => (runningTotals[n] = 0));

  const result: ArtistSprintEntry[] = top5.map((a) => ({
    artistName: a.name,
    coverUrl: a.coverUrl || null,
    history: [],
  }));

  for (const { month, plays } of monthlyData) {
    for (const p of plays) runningTotals[p.artist_name] += p.listened_seconds || 0;
    const ranked = top5Names
      .map((name) => ({ name, seconds: runningTotals[name] }))
      .sort((a, b) => b.seconds - a.seconds);
    for (const entry of result) {
      entry.history.push({
        month,
        cumulativeSeconds: runningTotals[entry.artistName],
        rank: ranked.findIndex((s) => s.name === entry.artistName) + 1,
      });
    }
  }
  return result;
}
