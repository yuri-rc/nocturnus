import type {
  ArchetypeInfo,
  HonorableMentions,
  ListeningAge,
  RetrospectivePayload,
  RhythmInfo,
  TopAlbumItem,
  TopArtistItem,
  TopTrackItem,
} from "../types/retrospective.js";
import { formatCoverUrl, toBrtDateStr } from "./retrospectiveMetrics.js";

export function calculateListeningAge(plays: any[]): ListeningAge | null {
  const currentYear = new Date().getFullYear();
  const validPlays = plays.filter(
    (p) => p.album_year && p.album_year >= 1950 && p.album_year <= currentYear,
  );
  if (validPlays.length === 0) return null;
  let weightedSum = 0;
  let totalSecs = 0;
  for (const p of validPlays) {
    const secs = p.listened_seconds || 1;
    weightedSum += p.album_year * secs;
    totalSecs += secs;
  }
  const averageYear = Math.round(weightedSum / totalSecs);
  const decade = Math.floor(averageYear / 10) * 10;
  let tagline = `Sua identidade sonora tem raízes consolidadas na década de ${decade}.`;
  if (averageYear < 1980) tagline = `Sua alma musical viajou no tempo diretamente para ${averageYear}.`;
  else if (averageYear < 2000) tagline = `Nostalgia pura: seu ano sonoro médio cravou em ${averageYear}.`;
  else if (averageYear > 2020) tagline = `Sintonizado no presente: sua média de lançamentos é de ${averageYear}.`;
  return { averageYear, dominantDecadeLabel: `Anos ${decade}`, tagline };
}

export function calculateRhythm(plays: any[]): RhythmInfo {
  const periodCounts = { madrugada: 0, manha: 0, tarde: 0, noite: 0 };
  const dayMap = new Map<string, { totalSeconds: number; plays: number; trackCounts: Record<string, any> }>();

  for (const p of plays) {
    const brtHour = (new Date(p.played_at * 1000).getUTCHours() - 3 + 24) % 24;
    if (brtHour <= 5) periodCounts.madrugada += 1;
    else if (brtHour <= 11) periodCounts.manha += 1;
    else if (brtHour <= 17) periodCounts.tarde += 1;
    else periodCounts.noite += 1;

    const dateStr = toBrtDateStr(p.played_at);
    const dayData = dayMap.get(dateStr) || { totalSeconds: 0, plays: 0, trackCounts: {} };
    dayData.totalSeconds += p.listened_seconds || 0;
    dayData.plays += 1;
    const tKey = p.track_id || p.track_title;
    dayData.trackCounts[tKey] ||= {
      trackId: p.track_id || tKey,
      title: p.track_title,
      artistName: p.artist_name,
      coverUrl: formatCoverUrl(p.cover_path),
      count: 0,
    };
    dayData.trackCounts[tKey].count += 1;
    dayMap.set(dateStr, dayData);
  }

  let peakPeriodKey: "madrugada" | "manha" | "tarde" | "noite" = "noite";
  let maxPeriodCount = -1;
  for (const [key, count] of Object.entries(periodCounts)) {
    if (count > maxPeriodCount) {
      maxPeriodCount = count;
      peakPeriodKey = key as "madrugada" | "manha" | "tarde" | "noite";
    }
  }

  const sortedDays = Array.from(dayMap.keys()).sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let lastDate: Date | null = null;
  for (const dStr of sortedDays) {
    const currentDate = new Date(dStr);
    const diffDays = lastDate
      ? Math.round((currentDate.getTime() - lastDate.getTime()) / (1000 * 3600 * 24))
      : 0;
    currentStreak = lastDate && diffDays === 1 ? currentStreak + 1 : 1;
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    lastDate = currentDate;
  }

  let recordDateStr = "";
  let maxSecondsInDay = -1;
  let recordData: any = null;
  for (const [dStr, data] of dayMap.entries()) {
    if (data.totalSeconds > maxSecondsInDay) {
      maxSecondsInDay = data.totalSeconds;
      recordDateStr = dStr;
      recordData = data;
    }
  }

  let signatureTrack = null;
  if (recordData) {
    let maxTrackCount = -1;
    for (const t of Object.values(recordData.trackCounts as Record<string, any>)) {
      if (t.count > maxTrackCount) {
        maxTrackCount = t.count;
        signatureTrack = { trackId: t.trackId, title: t.title, artistName: t.artistName, coverUrl: t.coverUrl };
      }
    }
  }

  return {
    peakPeriod: { period: peakPeriodKey, sharePercent: Number(((maxPeriodCount / (plays.length || 1)) * 100).toFixed(1)) },
    longestStreakDays: longestStreak,
    recordDay: recordData
      ? { date: recordDateStr, totalMinutes: Math.floor(recordData.totalSeconds / 60), totalPlays: recordData.plays, signatureTrack }
      : null,
  };
}

