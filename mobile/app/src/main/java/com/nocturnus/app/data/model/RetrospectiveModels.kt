package com.nocturnus.app.data.model

data class RetrospectiveAvailableItem(
    val periodType: String = "monthly",
    val periodKey: String = "",
    val periodLabel: String = "",
    val generatedAt: Long = 0L,
    val seenAt: Long? = null,
)

data class RetrospectiveHighlight(
    val periodType: String = "monthly",
    val periodKey: String = "",
    val periodLabel: String = "",
    val reason: String = "unseen",
)

data class RetrospectiveAvailableResponse(
    val available: List<RetrospectiveAvailableItem> = emptyList(),
    val highlight: RetrospectiveHighlight? = null,
)

data class RetrospectiveDetailResponse(
    val payload: RetrospectivePayload,
    val seenAt: Long? = null,
)

data class SoundtrackItem(
    val trackId: String = "",
    val title: String = "",
    val artistName: String = "",
    val startSeconds: Double = 0.0,
)

data class RetrospectiveSoundtrack(
    val intro: SoundtrackItem? = null,
    val topTrack: SoundtrackItem? = null,
    val topArtist: SoundtrackItem? = null,
    val topAlbum: SoundtrackItem? = null,
    val summary: SoundtrackItem? = null,
    val chapters: Map<String, SoundtrackItem?> = emptyMap(),
)

data class RetrospectiveTopTrackItem(
    val rank: Int = 0,
    val trackId: String = "",
    val title: String = "",
    val artistName: String = "",
    val albumTitle: String = "",
    val coverUrl: String? = null,
    val plays: Int = 0,
    val totalSeconds: Double = 0.0,
    val duration: Double = 0.0,
    val completionRate: Double = 0.0,
    val peakDay: String = "",
    val peakDayPlays: Int = 0,
)

data class RetrospectiveTopArtistItem(
    val rank: Int = 0,
    val artistId: String? = null,
    val name: String = "",
    val coverUrl: String? = null,
    val plays: Int = 0,
    val totalSeconds: Double = 0.0,
    val sharePercent: Double = 0.0,
    val topTrackId: String? = null,
    val topTrackTitle: String? = null,
)

data class RetrospectiveTopAlbumItem(
    val rank: Int = 0,
    val albumId: String? = null,
    val title: String = "",
    val artistName: String = "",
    val coverUrl: String? = null,
    val year: Int? = null,
    val plays: Int = 0,
    val totalSeconds: Double = 0.0,
    val distinctTracksHeard: Int = 0,
    val totalAlbumTracks: Int = 0,
    val coverageRatio: Double = 0.0,
    val topTrackId: String? = null,
)

data class ArtistSprintMonthData(
    val month: String = "01",
    val cumulativeSeconds: Double = 0.0,
    val rank: Int = 0,
)

data class ArtistSprintEntry(
    val artistName: String = "",
    val coverUrl: String? = null,
    val history: List<ArtistSprintMonthData> = emptyList(),
)

data class ListeningAge(
    val averageYear: Int = 2020,
    val dominantDecadeLabel: String = "",
    val tagline: String = "",
)

data class PeakPeriodInfo(
    val period: String = "noite",
    val sharePercent: Double = 0.0,
)

data class SignatureTrackRef(
    val trackId: String = "",
    val title: String = "",
    val artistName: String = "",
    val coverUrl: String? = null,
)

data class RecordDayInfo(
    val date: String = "",
    val totalMinutes: Int = 0,
    val totalPlays: Int = 0,
    val signatureTrack: SignatureTrackRef? = null,
)

data class RhythmInfo(
    val peakPeriod: PeakPeriodInfo = PeakPeriodInfo(),
    val longestStreakDays: Int = 0,
    val recordDay: RecordDayInfo? = null,
)

data class NearMissItem(
    val name: String = "",
    val subtitle: String = "",
    val coverUrl: String? = null,
    val plays: Int = 0,
)

data class InfiniteReplayItem(
    val trackId: String = "",
    val title: String = "",
    val artistName: String = "",
    val coverUrl: String? = null,
    val date: String = "",
    val playsInDay: Int = 0,
)

data class NoSkipTrackItem(
    val trackId: String = "",
    val title: String = "",
    val artistName: String = "",
    val coverUrl: String? = null,
    val completionRate: Double = 0.0,
    val totalPlays: Int = 0,
)

data class HonorableMentions(
    val nearMissArtist: NearMissItem? = null,
    val nearMissTrack: NearMissItem? = null,
    val infiniteReplay: InfiniteReplayItem? = null,
    val noSkipTrack: NoSkipTrackItem? = null,
)

data class ArchetypeInfo(
    val id: String = "",
    val title: String = "",
    val subtitle: String = "",
    val highlightStat: String = "",
)

data class RetrospectiveTotals(
    val totalSeconds: Double = 0.0,
    val totalMinutes: Int = 0,
    val totalHours: Double = 0.0,
    val totalPlays: Int = 0,
    val uniqueTracks: Int = 0,
    val uniqueArtists: Int = 0,
    val uniqueAlbums: Int = 0,
    val activeDays: Int = 0,
    val deltaVsPreviousPercent: Double? = null,
)

data class RetrospectivePayload(
    val version: Int = 1,
    val periodType: String = "monthly",
    val periodKey: String = "",
    val periodLabel: String = "",
    val generatedAt: Long = 0L,
    val totals: RetrospectiveTotals = RetrospectiveTotals(),
    val topTracks: List<RetrospectiveTopTrackItem> = emptyList(),
    val topArtists: List<RetrospectiveTopArtistItem> = emptyList(),
    val topAlbums: List<RetrospectiveTopAlbumItem> = emptyList(),
    val artistSprint: List<ArtistSprintEntry> = emptyList(),
    val listeningAge: ListeningAge? = null,
    val rhythm: RhythmInfo = RhythmInfo(),
    val honorableMentions: HonorableMentions = HonorableMentions(),
    val archetype: ArchetypeInfo = ArchetypeInfo(),
    val soundtrack: RetrospectiveSoundtrack = RetrospectiveSoundtrack(),
    val topPlaylistTrackIds: List<String> = emptyList(),
)
