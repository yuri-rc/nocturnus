import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from '../../config/index.js';
import {
  deezerGetArtistImage,
  spotifySearchArtist,
} from '../../infrastructure/providers/index.js';
import {
  RetrospectivePayload,
  PeriodType,
  TopTrackItem,
  TopArtistItem,
  TopAlbumItem,
  ArtistSprintEntry,
  ListeningAge,
  RhythmInfo,
  HonorableMentions,
  ArchetypeInfo,
  RetrospectiveSoundtrack,
  SoundtrackItem,
} from '../types/retrospective.js';

export class RetrospectiveService {
  constructor(private db: Database.Database) {}

  public async generateSnapshot(
    userId: string,
    periodType: PeriodType,
    periodKey: string,
  ): Promise<RetrospectivePayload | null> {
    const timeRange = this.resolveTimeRange(periodType, periodKey);
    if (!timeRange) return null;

    const plays = this.fetchRawPlays(userId, timeRange.startEpoch, timeRange.endEpoch);

    // Validação de pisos mínimos
    if (!this.checkEligibility(periodType, plays)) {
      return null;
    }

    const totals = this.calculateTotals(userId, periodType, periodKey, plays);
    const topTracks = this.calculateTopTracks(plays);
    const topArtists = this.calculateTopArtists(plays, totals.totalSeconds);
    const resolvedArtistCovers = await this.ensureArtistCovers(topArtists.slice(0, 6));
    if (resolvedArtistCovers.size > 0) {
      for (const art of topArtists) {
        if (art.artistId && resolvedArtistCovers.has(art.artistId)) {
          art.coverUrl = resolvedArtistCovers.get(art.artistId)!;
        }
      }
    }
    const topAlbums = this.calculateTopAlbums(plays);
    const artistSprint =
      periodType === 'annual' ? this.calculateArtistSprint(userId, periodKey, topArtists) : [];
    const listeningAge = periodType === 'annual' ? this.calculateListeningAge(plays) : null;
    const rhythm = this.calculateRhythm(plays);
    const honorableMentions = this.calculateHonorableMentions(plays, topArtists, topTracks);
    const archetype = this.determineArchetype(plays, totals, topArtists, topAlbums, rhythm);
    const extraPool: SoundtrackItem[] = [];
    if (rhythm.recordDay?.signatureTrack) {
      extraPool.push({
        trackId: rhythm.recordDay.signatureTrack.trackId,
        title: rhythm.recordDay.signatureTrack.title,
        artistName: rhythm.recordDay.signatureTrack.artistName,
        startSeconds: 30,
      });
    }
    if (honorableMentions.noSkipTrack) {
      extraPool.push({
        trackId: honorableMentions.noSkipTrack.trackId,
        title: honorableMentions.noSkipTrack.title,
        artistName: honorableMentions.noSkipTrack.artistName,
        startSeconds: 30,
      });
    }
    const soundtrack = this.buildSoundtrack(topTracks, topArtists, topAlbums, extraPool);
    const topPlaylistTrackIds = topTracks.slice(0, 30).map((t) => t.trackId);

    const payload: RetrospectivePayload = {
      version: 1,
      periodType,
      periodKey,
      periodLabel: this.formatPeriodLabel(periodType, periodKey),
      generatedAt: Date.now(),
      totals,
      topTracks: topTracks.slice(0, 5),
      topArtists: topArtists.slice(0, 5),
      topAlbums: topAlbums.slice(0, 5),
      artistSprint,
      listeningAge,
      rhythm,
      honorableMentions,
      archetype,
      soundtrack,
      topPlaylistTrackIds,
    };

    this.saveSnapshot(userId, periodType, periodKey, payload);
    return payload;
  }

  private checkEligibility(periodType: PeriodType, plays: any[]): boolean {
    const totalPlays = plays.length;
    const totalSeconds = plays.reduce((acc, p) => acc + (p.listened_seconds || 0), 0);
    const uniqueArtists = new Set(plays.map((p) => p.artist_name)).size;

    if (periodType === 'monthly') {
      return totalPlays >= 10 && totalSeconds >= 1800;
    } else {
      return totalPlays >= 30 && uniqueArtists >= 3;
    }
  }

  private resolveTimeRange(
    periodType: PeriodType,
    periodKey: string,
  ): { startEpoch: number; endEpoch: number } | null {
    if (periodType === 'monthly') {
      const parts = periodKey.split('-');
      if (parts.length !== 2) return null;
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      if (isNaN(year) || isNaN(month) || month < 0 || month > 11) return null;

      const start = new Date(Date.UTC(year, month, 1, 3, 0, 0)); // 00:00 BRT -> 03:00 UTC
      const end = new Date(Date.UTC(year, month + 1, 1, 2, 59, 59)); // Último segundo BRT do mês
      return {
        startEpoch: Math.floor(start.getTime() / 1000),
        endEpoch: Math.floor(end.getTime() / 1000),
      };
    } else {
      const year = parseInt(periodKey, 10);
      if (isNaN(year)) return null;

      const start = new Date(Date.UTC(year, 0, 1, 3, 0, 0)); // 01/Jan 00:00 BRT
      const end = new Date(Date.UTC(year, 11, 1, 2, 59, 59)); // 30/Nov 23:59:59 BRT
      return {
        startEpoch: Math.floor(start.getTime() / 1000),
        endEpoch: Math.floor(end.getTime() / 1000),
      };
    }
  }

