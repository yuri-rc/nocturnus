package com.nocturnus.app.data.model

import com.google.gson.JsonObject
import com.google.gson.annotations.SerializedName

data class ArtistRef(
    @SerializedName("id") val id: String = "",
    @SerializedName("name") val name: String = "Desconhecido",
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("createdAt") val createdAt: String? = null
)

data class AlbumRef(
    @SerializedName("id") val id: String = "",
    @SerializedName("title") val title: String = "Álbum",
    @SerializedName("folderPath") val folderPath: String? = null,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("year") val year: Int? = null,
    @SerializedName("artist") val artist: ArtistRef? = null
)

data class Track(
    @SerializedName("id") val id: String,
    @SerializedName("title") val title: String,
    @SerializedName("filePath") val filePath: String? = null,
    @SerializedName("discNumber") val discNumber: Int = 1,
    @SerializedName("downloadStatus") val downloadStatus: String? = null,
    @SerializedName("trackNumber") val trackNumber: Int? = null,
    @SerializedName("duration") val duration: Double? = null,
    @SerializedName("fileSize") val fileSize: Long? = null,
    @SerializedName("bitrate") val bitrate: Int? = null,
    @SerializedName("deezerId") val deezerId: String? = null,
    @SerializedName("isrc") val isrc: String? = null,
    @SerializedName("popularity") val popularity: Int? = null,
    @SerializedName("previewUrl") val previewUrl: String? = null,
    @SerializedName("createdAt") val createdAt: String? = null,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("album") val album: AlbumRef? = null,
    @SerializedName("artist") val artist: ArtistRef? = null,
    @SerializedName("lyrics") val lyrics: String? = null,
    @SerializedName("lyricsSynced") val lyricsSynced: Boolean? = null
) {
    val isPlayable: Boolean
        get() = !filePath.isNullOrBlank()

    val displayArtist: String
        get() = artist?.name ?: album?.artist?.name ?: "Desconhecido"

    val displayAlbum: String
        get() = album?.title ?: "Álbum"

    val formattedDuration: String
        get() {
            val sec = (duration ?: 0.0).toInt()
            if (sec <= 0) return "0:00"
            val h = sec / 3600
            val m = (sec % 3600) / 60
            val s = sec % 60
            return if (h > 0) String.format("%d:%02d:%02d", h, m, s)
            else String.format("%d:%02d", m, s)
        }
}

data class Album(
    @SerializedName("id") val id: String,
    @SerializedName("title") val title: String,
    @SerializedName("folderPath") val folderPath: String? = null,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("year") val year: Int? = null,
    @SerializedName("createdAt") val createdAt: String? = null,
    @SerializedName("artist") val artist: ArtistRef = ArtistRef(),
    @SerializedName("tracks") val tracks: List<Track>? = null,
    @SerializedName("is_saved") val isSaved: Boolean = false
)

data class Artist(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("createdAt") val createdAt: String? = null,
    @SerializedName("albums") val albums: List<Album>? = null,
    @SerializedName("is_followed") val isFollowed: Boolean = false
)

data class UserProfile(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("color") val color: String = "#521A41",
    @SerializedName("avatar_url") val avatarUrl: String? = null,
    @SerializedName("created_at") val createdAt: Long = 0L
)

data class Playlist(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("description") val description: String? = null,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("covers") val covers: List<String> = emptyList(),
    @SerializedName("trackCount") val trackCount: Int = 0,
    @SerializedName("totalDurationSeconds") val totalDurationSeconds: Long = 0,
    @SerializedName("createdAt") val createdAt: String = "",
    @SerializedName("userId") val userId: String? = null,
    @SerializedName("isShared") val isShared: Boolean = false,
    @SerializedName("ownerName") val ownerName: String? = null,
    @SerializedName("tracks") val tracks: List<Track>? = null
)

data class HomeActivityItem(
    @SerializedName("id") val id: String,
    @SerializedName("type") val type: String, // "album" | "playlist" | "artist"
    @SerializedName("title") val title: String,
    @SerializedName("subtitle") val subtitle: String,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("covers") val covers: List<String> = emptyList(),
    @SerializedName("artistId") val artistId: String? = null,
    @SerializedName("artistName") val artistName: String? = null,
    @SerializedName("albumId") val albumId: String? = null,
    @SerializedName("trackCount") val trackCount: Int? = null,
    @SerializedName("playCount") val playCount: Int = 0,
    @SerializedName("lastPlayedAt") val lastPlayedAt: Long = 0
)

