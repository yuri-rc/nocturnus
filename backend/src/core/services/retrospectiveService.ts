import type Database from "better-sqlite3";
import {
  countAlbumTracksById,
  fetchDebugMockTracks,
  fetchMonthlyPlaysForArtists,
  fetchRawPlaysForRange,
  getPreviousSnapshotTotalSeconds,
  insertRetrospectiveSnapshot,
} from "../../infrastructure/repositories/retrospectiveRepository.js";
import type {
  PeriodType,
  RetrospectivePayload,
  SoundtrackItem,
} from "../types/retrospective.js";
import {
  buildArtistSprintFromMonthlyPlays,
  calculateHonorableMentions,
  calculateListeningAge,
  calculateRhythm,
  calculateTopAlbums,
  calculateTopArtists,
  calculateTopTracks,
  calculateTotals,
  checkEligibility,
  determineArchetype,
  formatPeriodLabel,
  getPreviousPeriodKey,
  resolveTimeRange,
} from "./retrospectiveMetrics.js";
import { buildSoundtrack, ensureArtistCovers } from "./retrospectiveSoundtrack.js";
import { buildDebugMockRetrospectivePayload } from "./retrospectiveDebugMock.js";

export class RetrospectiveService {
  constructor(private db: Database.Database) {}

  public async generateSnapshot(
    userId: string,
    periodType: PeriodType,
    periodKey: string,
  ): Promise<RetrospectivePayload | null> {
    const timeRange = resolveTimeRange(periodType, periodKey);
    if (!timeRange) return null;

    const plays = fetchRawPlaysForRange(userId, timeRange.startEpoch, timeRange.endEpoch, this.db);
    if (!checkEligibility(periodType, plays)) return null;

    const prevKey = getPreviousPeriodKey(periodType, periodKey);
    const prevSecs = prevKey ? getPreviousSnapshotTotalSeconds(userId, periodType, prevKey, this.db) : null;

    const totals = calculateTotals(plays, prevSecs);
    const topTracks = calculateTopTracks(plays);
    const topArtists = calculateTopArtists(plays, totals.totalSeconds);

    const resolvedArtistCovers = await ensureArtistCovers(this.db, topArtists.slice(0, 6));
    for (const art of topArtists) {
      if (art.artistId && resolvedArtistCovers.has(art.artistId)) {
        art.coverUrl = resolvedArtistCovers.get(art.artistId)!;
      }
    }

    const albumIds = Array.from(new Set(plays.map((p) => p.album_id).filter(Boolean) as string[]));
    const topAlbums = calculateTopAlbums(plays, countAlbumTracksById(albumIds, this.db));

    let artistSprint: RetrospectivePayload["artistSprint"] = [];
    if (periodType === "annual") {
      const year = parseInt(periodKey, 10);
      const top5Names = topArtists.slice(0, 5).map((a) => a.name);
      const ranges = Array.from({ length: 11 }, (_, idx) => {
        const month = (idx + 1).toString().padStart(2, "0");
        return { month, ...resolveTimeRange("monthly", `${year}-${month}`)! };
      });
      artistSprint = buildArtistSprintFromMonthlyPlays(
        topArtists,
        fetchMonthlyPlaysForArtists(userId, top5Names, ranges, this.db),
      );
    }

    const listeningAge = periodType === "annual" ? calculateListeningAge(plays) : null;
    const rhythm = calculateRhythm(plays);
    const honorableMentions = calculateHonorableMentions(plays, topArtists, topTracks);
    const archetype = determineArchetype(totals, topArtists, topAlbums, rhythm);

    const extraPool: SoundtrackItem[] = [];
    if (rhythm.recordDay?.signatureTrack) {
      extraPool.push({ trackId: rhythm.recordDay.signatureTrack.trackId, title: rhythm.recordDay.signatureTrack.title, artistName: rhythm.recordDay.signatureTrack.artistName, startSeconds: 30 });
    }
    if (honorableMentions.noSkipTrack) {
      extraPool.push({ trackId: honorableMentions.noSkipTrack.trackId, title: honorableMentions.noSkipTrack.title, artistName: honorableMentions.noSkipTrack.artistName, startSeconds: 30 });
    }

    const payload: RetrospectivePayload = {
      version: 1,
      periodType,
      periodKey,
      periodLabel: formatPeriodLabel(periodType, periodKey),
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
      soundtrack: buildSoundtrack(topTracks, topArtists, topAlbums, extraPool),
      topPlaylistTrackIds: topTracks.slice(0, 30).map((t) => t.trackId),
    };

    insertRetrospectiveSnapshot(userId, periodType, periodKey, payload, Date.now(), this.db);
    return payload;
  }

  public async buildDebugMockRetrospective(periodType: PeriodType): Promise<RetrospectivePayload> {
    return buildDebugMockRetrospectivePayload(this.db, periodType, fetchDebugMockTracks(120, this.db));
  }
}