export function calculateHonorableMentions(
  plays: any[],
  topArtists: TopArtistItem[],
  topTracks: TopTrackItem[],
): HonorableMentions {
  const dayTrackMap = new Map<string, any>();
  for (const p of plays) {
    const dateStr = toBrtDateStr(p.played_at);
    const key = `${dateStr}_${p.track_id || p.track_title}`;
    const existing = dayTrackMap.get(key) || {
      trackId: p.track_id || key,
      title: p.track_title,
      artistName: p.artist_name,
      coverUrl: formatCoverUrl(p.cover_path),
      date: dateStr,
      playsInDay: 0,
    };
    existing.playsInDay += 1;
    dayTrackMap.set(key, existing);
  }
  const topDayTrack = Array.from(dayTrackMap.values()).sort((a, b) => b.playsInDay - a.playsInDay)[0];
  const noSkipCand = topTracks
    .filter((t) => t.plays >= 3)
    .sort((a, b) => b.completionRate - a.completionRate || b.plays - a.plays)[0];

  return {
    nearMissArtist: topArtists[5]
      ? { name: topArtists[5].name, subtitle: "Bateu na trave do Top 5 Artistas", coverUrl: topArtists[5].coverUrl, plays: topArtists[5].plays }
      : null,
    nearMissTrack: topTracks[5]
      ? { name: topTracks[5].title, subtitle: `por ${topTracks[5].artistName}`, coverUrl: topTracks[5].coverUrl, plays: topTracks[5].plays }
      : null,
    infiniteReplay: topDayTrack && topDayTrack.playsInDay >= 3 ? topDayTrack : null,
    noSkipTrack: noSkipCand
      ? { trackId: noSkipCand.trackId, title: noSkipCand.title, artistName: noSkipCand.artistName, coverUrl: noSkipCand.coverUrl, completionRate: noSkipCand.completionRate, totalPlays: noSkipCand.plays }
      : null,
  };
}

export function determineArchetype(
  totals: RetrospectivePayload["totals"],
  topArtists: TopArtistItem[],
  topAlbums: TopAlbumItem[],
  rhythm: RhythmInfo,
): ArchetypeInfo {
  if (rhythm.peakPeriod.period === "madrugada" && rhythm.peakPeriod.sharePercent >= 35) {
    return { id: "night_owl", title: "Coruja da Madrugada", subtitle: "Sua criatividade musical atinge o ápice nas horas silenciosas da noite.", highlightStat: `${rhythm.peakPeriod.sharePercent}% das audições na madrugada` };
  }
  if (topArtists[0] && topArtists[0].sharePercent >= 35) {
    return { id: "loyal_fan", title: "Fiel de Carteirinha", subtitle: "Quando você gosta de um artista, mergulha fundo na discografia.", highlightStat: `${topArtists[0].sharePercent}% do seu tempo dedicado a ${topArtists[0].name}` };
  }
  const top3Albums = topAlbums.slice(0, 3);
  const avgCoverage = top3Albums.reduce((acc, a) => acc + a.coverageRatio, 0) / Math.max(1, top3Albums.length);
  if (top3Albums.length > 0 && avgCoverage >= 0.7) {
    return { id: "album_purist", title: "Ouvinte de Álbum", subtitle: "Você respeita a obra completa e escuta os álbuns da primeira à última faixa.", highlightStat: `${Math.round(avgCoverage * 100)}% de cobertura média dos seus álbuns favoritos` };
  }
  if (totals.totalPlays >= 20 && totals.uniqueArtists / totals.totalPlays >= 0.45) {
    return { id: "explorer", title: "Explorador Sonoro", subtitle: "Sua curiosidade não tem limites: novidades e diversidade dominam suas playlists.", highlightStat: `${totals.uniqueArtists} artistas diferentes explorados` };
  }
  if (rhythm.longestStreakDays >= 14) {
    return { id: "marathoner", title: "Maratonista Imparável", subtitle: "A música é parte vital da sua rotina diária sem interrupções.", highlightStat: `${rhythm.longestStreakDays} dias seguidos ouvindo música` };
  }
  return { id: "eclectic", title: "Eclético Nocturnus", subtitle: "Sua biblioteca reflete versatilidade, transitando por múltiplos estilos com naturalidade.", highlightStat: `${totals.uniqueTracks} faixas reproduzidas no período` };
}