  private fetchRawPlays(userId: string, startEpoch: number, endEpoch: number): any[] {
    return this.db
      .prepare(
        `
      SELECT p.*,
             COALESCE(t.cover_path, alb.cover_path) as cover_path,
             ar.cover_path as artist_cover_path,
             alb.cover_path as album_cover_path
      FROM plays p
      LEFT JOIN tracks t ON p.track_id = t.id
      LEFT JOIN albums alb ON p.album_id = alb.id
      LEFT JOIN artists ar ON p.artist_id = ar.id
      WHERE p.user_id = ? AND p.played_at >= ? AND p.played_at <= ?
      ORDER BY p.played_at ASC
    `,
      )
      .all(userId, startEpoch, endEpoch);
  }

  private formatCoverUrl(coverPath?: string | null): string | null {
    if (!coverPath) return null;
    const filename = coverPath.split('/').pop();
    return filename ? `/covers/${filename}` : null;
  }

  private toBrtDateStr(epochSeconds: number): string {
    return new Date((epochSeconds - 3 * 3600) * 1000).toISOString().split('T')[0];
  }

  private calculateTotals(
    userId: string,
    periodType: PeriodType,
    periodKey: string,
    plays: any[],
  ): RetrospectivePayload['totals'] {
    const totalSeconds = plays.reduce((acc, p) => acc + (p.listened_seconds || 0), 0);
    const totalPlays = plays.length;
    const uniqueTracks = new Set(plays.map((p) => p.track_id || p.track_title)).size;
    const uniqueArtists = new Set(plays.map((p) => p.artist_name)).size;
    const uniqueAlbums = new Set(plays.map((p) => p.album_title)).size;

    const daysSet = new Set(plays.map((p) => this.toBrtDateStr(p.played_at)));

    let deltaVsPreviousPercent: number | null = null;
    const prevKey = this.getPreviousPeriodKey(periodType, periodKey);
    if (prevKey) {
      const prevRow = this.db
        .prepare(
          `
        SELECT payload_json FROM retrospective_snapshots 
        WHERE user_id = ? AND period_type = ? AND period_key = ?
      `,
        )
        .get(userId, periodType, prevKey) as { payload_json: string } | undefined;

      if (prevRow) {
        const prevPayload = JSON.parse(prevRow.payload_json) as RetrospectivePayload;
        const prevSecs = prevPayload.totals.totalSeconds;
        if (prevSecs > 0) {
          deltaVsPreviousPercent = Math.round(((totalSeconds - prevSecs) / prevSecs) * 100);
        }
      }
    }

    return {
      totalSeconds,
      totalMinutes: Math.floor(totalSeconds / 60),
      totalHours: Number((totalSeconds / 3600).toFixed(1)),
      totalPlays,
      uniqueTracks,
      uniqueArtists,
      uniqueAlbums,
      activeDays: daysSet.size,
      deltaVsPreviousPercent,
    };
  }

