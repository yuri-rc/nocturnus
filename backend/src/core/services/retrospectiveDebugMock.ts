import type Database from "better-sqlite3";
import type {
  ArtistSprintEntry,
  PeriodType,
  RetrospectivePayload,
  SoundtrackItem,
  TopAlbumItem,
  TopArtistItem,
  TopTrackItem,
} from "../types/retrospective.js";
import { formatCoverUrl } from "./retrospectiveMetrics.js";
import { buildSoundtrack, ensureArtistCovers } from "./retrospectiveSoundtrack.js";

function pickDistinctRows(rows: any[], keyField: string, limit: number): any[] {
  const out: any[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row[keyField];
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(row);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export async function buildDebugMockRetrospectivePayload(
  db: Database.Database,
  periodType: PeriodType,
  mockTracks: any[],
): Promise<RetrospectivePayload> {
  if (mockTracks.length === 0) {
    throw new Error("Sem faixas suficientes no banco local para gerar o debug mock.");
  }

  const periodKey = periodType === "annual" ? "2026" : "2026-11";
  const periodLabel = periodType === "annual" ? "2026" : "Novembro 2026";

  const diverseTrackRows = pickDistinctRows(mockTracks, "artist_id", 5);
  for (const row of mockTracks) {
    if (diverseTrackRows.length >= 5) break;
    if (!diverseTrackRows.some((r) => r.id === row.id)) diverseTrackRows.push(row);
  }

  const topTracks: TopTrackItem[] = diverseTrackRows.map((t, i) => ({
    rank: i + 1, trackId: t.id, title: t.title, artistName: t.artist_name, albumTitle: t.album_title,
    coverUrl: formatCoverUrl(t.cover_path), plays: 45 - i * 7,
    totalSeconds: (45 - i * 7) * (t.duration || 180), duration: t.duration || 180,
    completionRate: 0.92 - i * 0.04, peakDay: "2026-11-14", peakDayPlays: Math.max(1, 8 - i),
  }));

  const mockArtistCandidates = pickDistinctRows(mockTracks, "artist_id", 6).map((t, i) => ({
    rank: i + 1, artistId: t.artist_id as string, name: t.artist_name as string,
    coverUrl: formatCoverUrl(t.artist_cover_path), plays: 120 - i * 18,
    totalSeconds: (120 - i * 18) * 200, sharePercent: Math.max(5, 34 - i * 6),
    topTrackId: t.id as string, topTrackTitle: t.title as string,
  }));

  const resolvedMockCovers = await ensureArtistCovers(db, mockArtistCandidates);
  for (const art of mockArtistCandidates) {
    if (art.artistId && resolvedMockCovers.has(art.artistId)) {
      art.coverUrl = resolvedMockCovers.get(art.artistId)!;
    }
  }

  const topArtists: TopArtistItem[] = mockArtistCandidates.slice(0, 5);
  const sixthArtist = mockArtistCandidates[5] || null;

  const topAlbums: TopAlbumItem[] = pickDistinctRows(mockTracks, "album_id", 5).map((t, i) => ({
    rank: i + 1, albumId: t.album_id, title: t.album_title, artistName: t.artist_name,
    coverUrl: formatCoverUrl(t.album_cover_path || t.cover_path), year: t.album_year || 2024,
    plays: 80 - i * 12, totalSeconds: (80 - i * 12) * 210,
    distinctTracksHeard: Math.max(3, 9 - i), totalAlbumTracks: 10,
    coverageRatio: Math.max(0.3, 0.9 - i * 0.12), topTrackId: t.id,
  }));

  const sprintCurves = [
    [18, 36, 56, 86, 110, 128, 165, 198, 226, 254, 280],
    [26, 48, 70, 82, 104, 134, 152, 178, 200, 222, 240],
    [14, 30, 50, 72, 92, 114, 132, 150, 170, 188, 204],
    [10, 22, 34, 48, 66, 84, 102, 118, 136, 152, 168],
    [12, 20, 32, 46, 58, 72, 86, 100, 114, 126, 138],
  ];
  const mockSprint: ArtistSprintEntry[] =
    periodType === "annual"
      ? topArtists.map((art, aIdx) => ({
          artistName: art.name,
          coverUrl: art.coverUrl,
          history: Array.from({ length: 11 }, (_, m) => {
            const myVal = (sprintCurves[aIdx] || sprintCurves[4])[m];
            const rank =
              1 +
              topArtists.filter((_, otherIdx) => {
                if (otherIdx === aIdx) return false;
                const otherVal = (sprintCurves[otherIdx] || sprintCurves[4])[m];
                return otherVal > myVal || (otherVal === myVal && otherIdx < aIdx);
              }).length;
            return { month: (m + 1).toString().padStart(2, "0"), cumulativeSeconds: myVal * 500, rank };
          }),
        }))
      : [];

  const secondTrack = topTracks[1] || topTracks[0];
  const thirdTrack = topTracks[2] || secondTrack;
  const fourthTrack = topTracks[3] || thirdTrack;
  const mockExtraPool: SoundtrackItem[] = mockTracks.slice(0, 12).map((t) => ({
    trackId: t.id, title: t.title, artistName: t.artist_name,
    startSeconds: Math.floor((t.duration || 180) * 0.28),
  }));

  return {
    version: 1, periodType, periodKey, periodLabel, generatedAt: Date.now(),
    totals: {
      totalSeconds: 125000, totalMinutes: 2083, totalHours: 34.7, totalPlays: 420,
      uniqueTracks: 112, uniqueArtists: 45, uniqueAlbums: 38, activeDays: 26, deltaVsPreviousPercent: 14,
    },
    topTracks, topArtists, topAlbums, artistSprint: mockSprint,
    listeningAge: { averageYear: 2004, dominantDecadeLabel: "Anos 2000", tagline: "Sua alma musical parou em 2004." },
    rhythm: {
      peakPeriod: { period: "noite", sharePercent: 42.5 }, longestStreakDays: 18,
      recordDay: {
        date: "2026-11-20", totalMinutes: 340, totalPlays: 65,
        signatureTrack: { trackId: topTracks[0].trackId, title: topTracks[0].title, artistName: topTracks[0].artistName, coverUrl: topTracks[0].coverUrl },
      },
    },
    honorableMentions: {
      nearMissArtist: sixthArtist
        ? { name: sixthArtist.name, subtitle: "Quase entrou no Top 5.", coverUrl: sixthArtist.coverUrl, plays: sixthArtist.plays }
        : { name: "Artista Quase Top 5", subtitle: "Bateu na trave", coverUrl: null, plays: 22 },
      nearMissTrack: { name: fourthTrack.title, subtitle: `por ${fourthTrack.artistName}`, coverUrl: fourthTrack.coverUrl, plays: 15 },
      infiniteReplay: { trackId: thirdTrack.trackId, title: thirdTrack.title, artistName: thirdTrack.artistName, coverUrl: thirdTrack.coverUrl, date: "2026-11-15", playsInDay: 14 },
      noSkipTrack: { trackId: secondTrack.trackId, title: secondTrack.title, artistName: secondTrack.artistName, coverUrl: secondTrack.coverUrl, completionRate: 0.98, totalPlays: 18 },
    },
    archetype: {
      id: "night_owl", title: "Coruja da Madrugada",
      subtitle: "Sua criatividade musical atinge o ápice nas horas silenciosas da noite.",
      highlightStat: "42.5% das audições na madrugada",
    },
    soundtrack: buildSoundtrack(topTracks, topArtists, topAlbums, mockExtraPool),
    topPlaylistTrackIds: mockTracks.slice(0, 20).map((t) => t.id),
  };
}