data class LyricsResponse(
    @SerializedName("lyrics") val lyrics: String?,
    @SerializedName("lyricsSynced") val lyricsSynced: Boolean?
)

data class ParsedLyricLine(
    val timeMs: Long,
    val text: String
)

sealed class SearchItem {
    data class ArtistItem(
        val id: String? = null,
        val externalId: String? = null,
        val name: String,
        val image: String?,
        val local: Boolean,
        val isFollowed: Boolean = false
    ) : SearchItem()

    data class AlbumItem(
        val id: String?,
        val title: String,
        val artist: String,
        val cover: String?,
        val externalId: String? = null,
        val albumType: String? = null,
        val totalTracks: Int? = null,
        val releaseDate: String? = null,
        val local: Boolean,
        val downloadStatus: String? = null,
        val localAlbumId: String? = null,
        val isSaved: Boolean = false
    ) : SearchItem()

    data class TrackItem(
        val id: String?,
        val title: String,
        val artist: String,
        val album: String?,
        val cover: String?,
        val externalId: String? = null,
        val isrc: String?,
        val duration: Double?,
        val albumId: String?,
        val local: Boolean,
        val downloadStatus: String? = null,
        val localAlbumId: String? = null,
        val localTrackId: String? = null
    ) : SearchItem() {
        val formattedDuration: String
            get() {
                val sec = (duration ?: 0.0).toInt()
                if (sec <= 0) return "0:00"
                val m = (sec % 3600) / 60
                val s = sec % 60
                return String.format("%d:%02d", m, s)
            }
    }
}

data class SearchGroupPayload(
    val items: List<SearchItem>,
    val sectionOrder: List<String> = listOf("artists", "albums", "tracks"),
)

data class SearchResponsePayload(
    val local: SearchGroupPayload,
    val external: SearchGroupPayload,
)

data class ExternalArtistInfo(
    @SerializedName("externalId") val externalId: String,
    @SerializedName("name") val name: String,
    @SerializedName("image") val image: String? = null,
)

data class ExternalArtistAlbum(
    @SerializedName("externalId") val externalId: String,
    @SerializedName("title") val title: String,
    @SerializedName("artist") val artist: String,
    @SerializedName("artistExternalId") val artistExternalId: String? = null,
    @SerializedName("albumType") val albumType: String = "album",
    @SerializedName("year") val year: Int? = null,
    @SerializedName("releaseDate") val releaseDate: String? = null,
    @SerializedName("image") val image: String? = null,
    @SerializedName("totalTracks") val totalTracks: Int? = null,
    @SerializedName("downloadStatus") val downloadStatus: String? = null,
    @SerializedName("localAlbumId") val localAlbumId: String? = null,
)

data class ExternalArtistDetail(
    @SerializedName("artist") val artist: ExternalArtistInfo,
    @SerializedName("albums") val albums: List<ExternalArtistAlbum> = emptyList(),
    @SerializedName("nextCursor") val nextCursor: String? = null,
    @SerializedName("hasMore") val hasMore: Boolean = false,
)

data class ArtistReleaseSyncResponse(
    @SerializedName("artistId") val artistId: String,
    @SerializedName("artistName") val artistName: String,
    @SerializedName("provider") val provider: String,
    @SerializedName("insertedReleases") val insertedReleases: Int,
    @SerializedName("checkedAt") val checkedAt: Long,
)

data class ExternalAlbumInfo(
    @SerializedName("externalId") val externalId: String,
    @SerializedName("title") val title: String,
    @SerializedName("artist") val artist: String,
    @SerializedName("artistExternalId") val artistExternalId: String? = null,
    @SerializedName("artistImage") val artistImage: String? = null,
    @SerializedName("albumType") val albumType: String = "album",
    @SerializedName("year") val year: Int? = null,
    @SerializedName("releaseDate") val releaseDate: String? = null,
    @SerializedName("image") val image: String? = null,
    @SerializedName("totalTracks") val totalTracks: Int? = null,
    @SerializedName("downloadStatus") val downloadStatus: String? = null,
    @SerializedName("localAlbumId") val localAlbumId: String? = null,
)

