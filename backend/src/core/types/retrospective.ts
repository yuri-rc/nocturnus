export type PeriodType = 'monthly' | 'annual';

export interface SoundtrackItem {
  trackId: string;
  title: string;
  artistName: string;
  startSeconds: number;
}

export interface RetrospectiveSoundtrack {
  intro: SoundtrackItem | null;
  topTrack: SoundtrackItem | null;
  topArtist: SoundtrackItem | null;
  topAlbum: SoundtrackItem | null;
  summary: SoundtrackItem | null;
  chapters?: Record<string, SoundtrackItem | null>;
}

export interface TopTrackItem {
  rank: number;
  trackId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  coverUrl: string | null;
  plays: number;
  totalSeconds: number;
  duration: number;
  completionRate: number;
  peakDay: string;
  peakDayPlays: number;
}

export interface TopArtistItem {
  rank: number;
  artistId: string | null;
  name: string;
  coverUrl: string | null;
  plays: number;
  totalSeconds: number;
  sharePercent: number;
  topTrackId: string | null;
  topTrackTitle: string | null;
}

export interface TopAlbumItem {
  rank: number;
  albumId: string | null;
  title: string;
  artistName: string;
  coverUrl: string | null;
  year: number | null;
  plays: number;
  totalSeconds: number;
  distinctTracksHeard: number;
  totalAlbumTracks: number;
  coverageRatio: number;
  topTrackId: string | null;
}

export interface ArtistSprintMonthData {
  month: string; // "01" .. "11"
  cumulativeSeconds: number;
  rank: number;
}

export interface ArtistSprintEntry {
  artistName: string;
  coverUrl: string | null;
  history: ArtistSprintMonthData[];
}

export interface ListeningAge {
  averageYear: number;
  dominantDecadeLabel: string;
  tagline: string;
}

export interface PeakPeriodInfo {
  period: 'madrugada' | 'manha' | 'tarde' | 'noite';
  sharePercent: number;
}

export interface SignatureTrackRef {
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
}

export interface RecordDayInfo {
  date: string;
  totalMinutes: number;
  totalPlays: number;
  signatureTrack: SignatureTrackRef | null;
}

export interface RhythmInfo {
  peakPeriod: PeakPeriodInfo;
  longestStreakDays: number;
  recordDay: RecordDayInfo | null;
}

export interface NearMissItem {
  name: string;
  subtitle: string;
  coverUrl: string | null;
  plays: number;
}

export interface InfiniteReplayItem {
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
  date: string;
  playsInDay: number;
}

export interface NoSkipTrackItem {
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
  completionRate: number;
  totalPlays: number;
}

export interface HonorableMentions {
  nearMissArtist: NearMissItem | null;
  nearMissTrack: NearMissItem | null;
  infiniteReplay: InfiniteReplayItem | null;
  noSkipTrack: NoSkipTrackItem | null;
}

export interface ArchetypeInfo {
  id: string;
  title: string;
  subtitle: string;
  highlightStat: string;
}

export interface RetrospectiveTotals {
  totalSeconds: number;
  totalMinutes: number;
  totalHours: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  activeDays: number;
  deltaVsPreviousPercent: number | null;
}

export interface RetrospectivePayload {
  version: 1;
  periodType: PeriodType;
  periodKey: string;
  periodLabel: string;
  generatedAt: number;
  totals: RetrospectiveTotals;
  topTracks: TopTrackItem[];
  topArtists: TopArtistItem[];
  topAlbums: TopAlbumItem[];
  artistSprint: ArtistSprintEntry[];
  listeningAge: ListeningAge | null;
  rhythm: RhythmInfo;
  honorableMentions: HonorableMentions;
  archetype: ArchetypeInfo;
  soundtrack: RetrospectiveSoundtrack;
  topPlaylistTrackIds: string[];
}