  private calculateTopTracks(plays: any[]): TopTrackItem[] {
    const map = new Map<string, any>();

    for (const p of plays) {
      const key = p.track_id || `${p.track_title}-${p.artist_name}`;
      const existing = map.get(key) || {
        trackId: p.track_id || key,
        title: p.track_title,
        artistName: p.artist_name,
        albumTitle: p.album_title,
        coverUrl: this.formatCoverUrl(p.cover_path),
        plays: 0,
        totalSeconds: 0,
        duration: p.duration || 0,
        completedCount: 0,
        dayCounts: {},
      };

      existing.plays += 1;
      existing.totalSeconds += p.listened_seconds || 0;
      if (p.completed) existing.completedCount += 1;

      const dayStr = this.toBrtDateStr(p.played_at);
      existing.dayCounts[dayStr] = (existing.dayCounts[dayStr] || 0) + 1;

      map.set(key, existing);
    }

    const sorted = Array.from(map.values()).sort(
      (a, b) => b.plays - a.plays || b.totalSeconds - a.totalSeconds,
    );

    return sorted.map((item, index) => {
      let peakDay = '';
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

  private calculateTopArtists(plays: any[], grandTotalSeconds: number): TopArtistItem[] {
    const map = new Map<string, any>();

    for (const p of plays) {
      const key = p.artist_name;
      const existing = map.get(key) || {
        artistId: p.artist_id || null,
        name: p.artist_name,
        coverUrl: this.formatCoverUrl(p.artist_cover_path),
        plays: 0,
        totalSeconds: 0,
        trackCounts: {},
      };

      if (!existing.artistId && p.artist_id) existing.artistId = p.artist_id;
      if (!existing.coverUrl && p.artist_cover_path) {
        existing.coverUrl = this.formatCoverUrl(p.artist_cover_path);
      }

      existing.plays += 1;
      existing.totalSeconds += p.listened_seconds || 0;

      const tKey = p.track_id || p.track_title;
      existing.trackCounts[tKey] = existing.trackCounts[tKey] || {
        id: p.track_id,
        title: p.track_title,
        count: 0,
      };
      existing.trackCounts[tKey].count += 1;

      map.set(key, existing);
    }

    const sorted = Array.from(map.values()).sort(
      (a, b) => b.totalSeconds - a.totalSeconds || b.plays - a.plays,
    );

    return sorted.map((item, index) => {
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
        sharePercent:
          grandTotalSeconds > 0
            ? Number(((item.totalSeconds / grandTotalSeconds) * 100).toFixed(1))
            : 0,
        topTrackId,
        topTrackTitle,
      };
    });
  }

  private calculateTopAlbums(plays: any[]): TopAlbumItem[] {
    const map = new Map<string, any>();

    for (const p of plays) {
      const key = `${p.album_title}-${p.artist_name}`;
      const existing = map.get(key) || {
        albumId: p.album_id || null,
        title: p.album_title,
        artistName: p.artist_name,
        coverUrl: this.formatCoverUrl(p.album_cover_path || p.cover_path),
        year: p.album_year || null,
        plays: 0,
        totalSeconds: 0,
        tracksHeard: new Set<string>(),
        trackCounts: {},
      };

      existing.plays += 1;
      existing.totalSeconds += p.listened_seconds || 0;
      existing.tracksHeard.add(p.track_id || p.track_title);

      const tKey = p.track_id || p.track_title;
      existing.trackCounts[tKey] = (existing.trackCounts[tKey] || 0) + 1;

      map.set(key, existing);
    }

    const countAlbumTracksStmt = this.db.prepare(
      `SELECT COUNT(*) as total_tracks FROM tracks WHERE album_id = ?`,
    );

    const albumList = Array.from(map.values()).map((item) => {
      const dbAlbum = item.albumId
        ? (countAlbumTracksStmt.get(item.albumId) as { total_tracks?: number } | undefined)
        : null;
      const totalAlbumTracks =
        dbAlbum?.total_tracks && dbAlbum.total_tracks > 0
          ? dbAlbum.total_tracks
          : Math.max(item.tracksHeard.size, 10);
      const coverageRatio = Number(
        Math.min(1, item.tracksHeard.size / Math.max(1, totalAlbumTracks)).toFixed(2),
      );

      let score = item.totalSeconds * (0.4 + 0.6 * coverageRatio);
      if (item.tracksHeard.size >= 3) {
        score *= 1.15;
      }

      let topTrackId: string | null = null;
      let maxCount = -1;
      for (const [tId, count] of Object.entries(item.trackCounts as Record<string, number>)) {
        if (count > maxCount) {
          maxCount = count;
          topTrackId = tId;
        }
      }

      return {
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
        score,
      };
    });

    albumList.sort((a, b) => b.score - a.score);

    return albumList.map((item, index) => ({
      rank: index + 1,
      albumId: item.albumId,
      title: item.title,
      artistName: item.artistName,
      coverUrl: item.coverUrl,
      year: item.year,
      plays: item.plays,
      totalSeconds: item.totalSeconds,
      distinctTracksHeard: item.distinctTracksHeard,
      totalAlbumTracks: item.totalAlbumTracks,
      coverageRatio: item.coverageRatio,
      topTrackId: item.topTrackId,
    }));
  }

  private calculateArtistSprint(
    userId: string,
    periodKey: string,
    topArtists: TopArtistItem[],
  ): ArtistSprintEntry[] {
    const year = parseInt(periodKey, 10);
    const top5Names = topArtists.slice(0, 5).map((a) => a.name);
    if (top5Names.length === 0) return [];

    const result: ArtistSprintEntry[] = top5Names.map((name) => ({
      artistName: name,
      coverUrl: topArtists.find((a) => a.name === name)?.coverUrl || null,
      history: [],
    }));

    // Acumula os segundos mês a mês (Jan a Nov)
    const runningTotals: Record<string, number> = {};
    top5Names.forEach((n) => (runningTotals[n] = 0));

    const placeholders = top5Names.map(() => '?').join(',');
    const monthStmt = this.db.prepare(`
      SELECT artist_name, listened_seconds FROM plays 
      WHERE user_id = ? AND played_at >= ? AND played_at <= ? AND artist_name IN (${placeholders})
    `);

    for (let m = 1; m <= 11; m++) {
      const monthStr = m.toString().padStart(2, '0');
      const yearMonth = `${year}-${monthStr}`;

      const { startEpoch, endEpoch } = this.resolveTimeRange('monthly', yearMonth)!;
      const monthPlays = monthStmt.all(userId, startEpoch, endEpoch, ...top5Names) as any[];

      for (const p of monthPlays) {
        runningTotals[p.artist_name] += p.listened_seconds || 0;
      }

      // Calcula o rank relativo do mês
      const currentMonthScores = top5Names.map((name) => ({
        name,
        seconds: runningTotals[name],
      }));
      currentMonthScores.sort((a, b) => b.seconds - a.seconds);

      for (const entry of result) {
        const rank = currentMonthScores.findIndex((s) => s.name === entry.artistName) + 1;
        entry.history.push({
          month: monthStr,
          cumulativeSeconds: runningTotals[entry.artistName],
          rank,
        });
      }
    }

    return result;
  }

  private calculateListeningAge(plays: any[]): ListeningAge | null {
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
    const dominantDecadeLabel = `Anos ${decade}`;

    let tagline = `Sua identidade sonora tem raízes consolidadas na década de ${decade}.`;
    if (averageYear < 1980) {
      tagline = `Sua alma musical viajou no tempo diretamente para ${averageYear}.`;
    } else if (averageYear < 2000) {
      tagline = `Nostalgia pura: seu ano sonoro médio cravou em ${averageYear}.`;
    } else if (averageYear > 2020) {
      tagline = `Sintonizado no presente: sua média de lançamentos é de ${averageYear}.`;
    }

    return { averageYear, dominantDecadeLabel, tagline };
  }

  private calculateRhythm(plays: any[]): RhythmInfo {
    const periodCounts = { madrugada: 0, manha: 0, tarde: 0, noite: 0 };
    const dayMap = new Map<
      string,
      { totalSeconds: number; plays: number; trackCounts: Record<string, any> }
    >();

    for (const p of plays) {
      const date = new Date(p.played_at * 1000);

      // Converte hora local para o fuso America/Sao_Paulo (UTC-3)
      const brtHour = (date.getUTCHours() - 3 + 24) % 24;

      if (brtHour >= 0 && brtHour <= 5) periodCounts.madrugada += 1;
      else if (brtHour >= 6 && brtHour <= 11) periodCounts.manha += 1;
      else if (brtHour >= 12 && brtHour <= 17) periodCounts.tarde += 1;
      else periodCounts.noite += 1;

      const dateStr = this.toBrtDateStr(p.played_at);
      const dayData = dayMap.get(dateStr) || {
        totalSeconds: 0,
        plays: 0,
        trackCounts: {},
      };
      dayData.totalSeconds += p.listened_seconds || 0;
      dayData.plays += 1;

      const tKey = p.track_id || p.track_title;
      dayData.trackCounts[tKey] = dayData.trackCounts[tKey] || {
        trackId: p.track_id || tKey,
        title: p.track_title,
        artistName: p.artist_name,
        coverUrl: this.formatCoverUrl(p.cover_path),
        count: 0,
      };
      dayData.trackCounts[tKey].count += 1;

      dayMap.set(dateStr, dayData);
    }

    const total = plays.length || 1;
    let peakPeriodKey: 'madrugada' | 'manha' | 'tarde' | 'noite' = 'noite';
    let maxPeriodCount = -1;

    for (const [key, count] of Object.entries(periodCounts)) {
      if (count > maxPeriodCount) {
        maxPeriodCount = count;
        peakPeriodKey = key as 'madrugada' | 'manha' | 'tarde' | 'noite';
      }
    }

    // Cálculo do Streak de dias consecutivos
    const sortedDays = Array.from(dayMap.keys()).sort();
    let longestStreak = 0;
    let currentStreak = 0;
    let lastDate: Date | null = null;

    for (const dStr of sortedDays) {
      const currentDate = new Date(dStr);
      if (!lastDate) {
        currentStreak = 1;
      } else {
        const diffDays = Math.round(
          (currentDate.getTime() - lastDate.getTime()) / (1000 * 3600 * 24),
        );
        if (diffDays === 1) {
          currentStreak += 1;
        } else {
          currentStreak = 1;
        }
      }
      if (currentStreak > longestStreak) longestStreak = currentStreak;
      lastDate = currentDate;
    }

    // Seleção do Record Day
    let recordDateStr = '';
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
          signatureTrack = {
            trackId: t.trackId,
            title: t.title,
            artistName: t.artistName,
            coverUrl: t.coverUrl,
          };
        }
      }
    }