data class ExternalAlbumTrack(
    @SerializedName("externalId") val externalId: String,
    @SerializedName("title") val title: String,
    @SerializedName("artist") val artist: String,
    @SerializedName("duration") val duration: Double? = null,
    @SerializedName("isrc") val isrc: String? = null,
    @SerializedName("trackNumber") val trackNumber: Int? = null,
    @SerializedName("discNumber") val discNumber: Int? = null,
    @SerializedName("downloadStatus") val downloadStatus: String? = null,
    @SerializedName("localAlbumId") val localAlbumId: String? = null,
    @SerializedName("localTrackId") val localTrackId: String? = null,
)

data class ExternalAlbumDetail(
    @SerializedName("album") val album: ExternalAlbumInfo,
    @SerializedName("tracks") val tracks: List<ExternalAlbumTrack> = emptyList(),
)

data class DownloadWorkerStatus(
    @SerializedName("running") val running: Boolean = false,
    @SerializedName("currentJobId") val currentJobId: String? = null,
    @SerializedName("progress") val progress: Int = 0,
    @SerializedName("currentTitle") val currentTitle: String? = null
)

data class DownloadTrackItem(
    @SerializedName("jobId") val jobId: String,
    @SerializedName("status") val status: String,
    @SerializedName("error") val error: String? = null,
    @SerializedName("title") val title: String,
    @SerializedName("artist") val artist: String,
    @SerializedName("album") val album: String? = null,
    @SerializedName("isrc") val isrc: String? = null,
    @SerializedName("duration") val duration: Double? = null,
    @SerializedName("retryCount") val retryCount: Int = 0,
    @SerializedName("query") val query: JsonObject? = null,
    @SerializedName("sourceUrl") val sourceUrl: String? = null
)

data class DownloadSession(
    @SerializedName("key") val key: String,
    @SerializedName("title") val title: String,
    @SerializedName("artist") val artist: String,
    @SerializedName("albumId") val albumId: String? = null,
    @SerializedName("coverPath") val coverPath: String? = null,
    @SerializedName("tracks") val tracks: List<DownloadTrackItem> = emptyList(),
    @SerializedName("total") val total: Int = 0,
    @SerializedName("failed") val failed: Int = 0,
    @SerializedName("pending") val pending: Int = 0,
    @SerializedName("running") val running: Int = 0,
    @SerializedName("completed") val completed: Int = 0
)

data class ReleaseTrack(
    @SerializedName("id") val id: String,
    @SerializedName("releaseId") val releaseId: String,
    @SerializedName("trackNumber") val trackNumber: Int = 0,
    @SerializedName("title") val title: String,
    @SerializedName("artistName") val artistName: String = "Desconhecido",
    @SerializedName("duration") val duration: Int = 0,
    @SerializedName("isrc") val isrc: String? = null,
    @SerializedName("downloadStatus") val downloadStatus: String = "idle"
) {
    val formattedDuration: String
        get() {
            if (duration <= 0) return "0:00"
            val m = (duration % 3600) / 60
            val s = duration % 60
            return String.format("%d:%02d", m, s)
        }
}

data class ReleaseItem(
    @SerializedName("id") val id: String,
    @SerializedName("artistId") val artistId: String,
    @SerializedName("artistName") val artistName: String = "Desconhecido",
    @SerializedName("artistCover") val artistCover: String? = null,
    @SerializedName("title") val title: String,
    @SerializedName("releaseType") val releaseType: String = "album",
    @SerializedName("releaseDate") val releaseDate: String = "",
    @SerializedName("year") val year: Int = 0,
    @SerializedName("coverUrl") val coverUrl: String? = null,
    @SerializedName("trackCount") val trackCount: Int = 0,
    @SerializedName("status") val status: String = "new",
    @SerializedName("downloadedAlbumId") val downloadedAlbumId: String? = null,
    @SerializedName("isSeen") val isSeen: Boolean = false,
    @SerializedName("isDismissed") val isDismissed: Boolean = false,
    @SerializedName("detectedAt") val detectedAt: Long = 0L
)

data class ReleaseDetail(
    val id: String,
    val artistId: String,
    val artistName: String,
    val artistCover: String?,
    val title: String,
    val releaseType: String,
    val releaseDate: String,
    val year: Int,
    val coverUrl: String?,
    val trackCount: Int,
    val status: String,
    val downloadedAlbumId: String?,
    val isSeen: Boolean,
    val isDismissed: Boolean,
    val detectedAt: Long,
    val tracks: List<ReleaseTrack> = emptyList()
)