    return {
      peakPeriod: {
        period: peakPeriodKey,
        sharePercent: Number(((maxPeriodCount / total) * 100).toFixed(1)),
      },
      longestStreakDays: longestStreak,
      recordDay: recordData
        ? {
            date: recordDateStr,
            totalMinutes: Math.floor(recordData.totalSeconds / 60),
            totalPlays: recordData.plays,
            signatureTrack,
          }
        : null,
    };
  }

  private calculateHonorableMentions(
    plays: any[],
    topArtists: TopArtistItem[],
    topTracks: TopTrackItem[],
  ): HonorableMentions {
    const nearMissArtist = topArtists[5]
      ? {
          name: topArtists[5].name,
          subtitle: 'Bateu na trave do Top 5 Artistas',
          coverUrl: topArtists[5].coverUrl,
          plays: topArtists[5].plays,
        }
      : null;

    const nearMissTrack = topTracks[5]
      ? {
          name: topTracks[5].title,
          subtitle: `por ${topTracks[5].artistName}`,
          coverUrl: topTracks[5].coverUrl,
          plays: topTracks[5].plays,
        }
      : null;

    // Identificação do Infinite Replay (Música com maior repetição em um único dia)
    const dayTrackMap = new Map<
      string,
      {
        trackId: string;
        title: string;
        artistName: string;
        coverUrl: string | null;
        date: string;
        playsInDay: number;
      }
    >();

    for (const p of plays) {
      const dateStr = this.toBrtDateStr(p.played_at);
      const key = `${dateStr}_${p.track_id || p.track_title}`;
      const existing = dayTrackMap.get(key) || {
        trackId: p.track_id || key,
        title: p.track_title,
        artistName: p.artist_name,
        coverUrl: this.formatCoverUrl(p.cover_path),
        date: dateStr,
        playsInDay: 0,
      };

      existing.playsInDay += 1;
      dayTrackMap.set(key, existing);
    }

    const sortedDayTracks = Array.from(dayTrackMap.values()).sort(
      (a, b) => b.playsInDay - a.playsInDay,
    );
    const infiniteReplay =
      sortedDayTracks[0] && sortedDayTracks[0].playsInDay >= 3 ? sortedDayTracks[0] : null;

    // Identificação do No Skip Track (Música com maior completion rate entre faixas com >= 3 reproduções)
    const candidates = topTracks
      .filter((t) => t.plays >= 3)
      .sort((a, b) => b.completionRate - a.completionRate || b.plays - a.plays);
    const noSkipTrack = candidates[0]
      ? {
          trackId: candidates[0].trackId,
          title: candidates[0].title,
          artistName: candidates[0].artistName,
          coverUrl: candidates[0].coverUrl,
          completionRate: candidates[0].completionRate,
          totalPlays: candidates[0].plays,
        }
      : null;

    return {
      nearMissArtist,
      nearMissTrack,
      infiniteReplay,
      noSkipTrack,
    };
  }

  private determineArchetype(
    _plays: any[],
    totals: RetrospectivePayload['totals'],
    topArtists: TopArtistItem[],
    topAlbums: TopAlbumItem[],
    rhythm: RhythmInfo,
  ): ArchetypeInfo {
    if (rhythm.peakPeriod.period === 'madrugada' && rhythm.peakPeriod.sharePercent >= 35) {
      return {
        id: 'night_owl',
        title: 'Coruja da Madrugada',
        subtitle: 'Sua criatividade musical atinge o ápice nas horas silenciosas da noite.',
        highlightStat: `${rhythm.peakPeriod.sharePercent}% das audições na madrugada`,
      };
    }

    if (topArtists[0] && topArtists[0].sharePercent >= 35) {
      return {
        id: 'loyal_fan',
        title: 'Fiel de Carteirinha',
        subtitle: 'Quando você gosta de um artista, mergulha fundo na discografia.',
        highlightStat: `${topArtists[0].sharePercent}% do seu tempo dedicado a ${topArtists[0].name}`,
      };
    }

    const top3Albums = topAlbums.slice(0, 3);
    const avgCoverage =
      top3Albums.reduce((acc, a) => acc + a.coverageRatio, 0) / Math.max(1, top3Albums.length);
    if (top3Albums.length > 0 && avgCoverage >= 0.7) {
      return {
        id: 'album_purist',
        title: 'Ouvinte de Álbum',
        subtitle: 'Você respeita a obra completa e escuta os álbuns da primeira à última faixa.',
        highlightStat: `${Math.round(avgCoverage * 100)}% de cobertura média dos seus álbuns favoritos`,
      };
    }

    if (totals.totalPlays >= 20 && totals.uniqueArtists / totals.totalPlays >= 0.45) {
      return {
        id: 'explorer',
        title: 'Explorador Sonoro',
        subtitle: 'Sua curiosidade não tem limites: novidades e diversidade dominam suas playlists.',
        highlightStat: `${totals.uniqueArtists} artistas diferentes explorados`,
      };
    }

    if (rhythm.longestStreakDays >= 14) {
      return {
        id: 'marathoner',
        title: 'Maratonista Imparável',
        subtitle: 'A música é parte vital da sua rotina diária sem interrupções.',
        highlightStat: `${rhythm.longestStreakDays} dias seguidos ouvindo música`,
      };
    }

    return {
      id: 'eclectic',
      title: 'Eclético Nocturnus',
      subtitle: 'Sua biblioteca reflete versatilidade, transitando por múltiplos estilos com naturalidade.',
      highlightStat: `${totals.uniqueTracks} faixas reproduzidas no período`,
    };
  }

  private buildSoundtrack(
    topTracks: TopTrackItem[],
    topArtists: TopArtistItem[],
    topAlbums: TopAlbumItem[],
    extraPool: SoundtrackItem[] = [],
  ): RetrospectiveSoundtrack {
    const toSoundtrackItem = (t?: TopTrackItem): SoundtrackItem | null => {
      if (!t) return null;
      return {
        trackId: t.trackId,
        title: t.title,
        artistName: t.artistName,
        startSeconds: Math.floor((t.duration || 0) * 0.28),
      };
    };

    const pool: SoundtrackItem[] = [];
    const seenPool = new Set<string>();
    const pushPool = (item: SoundtrackItem | null) => {
      if (item && item.trackId && !seenPool.has(item.trackId)) {
        seenPool.add(item.trackId);
        pool.push(item);
      }
    };

    topTracks.forEach((t) => pushPool(toSoundtrackItem(t)));
    extraPool.forEach((e) => pushPool(e));

    const findById = (trackId?: string | null): SoundtrackItem | null => {
      if (!trackId) return null;
      return pool.find((p) => p.trackId === trackId) || null;
    };

    const pickDistinct = (
      used: Set<string>,
      lastTrackId: string | null,
      preferred: Array<SoundtrackItem | null>,
    ): SoundtrackItem | null => {
      for (const cand of preferred) {
        if (cand && !used.has(cand.trackId) && cand.trackId !== lastTrackId) {
          used.add(cand.trackId);
          return cand;
        }
      }
      for (const cand of pool) {
        if (!used.has(cand.trackId) && cand.trackId !== lastTrackId) {
          used.add(cand.trackId);
          return cand;
        }
      }
      for (const cand of [...preferred, ...pool]) {
        if (cand && cand.trackId !== lastTrackId) {
          return cand;
        }
      }
      return preferred.find(Boolean) || pool[0] || null;
    };

    // Regra anti-spoiler: A intro utiliza a 2ª música mais ouvida (fallback 3ª / 1ª)
    const introItem = toSoundtrackItem(topTracks[1] || topTracks[2] || topTracks[0]);
    const topTrackItem = toSoundtrackItem(topTracks[0]);
    const artistTrackItem = findById(topArtists[0]?.topTrackId) || toSoundtrackItem(topTracks[1]) || topTrackItem;
    const albumTrackItem = findById(topAlbums[0]?.topTrackId) || toSoundtrackItem(topTracks[2]) || topTrackItem;

    const used = new Set<string>();
    if (introItem) used.add(introItem.trackId);
    if (topTrackItem) used.add(topTrackItem.trackId);

    const m03 = pickDistinct(used, topTrackItem?.trackId || null, [
      toSoundtrackItem(topTracks[2]),
      toSoundtrackItem(topTracks[1]),
      toSoundtrackItem(topTracks[3]),
    ]);
    const m04 = pickDistinct(used, m03?.trackId || null, [
      findById(topArtists[0]?.topTrackId),
      findById(topArtists[1]?.topTrackId),
      toSoundtrackItem(topTracks[3]),
    ]);
    const m05 = pickDistinct(used, m04?.trackId || null, [
      extraPool[0] || null,
      toSoundtrackItem(topTracks[4]),
      toSoundtrackItem(topTracks[1]),
    ]);
    const m06 = topTrackItem && topTrackItem.trackId !== m05?.trackId
      ? topTrackItem
      : pickDistinct(new Set(), m05?.trackId || null, [topTrackItem, introItem]);

    const usedAnnual = new Set<string>();
    if (introItem) usedAnnual.add(introItem.trackId);
    if (topTrackItem) usedAnnual.add(topTrackItem.trackId);

    const a03 = pickDistinct(usedAnnual, topTrackItem?.trackId || null, [
      toSoundtrackItem(topTracks[2]),
      toSoundtrackItem(topTracks[1]),
      toSoundtrackItem(topTracks[3]),
    ]);
    const a04 = pickDistinct(usedAnnual, a03?.trackId || null, [
      findById(topAlbums[0]?.topTrackId),
      findById(topAlbums[1]?.topTrackId),
      toSoundtrackItem(topTracks[3]),
    ]);
    const a05 = pickDistinct(usedAnnual, a04?.trackId || null, [
      findById(topArtists[0]?.topTrackId),
      findById(topArtists[1]?.topTrackId),
      toSoundtrackItem(topTracks[4]),
    ]);
    const a06 = pickDistinct(usedAnnual, a05?.trackId || null, [
      toSoundtrackItem(topTracks[3]),
      toSoundtrackItem(topTracks[4]),
      findById(topArtists[2]?.topTrackId),
    ]);
    const a07 = pickDistinct(usedAnnual, a06?.trackId || null, [
      extraPool[0] || null,
      findById(topAlbums[2]?.topTrackId),
      toSoundtrackItem(topTracks[4]),
    ]);
    const a08 = pickDistinct(usedAnnual, a07?.trackId || null, [
      extraPool[1] || null,
      findById(topArtists[3]?.topTrackId),
      toSoundtrackItem(topTracks[1]),
    ]);
    const a09 = pickDistinct(usedAnnual, a08?.trackId || null, [
      findById(topArtists[4]?.topTrackId),
      toSoundtrackItem(topTracks[4]),
      toSoundtrackItem(topTracks[2]),
    ]);
    const a10 = topTrackItem && topTrackItem.trackId !== a09?.trackId
      ? topTrackItem
      : pickDistinct(new Set(), a09?.trackId || null, [topTrackItem, introItem]);

    return {
      intro: introItem,
      topTrack: topTrackItem,
      topArtist: artistTrackItem,
      topAlbum: albumTrackItem,
      summary: topTrackItem,
      chapters: {
        'M-01': introItem,
        'M-02': topTrackItem,
        'M-03': m03,
        'M-04': m04,
        'M-05': m05,
        'M-06': m06,
        'A-01': introItem,
        'A-02': topTrackItem,
        'A-03': a03,
        'A-04': a04,
        'A-05': a05,
        'A-06': a06,
        'A-07': a07,
        'A-08': a08,
        'A-09': a09,
        'A-10': a10,
      },
    };
  }

  private formatPeriodLabel(periodType: PeriodType, periodKey: string): string {
    if (periodType === 'annual') return periodKey;

    const months = [
      'Janeiro',
      'Fevereiro',
      'Março',
      'Abril',
      'Maio',
      'Junho',
      'Julho',
      'Agosto',
      'Setembro',
      'Outubro',
      'Novembro',
      'Dezembro',
    ];

    const parts = periodKey.split('-');
    const year = parts[0];
    const monthIndex = parseInt(parts[1], 10) - 1;

    return `${months[monthIndex] ?? periodKey} ${year}`;
  }

  private getPreviousPeriodKey(periodType: PeriodType, periodKey: string): string | null {
    if (periodType === 'annual') {
      const y = parseInt(periodKey, 10);
      return isNaN(y) ? null : String(y - 1);
    } else {
      const parts = periodKey.split('-');
      let y = parseInt(parts[0], 10);
      let m = parseInt(parts[1], 10) - 1;

      if (m === 0) {
        y -= 1;
        m = 12;
      }
      return `${y}-${m.toString().padStart(2, '0')}`;
    }
  }

  private saveSnapshot(
    userId: string,
    periodType: PeriodType,
    periodKey: string,
    payload: RetrospectivePayload,
  ): void {
    const id = `retro_${userId}_${periodType}_${periodKey}`;
    const payloadJson = JSON.stringify(payload);
    const now = Date.now();

    this.db
      .prepare(
        `
      INSERT INTO retrospective_snapshots (id, user_id, period_type, period_key, payload_json, generated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, period_type, period_key) DO NOTHING
    `,
      )
      .run(id, userId, periodType, periodKey, payloadJson, now);
  }

  private async ensureArtistCovers(
    candidates: Array<{ artistId?: string | null; name: string; coverUrl: string | null }>,
  ): Promise<Map<string, string>> {
    const resolved = new Map<string, string>();
    const pending = candidates
      .filter((c) => {
        if (!c.artistId || !c.name) return false;
        if (!c.coverUrl) return true;
        const filename = path.basename(c.coverUrl);
        return !fs.existsSync(path.join(config.coversCacheDir, filename));
      })
      .slice(0, 6);

    if (pending.length === 0) return resolved;

    const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
      Promise.race([
        promise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);

    await Promise.allSettled(
      pending.map(async (artist) => {
        const artistId = artist.artistId!;
        try {
          let artistImgUrl = await withTimeout(deezerGetArtistImage(artist.name), 2500);
          if (!artistImgUrl) {
            const sp = await withTimeout(spotifySearchArtist(artist.name), 2500);
            artistImgUrl = sp?.[0]?.images?.[0]?.url || null;
          }
          if (!artistImgUrl) return;

          const res = await fetch(artistImgUrl, { signal: AbortSignal.timeout(2500) });
          if (!res.ok) return;

          const buffer = Buffer.from(await res.arrayBuffer());
          if (buffer.length === 0) return;

          const fileName = `artist__${artistId}.jpg`;
          const filePath = path.join(config.coversCacheDir, fileName);
          fs.writeFileSync(filePath, buffer);

          const coverPath = `/covers/${fileName}`;
          this.db.prepare('UPDATE artists SET cover_path = ? WHERE id = ?').run(coverPath, artistId);
          resolved.set(artistId, coverPath);
        } catch {
          // Falha silenciosa para não bloquear a retrospectiva
        }
      }),
    );

    return resolved;
  }

  public async buildDebugMockRetrospective(periodType: PeriodType): Promise<RetrospectivePayload> {
    const mockTracks = this.db
      .prepare(
        `
      SELECT t.id, t.title, a.id as artist_id, a.name as artist_name, a.cover_path as artist_cover_path,
             alb.id as album_id, alb.title as album_title, alb.year as album_year, alb.cover_path as album_cover_path,
             t.duration, COALESCE(t.cover_path, alb.cover_path) as cover_path
      FROM tracks t
      JOIN albums alb ON t.album_id = alb.id
      JOIN artists a ON alb.artist_id = a.id
      WHERE t.file_path IS NOT NULL
      ORDER BY a.id, alb.id, t.id
      LIMIT 120
    `,
      )
      .all() as any[];

    if (mockTracks.length === 0) {
      throw new Error('Sem faixas suficientes no banco local para gerar o debug mock.');
    }

    const periodKey = periodType === 'annual' ? '2026' : '2026-11';
    const periodLabel = periodType === 'annual' ? '2026' : 'Novembro 2026';

    // Seleciona 5 faixas de artistas distintos primeiro para evitar repetição
    const diverseTrackRows: any[] = [];
    const seenTrackArtists = new Set<string>();
    for (const row of mockTracks) {
      if (row.artist_id && !seenTrackArtists.has(row.artist_id)) {
        seenTrackArtists.add(row.artist_id);
        diverseTrackRows.push(row);
        if (diverseTrackRows.length >= 5) break;
      }
    }
    for (const row of mockTracks) {
      if (diverseTrackRows.length >= 5) break;
      if (!diverseTrackRows.some((r) => r.id === row.id)) {
        diverseTrackRows.push(row);
      }
    }

    const topTracks: TopTrackItem[] = diverseTrackRows.map((t, i) => ({
      rank: i + 1,
      trackId: t.id,
      title: t.title,
      artistName: t.artist_name,
      albumTitle: t.album_title,
      coverUrl: this.formatCoverUrl(t.cover_path),
      plays: 45 - i * 7,
      totalSeconds: (45 - i * 7) * (t.duration || 180),
      duration: t.duration || 180,
      completionRate: 0.92 - i * 0.04,
      peakDay: '2026-11-14',
      peakDayPlays: Math.max(1, 8 - i),
    }));

    // Seleciona até 6 artistas distintos (Top 5 + nearMiss #6)
    const distinctArtistRows: any[] = [];
    const seenArtistIds = new Set<string>();
    for (const row of mockTracks) {
      if (row.artist_id && !seenArtistIds.has(row.artist_id)) {
        seenArtistIds.add(row.artist_id);
        distinctArtistRows.push(row);
        if (distinctArtistRows.length >= 6) break;
      }
    }

    const mockArtistCandidates = distinctArtistRows.map((t, i) => ({
      rank: i + 1,
      artistId: t.artist_id as string,
      name: t.artist_name as string,
      coverUrl: this.formatCoverUrl(t.artist_cover_path),
      plays: 120 - i * 18,
      totalSeconds: (120 - i * 18) * 200,
      sharePercent: Math.max(5, 34 - i * 6),
      topTrackId: t.id as string,
      topTrackTitle: t.title as string,
    }));

    const resolvedMockCovers = await this.ensureArtistCovers(mockArtistCandidates);
    for (const art of mockArtistCandidates) {
      if (art.artistId && resolvedMockCovers.has(art.artistId)) {
        art.coverUrl = resolvedMockCovers.get(art.artistId)!;
      }
    }

    const topArtists: TopArtistItem[] = mockArtistCandidates.slice(0, 5);
    const sixthArtist = mockArtistCandidates[5] || null;

    // Seleciona até 5 álbuns distintos
    const distinctAlbumRows: any[] = [];
    const seenAlbumIds = new Set<string>();
    for (const row of mockTracks) {
      if (row.album_id && !seenAlbumIds.has(row.album_id)) {
        seenAlbumIds.add(row.album_id);
        distinctAlbumRows.push(row);
        if (distinctAlbumRows.length >= 5) break;
      }
    }

    const topAlbums: TopAlbumItem[] = distinctAlbumRows.map((t, i) => ({
      rank: i + 1,
      albumId: t.album_id,
      title: t.album_title,
      artistName: t.artist_name,
      coverUrl: this.formatCoverUrl(t.album_cover_path || t.cover_path),
      year: t.album_year || 2024,
      plays: 80 - i * 12,
      totalSeconds: (80 - i * 12) * 210,
      distinctTracksHeard: Math.max(3, 9 - i),
      totalAlbumTracks: 10,
      coverageRatio: Math.max(0.3, 0.9 - i * 0.12),
      topTrackId: t.id,
    }));

    // Gera artistSprint com 5 artistas e ultrapassagens reais de JAN a NOV
    const sprintCurves = [
      [18, 36, 56, 86, 110, 128, 165, 198, 226, 254, 280], // #1 final (assume em ABR, cai em JUN, retoma em JUL)
      [26, 48, 70, 82, 104, 134, 152, 178, 200, 222, 240], // #2 final (lidera JAN-MAR e JUN)
      [14, 30, 50, 72, 92, 114, 132, 150, 170, 188, 204],  // #3 final
      [10, 22, 34, 48, 66, 84, 102, 118, 136, 152, 168],   // #4 final
      [12, 20, 32, 46, 58, 72, 86, 100, 114, 126, 138],    // #5 final
    ];
    const mockSprint: ArtistSprintEntry[] =
      periodType === 'annual'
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
              return {
                month: (m + 1).toString().padStart(2, '0'),
                cumulativeSeconds: myVal * 500,
                rank,
              };
            }),
          }))
        : [];

    const secondTrack = topTracks[1] || topTracks[0];
    const thirdTrack = topTracks[2] || secondTrack;
    const fourthTrack = topTracks[3] || thirdTrack;
    const mockExtraPool: SoundtrackItem[] = mockTracks.slice(0, 12).map((t) => ({
      trackId: t.id,
      title: t.title,
      artistName: t.artist_name,
      startSeconds: Math.floor((t.duration || 180) * 0.28),
    }));
    const mockSoundtrack = this.buildSoundtrack(topTracks, topArtists, topAlbums, mockExtraPool);

    return {
      version: 1,
      periodType,
      periodKey,
      periodLabel,
      generatedAt: Date.now(),
      totals: {
        totalSeconds: 125000,
        totalMinutes: 2083,
        totalHours: 34.7,
        totalPlays: 420,
        uniqueTracks: 112,
        uniqueArtists: 45,
        uniqueAlbums: 38,
        activeDays: 26,
        deltaVsPreviousPercent: 14,
      },
      topTracks,
      topArtists,
      topAlbums,
      artistSprint: mockSprint,
      listeningAge: {
        averageYear: 2004,
        dominantDecadeLabel: 'Anos 2000',
        tagline: 'Sua alma musical parou em 2004.',
      },
      rhythm: {
        peakPeriod: { period: 'noite', sharePercent: 42.5 },
        longestStreakDays: 18,
        recordDay: {
          date: '2026-11-20',
          totalMinutes: 340,
          totalPlays: 65,
          signatureTrack: {
            trackId: topTracks[0].trackId,
            title: topTracks[0].title,
            artistName: topTracks[0].artistName,
            coverUrl: topTracks[0].coverUrl,
          },
        },
      },
      honorableMentions: {
        nearMissArtist: sixthArtist
          ? {
              name: sixthArtist.name,
              subtitle: 'Quase entrou no Top 5.',
              coverUrl: sixthArtist.coverUrl,
              plays: sixthArtist.plays,
            }
          : {
              name: 'Artista Quase Top 5',
              subtitle: 'Bateu na trave',
              coverUrl: null,
              plays: 22,
            },
        nearMissTrack: {
          name: fourthTrack.title,
          subtitle: `por ${fourthTrack.artistName}`,
          coverUrl: fourthTrack.coverUrl,
          plays: 15,
        },
        infiniteReplay: {
          trackId: thirdTrack.trackId,
          title: thirdTrack.title,
          artistName: thirdTrack.artistName,
          coverUrl: thirdTrack.coverUrl,
          date: '2026-11-15',
          playsInDay: 14,
        },
        noSkipTrack: {
          trackId: secondTrack.trackId,
          title: secondTrack.title,
          artistName: secondTrack.artistName,
          coverUrl: secondTrack.coverUrl,
          completionRate: 0.98,
          totalPlays: 18,
        },
      },
      archetype: {
        id: 'night_owl',
        title: 'Coruja da Madrugada',
        subtitle: 'Sua criatividade musical atinge o ápice nas horas silenciosas da noite.',
        highlightStat: '42.5% das audições na madrugada',
      },
      soundtrack: mockSoundtrack,
      topPlaylistTrackIds: mockTracks.slice(0, 20).map((t) => t.id),
    };
  }
}
