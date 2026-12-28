package com.nocturnus.app.data.offline

import android.content.Context
import android.net.Uri
import com.google.gson.Gson
import com.google.gson.JsonParser
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.LyricsResponse
import com.nocturnus.app.data.model.Track
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.Request
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

enum class OfflineTargetType {
    ALBUM,
    PLAYLIST,
    FAVORITES,
    TRACK,
    RADIO,
    ARTIST_FAVORITES
}

data class OfflineCollectionMeta(
    val title: String,
    val subtitle: String? = null,
    val description: String? = null,
    val artistId: String? = null,
    val artistName: String? = null,
    val artistCoverUrl: String? = null,
    val year: Int? = null,
    val ownerUserId: String? = null,
    val isShared: Boolean = false,
    val remoteCoverUrl: String? = null
)

sealed class OfflineTargetState {
    object NotDownloaded : OfflineTargetState()
    object Queued : OfflineTargetState()
    data class Downloading(
        val completed: Int,
        val total: Int,
        val currentProgress: Float,
        val aggregateFraction: Float = if (total > 0) {
            ((completed.toFloat() + currentProgress.coerceIn(0f, 1f)) / total.toFloat()).coerceIn(0f, 1f)
        } else {
            0f
        }
    ) : OfflineTargetState()
    object Downloaded : OfflineTargetState()
    data class Partial(
        val downloadedCount: Int,
        val totalCount: Int
    ) : OfflineTargetState()
    object Failed : OfflineTargetState()
}

private data class DownloadJobItem(
    val track: Track,
    val attemptId: Long,
)

private sealed class ExtrasJobItem {
    data class CollectionCoverAndArtist(
        val collectionType: OfflineTargetType,
        val collectionId: String,
        val coverKey: String?,
        val remoteCoverUrl: String?,
        val artistId: String?,
        val artistName: String?,
        val artistCoverUrl: String?
    ) : ExtrasJobItem()

    data class TrackExtras(
        val track: Track
    ) : ExtrasJobItem()
}

class OfflineDownloadManager(
    context: Context,
    private val db: OfflineDatabase
) {
    companion object {
        const val MAX_CONCURRENT_AUDIO_DOWNLOADS = 4
        const val MAX_CONCURRENT_EXTRAS_JOBS = 3
        const val AUDIO_COPY_BUFFER_BYTES = 128 * 1024
        const val PROGRESS_EMIT_INTERVAL_MS = 200L
        const val PROGRESS_EMIT_MIN_DELTA = 0.02f
    }

    private val appContext = context.applicationContext
    private val gson = Gson()
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val offlineRootDir = File(appContext.filesDir, "offline")
    private val audioDir = File(offlineRootDir, "audio").apply { mkdirs() }
    private val coversDir = File(offlineRootDir, "covers").apply { mkdirs() }
    private val lyricsDir = File(offlineRootDir, "lyrics").apply { mkdirs() }

    private val _downloadedTrackIds = MutableStateFlow<Set<String>>(emptySet())
    val downloadedTrackIds: StateFlow<Set<String>> = _downloadedTrackIds.asStateFlow()

    private val _inProgressTrackIds = MutableStateFlow<Set<String>>(emptySet())
    val inProgressTrackIds: StateFlow<Set<String>> = _inProgressTrackIds.asStateFlow()

    private val _inProgressCollectionKeys = MutableStateFlow<Set<String>>(emptySet())
    val inProgressCollectionKeys: StateFlow<Set<String>> = _inProgressCollectionKeys.asStateFlow()

    private val structuralVersion = MutableStateFlow(0L)
    private val _artistAssetsVersion = MutableStateFlow(0L)
    val artistAssetsVersion: StateFlow<Long> = _artistAssetsVersion.asStateFlow()
    private val isBackfillingArtists = AtomicBoolean(false)

    private val activeTargetKeys = ConcurrentHashMap.newKeySet<String>()
    private val cancelledTargetKeys = ConcurrentHashMap.newKeySet<String>()
    private val targetTrackMap = ConcurrentHashMap<String, List<String>>()

    private val trackWaiterRegistry = TrackWaiterRegistry()
    private val inFlightExtrasRegistry = InFlightKeyRegistry()
    private val activeAudioCalls = ConcurrentHashMap<String, Call>()
    private val lastProgressEmitMs = ConcurrentHashMap<String, Long>()
    private val lastProgressValue = ConcurrentHashMap<String, Float>()
    private val coverTmpSeq = AtomicInteger(0)

    private val _trackProgressMap = MutableStateFlow<Map<String, Float>>(emptyMap())
    val trackProgressMap: StateFlow<Map<String, Float>> = _trackProgressMap.asStateFlow()

    private val currentTrackIdFlow = MutableStateFlow<String?>(null)
    val activeTrackId: StateFlow<String?> = currentTrackIdFlow.asStateFlow()
    private val currentTrackProgress = MutableStateFlow(0f)
    val activeTrackProgress: StateFlow<Float> = currentTrackProgress.asStateFlow()

    private val audioJobChannel = Channel<DownloadJobItem>(Channel.UNLIMITED)
    private val extrasChannel = Channel<ExtrasJobItem>(Channel.UNLIMITED)

    init {
        cleanupOrphanedTempFiles()
        db.resetStaleDownloadingTracks()
        refreshDownloadedTrackIds()
        startAudioWorkers()
        startExtrasWorkers()
    }

    private fun cleanupOrphanedTempFiles() {
        audioDir.listFiles()?.forEach { file ->
            if (file.isFile && file.name.endsWith(".tmp")) {
                file.delete()
            }
        }
        coversDir.listFiles()?.forEach { file ->
            if (file.isFile && file.name.endsWith(".tmp")) {
                file.delete()
            }
        }
    }

    private fun bumpStructuralState() {
        _inProgressTrackIds.value = db.getInProgressTrackIds()
        _inProgressCollectionKeys.value = activeTargetKeys.mapNotNull { key ->
            val parts = key.split(":", limit = 3)
            if (parts.size != 3) return@mapNotNull null
            when (parts[1]) {
                OfflineTargetType.ALBUM.name -> "album_${parts[2]}"
                OfflineTargetType.PLAYLIST.name -> "playlist_${parts[2]}"
                OfflineTargetType.FAVORITES.name -> "favorites"
                OfflineTargetType.ARTIST_FAVORITES.name -> "artist_favorites_${parts[2]}"
                else -> null
            }
        }.toSet()
        structuralVersion.value = structuralVersion.value + 1L
    }

    private fun updateTrackProgress(trackId: String, rawProgress: Float) {
        val clamped = rawProgress.coerceIn(0f, 1f)
        val now = System.currentTimeMillis()
        val lastEmit = lastProgressEmitMs[trackId] ?: 0L
        val lastVal = lastProgressValue[trackId] ?: -1f
        if (
            !OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = lastEmit,
                nowMs = now,
                lastProgress = lastVal,
                newProgress = clamped,
                intervalMs = PROGRESS_EMIT_INTERVAL_MS,
                minDelta = PROGRESS_EMIT_MIN_DELTA,
            )
        ) {
            return
        }
        lastProgressEmitMs[trackId] = now
        lastProgressValue[trackId] = clamped
        _trackProgressMap.update { current -> current + (trackId to clamped) }
        currentTrackIdFlow.value = trackId
        currentTrackProgress.value = clamped
    }

    private fun clearTrackProgress(trackId: String) {
        lastProgressEmitMs.remove(trackId)
        lastProgressValue.remove(trackId)
        var remainingEntry: Map.Entry<String, Float>? = null
        _trackProgressMap.update { current ->
            if (trackId !in current) {
                remainingEntry = current.entries.firstOrNull()
                current
            } else {
                val next = current - trackId
                remainingEntry = next.entries.firstOrNull()
                next
            }
        }
        currentTrackIdFlow.value = remainingEntry?.key
        currentTrackProgress.value = remainingEntry?.value ?: 0f
    }

    private fun targetKey(userId: String, targetType: OfflineTargetType, targetId: String): String =
        "$userId:${targetType.name}:$targetId"

    private fun refreshDownloadedTrackIds() {
        _downloadedTrackIds.value = db.getDownloadedTrackIds()
        _inProgressTrackIds.value = db.getInProgressTrackIds()
    }

    private fun existingLocalCoverPath(coverKey: String?): String? {
        if (coverKey.isNullOrBlank()) return null
        val f = File(coversDir, "$coverKey.img")
        return if (f.exists() && f.length() > 0L) f.absolutePath else null
    }

    fun localAudioUri(trackId: String): Uri? {
        val file = File(audioDir, "$trackId.audio")
        return if (file.exists() && file.length() > 0L) Uri.fromFile(file) else null
    }

    fun localCoverUri(
        albumId: String? = null,
        trackId: String? = null,
        playlistId: String? = null,
        artistId: String? = null,
    ): String? {
        if (!playlistId.isNullOrBlank()) {
            val f = File(coversDir, "playlist_$playlistId.img")
            if (f.exists() && f.length() > 0L) return "file://${f.absolutePath}"
        }
        if (!albumId.isNullOrBlank()) {
            val f = File(coversDir, "album_$albumId.img")
            if (f.exists() && f.length() > 0L) return "file://${f.absolutePath}"
        }
        if (!trackId.isNullOrBlank()) {
            val f = File(coversDir, "track_$trackId.img")
            if (f.exists() && f.length() > 0L) return "file://${f.absolutePath}"
        }
        if (!artistId.isNullOrBlank()) {
            val f = File(coversDir, "artist_$artistId.img")
            if (f.exists() && f.length() > 0L) return "file://${f.absolutePath}"
        }
        return null
    }

    fun localLyrics(trackId: String): LyricsResponse? {
        val file = File(lyricsDir, "$trackId.json")
        if (!file.exists() || file.length() == 0L) return null
        return try {
            gson.fromJson(file.readText(Charsets.UTF_8), LyricsResponse::class.java)
        } catch (_: Exception) {
            null
        }
    }

    fun downloadCollection(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String,
        collectionMeta: OfflineCollectionMeta,
        tracks: List<Track>
    ) {
        if (userId.isBlank() || targetId.isBlank()) return
        val key = targetKey(userId, targetType, targetId)
        cancelledTargetKeys.remove(key)
        activeTargetKeys.add(key)
        targetTrackMap[key] = tracks.map { it.id }

        scope.launch {
            val now = System.currentTimeMillis() / 1000L
            val coverKey = when (targetType) {
                OfflineTargetType.ALBUM -> "album_$targetId"
                OfflineTargetType.PLAYLIST -> "playlist_$targetId"
                else -> null
            }
            val existingLocalCover = existingLocalCoverPath(coverKey)
            val artistId = collectionMeta.artistId?.takeIf { it.isNotBlank() }

            db.upsertCollection(
                OfflineCollectionRecord(
                    collectionType = targetType.name,
                    collectionId = targetId,
                    title = collectionMeta.title,
                    subtitle = collectionMeta.subtitle,
                    description = collectionMeta.description,
                    artistId = collectionMeta.artistId,
                    artistName = collectionMeta.artistName,
                    year = collectionMeta.year,
                    ownerUserId = collectionMeta.ownerUserId,
                    isShared = collectionMeta.isShared,
                    localCoverPath = existingLocalCover,
                    remoteCoverUrl = collectionMeta.remoteCoverUrl,
                    isLocalOnly = false,
                    updatedAt = now
                )
            )
            db.replaceCollectionTracks(targetType.name, targetId, tracks.map { it.id })
            db.addProfileDownload(userId, targetType.name, targetId, now)

            val onDiskMap = tracks.associate { it.id to (localAudioUri(it.id) != null) }
            db.upsertTracksMetadataBatch(tracks) { track ->
                if (onDiskMap[track.id] == true) {
                    OfflineDatabase.STATUS_DOWNLOADED
                } else {
                    OfflineDatabase.STATUS_QUEUED
                }
            }

            var hasPendingAudio = false
            tracks.forEach { track ->
                val alreadyOnDisk = onDiskMap[track.id] == true
                if (!alreadyOnDisk) {
                    hasPendingAudio = true
                    val registration = trackWaiterRegistry.registerWaiter(track.id, key)
                    if (registration.isNewInFlight) {
                        db.updateTrackDownloadState(track.id, OfflineDatabase.STATUS_QUEUED)
                        audioJobChannel.trySend(DownloadJobItem(track = track, attemptId = registration.attemptId))
                    }
                } else {
                    extrasChannel.trySend(ExtrasJobItem.TrackExtras(track))
                }
            }

            if (!hasPendingAudio) {
                activeTargetKeys.remove(key)
            }
            refreshDownloadedTrackIds()
            bumpStructuralState()

            if ((coverKey != null && !collectionMeta.remoteCoverUrl.isNullOrBlank()) || artistId != null) {
                extrasChannel.trySend(
                    ExtrasJobItem.CollectionCoverAndArtist(
                        collectionType = targetType,
                        collectionId = targetId,
                        coverKey = coverKey,
                        remoteCoverUrl = collectionMeta.remoteCoverUrl,
                        artistId = artistId,
                        artistName = collectionMeta.artistName,
                        artistCoverUrl = collectionMeta.artistCoverUrl
                    )
                )
            }

            if (targetType == OfflineTargetType.ARTIST_FAVORITES || targetType == OfflineTargetType.FAVORITES) {
                scope.launch {
                    hydrateParentAlbumsMetadata(
                        userId = userId,
                        targetType = targetType,
                        targetId = targetId,
                        key = key,
                        tracks = tracks,
                        now = now,
                    )
                    bumpStructuralState()
                }
            }
        }
    }

    fun syncCollectionTracksIfNeeded(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String,
        tracks: List<Track>,
    ) {
        if (userId.isBlank() || targetId.isBlank()) return
        scope.launch {
            if (!db.hasProfileDownload(userId, targetType.name, targetId)) return@launch
            val existingIds = db.getCollectionTrackIds(targetType.name, targetId)
            val newIds = tracks.map { it.id }.distinct()
            if (existingIds == newIds) return@launch
            db.replaceCollectionTracks(targetType.name, targetId, newIds)
            db.upsertTracksMetadataBatch(tracks) { t ->
                if (localAudioUri(t.id) != null) {
                    OfflineDatabase.STATUS_DOWNLOADED
                } else {
                    OfflineDatabase.STATUS_NOT_DOWNLOADED
                }
            }
            bumpStructuralState()
        }
    }

    private suspend fun hydrateParentAlbumsMetadata(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String,
        key: String,
        tracks: List<Track>,
        now: Long,
    ) {
        if (cancelledTargetKeys.contains(key) || !db.hasProfileDownload(userId, targetType.name, targetId)) {
            return
        }
        val tracksByAlbum = tracks
            .filter { !it.album?.id.isNullOrBlank() }
            .groupBy { it.album!!.id }

        for ((albumId, likedAlbumTracks) in tracksByAlbum) {
            if (cancelledTargetKeys.contains(key) || !db.hasProfileDownload(userId, targetType.name, targetId)) {
                return
            }
            val remoteResult = try {
                com.nocturnus.app.ui.AppDependencies.repository.getAlbumWithTracks(albumId)
            } catch (_: Exception) {
                null
            }
            if (cancelledTargetKeys.contains(key) || !db.hasProfileDownload(userId, targetType.name, targetId)) {
                return
            }
            val albumObj = remoteResult?.first
            val fullAlbumTracks = remoteResult?.second?.takeIf { it.isNotEmpty() } ?: likedAlbumTracks
            val firstTrack = fullAlbumTracks.firstOrNull() ?: likedAlbumTracks.first()

            val albumTitle = albumObj?.title?.takeIf { it.isNotBlank() }
                ?: firstTrack.album?.title?.takeIf { it.isNotBlank() }
                ?: "Álbum"
            val effectiveArtistId = albumObj?.artist?.id?.takeIf { it.isNotBlank() }
                ?: firstTrack.artist?.id?.takeIf { it.isNotBlank() }
                ?: firstTrack.album?.artist?.id?.takeIf { it.isNotBlank() }
            val effectiveArtistName = albumObj?.artist?.name?.takeIf { it.isNotBlank() }
                ?: firstTrack.displayArtist
            val effectiveArtistCover = albumObj?.artist?.coverPath
                ?: firstTrack.artist?.coverPath
                ?: firstTrack.album?.artist?.coverPath
            val albumYear = albumObj?.year ?: firstTrack.album?.year
            val remoteAlbumCover = albumObj?.coverPath
                ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                ?.let { ApiClient.coverUrl(it, albumId = albumId) }
                ?: firstTrack.album?.coverPath
                    ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                    ?.let { ApiClient.coverUrl(it, albumId = albumId) }
                ?: ApiClient.coverUrl(albumId = albumId)

            val localAlbumCover = downloadCoverIfNeeded("album_$albumId", remoteAlbumCover)
            if (cancelledTargetKeys.contains(key) || !db.hasProfileDownload(userId, targetType.name, targetId)) {
                localAlbumCover?.let {
                    if (db.getCollection(OfflineTargetType.ALBUM.name, albumId) == null) {
                        File(it).delete()
                    }
                }
                return
            }
            if (effectiveArtistId != null) {
                ensureArtistSaved(effectiveArtistId, effectiveArtistName, effectiveArtistCover)
                if (cancelledTargetKeys.contains(key) || !db.hasProfileDownload(userId, targetType.name, targetId)) {
                    return
                }
            }

            db.upsertCollection(
                OfflineCollectionRecord(
                    collectionType = OfflineTargetType.ALBUM.name,
                    collectionId = albumId,
                    title = albumTitle,
                    subtitle = effectiveArtistName,
                    description = null,
                    artistId = effectiveArtistId,
                    artistName = effectiveArtistName,
                    year = albumYear,
                    ownerUserId = null,
                    isShared = false,
                    localCoverPath = localAlbumCover,
                    remoteCoverUrl = remoteAlbumCover,
                    isLocalOnly = false,
                    updatedAt = now,
                )
            )

            val existingIds = db.getCollectionTrackIds(OfflineTargetType.ALBUM.name, albumId)
            val newIds = fullAlbumTracks.map { it.id }
            val mergedIds = if (existingIds.size >= newIds.size && newIds.all { existingIds.contains(it) }) {
                existingIds
            } else {
                (newIds + existingIds).distinct()
            }
            db.replaceCollectionTracks(OfflineTargetType.ALBUM.name, albumId, mergedIds)

            db.upsertTracksMetadataBatch(fullAlbumTracks) { t ->
                if (localAudioUri(t.id) != null) {
                    OfflineDatabase.STATUS_DOWNLOADED
                } else {
                    OfflineDatabase.STATUS_NOT_DOWNLOADED
                }
            }
        }
    }

    fun downloadSingleTrack(
        userId: String,
        track: Track,
        albumTracks: List<Track>? = null,
    ) {
        if (userId.isBlank() || track.id.isBlank()) return
        val key = targetKey(userId, OfflineTargetType.TRACK, track.id)
        cancelledTargetKeys.remove(key)
        activeTargetKeys.add(key)
        targetTrackMap[key] = listOf(track.id)

        scope.launch {
            val now = System.currentTimeMillis() / 1000L
            val albumId = track.album?.id?.takeIf { it.isNotBlank() }
            val effectiveArtistId = track.artist?.id?.takeIf { it.isNotBlank() }
                ?: track.album?.artist?.id?.takeIf { it.isNotBlank() }
            val effectiveArtistCover = track.artist?.coverPath ?: track.album?.artist?.coverPath

            if (albumId != null) {
                val albumTitle = track.album.title.ifBlank { track.title }
                val remoteAlbumCover = track.album.coverPath?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                    ?.let { ApiClient.coverUrl(it, albumId = albumId) }
                    ?: ApiClient.coverUrl(albumId = albumId)
                val existingLocalAlbumCover = existingLocalCoverPath("album_$albumId")
                db.upsertCollection(
                    OfflineCollectionRecord(
                        collectionType = OfflineTargetType.ALBUM.name,
                        collectionId = albumId,
                        title = albumTitle,
                        subtitle = track.artist?.name,
                        description = null,
                        artistId = effectiveArtistId,
                        artistName = track.artist?.name,
                        year = null,
                        ownerUserId = null,
                        isShared = false,
                        localCoverPath = existingLocalAlbumCover,
                        remoteCoverUrl = remoteAlbumCover,
                        isLocalOnly = false,
                        updatedAt = now,
                    )
                )
                val fullAlbumTracks = albumTracks?.takeIf { it.isNotEmpty() } ?: listOf(track)
                val existingIds = db.getCollectionTrackIds(OfflineTargetType.ALBUM.name, albumId)
                val mergedIds = if (existingIds.size >= fullAlbumTracks.size) {
                    existingIds
                } else {
                    fullAlbumTracks.map { it.id }
                }
                db.replaceCollectionTracks(OfflineTargetType.ALBUM.name, albumId, mergedIds)
                db.addProfileDownload(userId, OfflineTargetType.ALBUM.name, albumId, now)
                db.upsertTracksMetadataBatch(fullAlbumTracks) { t ->
                    if (localAudioUri(t.id) != null) {
                        OfflineDatabase.STATUS_DOWNLOADED
                    } else {
                        OfflineDatabase.STATUS_NOT_DOWNLOADED
                    }
                }
                extrasChannel.trySend(
                    ExtrasJobItem.CollectionCoverAndArtist(
                        collectionType = OfflineTargetType.ALBUM,
                        collectionId = albumId,
                        coverKey = "album_$albumId",
                        remoteCoverUrl = remoteAlbumCover,
                        artistId = effectiveArtistId,
                        artistName = track.displayArtist,
                        artistCoverUrl = effectiveArtistCover
                    )
                )
            } else {
                db.addProfileDownload(userId, OfflineTargetType.TRACK.name, track.id, now)
            }

            val alreadyOnDisk = localAudioUri(track.id) != null
            db.upsertTrackMetadataOnly(
                track = track,
                defaultStatus = if (alreadyOnDisk) OfflineDatabase.STATUS_DOWNLOADED else OfflineDatabase.STATUS_QUEUED
            )

            if (!alreadyOnDisk) {
                val registration = trackWaiterRegistry.registerWaiter(track.id, key)
                if (registration.isNewInFlight) {
                    db.updateTrackDownloadState(track.id, OfflineDatabase.STATUS_QUEUED)
                    audioJobChannel.trySend(DownloadJobItem(track = track, attemptId = registration.attemptId))
                }
            } else {
                extrasChannel.trySend(ExtrasJobItem.TrackExtras(track))
                activeTargetKeys.remove(key)
            }
            refreshDownloadedTrackIds()
            bumpStructuralState()
        }
    }

    fun removeSingleTrackDownload(userId: String, trackId: String) {
        val key = targetKey(userId, OfflineTargetType.TRACK, trackId)
        cancelTargetInternal(key)
        targetTrackMap.remove(key)

        scope.launch {
            val existingTrack = db.getTrack(trackId)
            db.removeProfileDownload(userId, OfflineTargetType.TRACK.name, trackId)
            val audioFile = File(audioDir, "$trackId.audio")
            if (audioFile.exists()) audioFile.delete()
            val tmpFile = File(audioDir, "$trackId.tmp")
            if (tmpFile.exists()) tmpFile.delete()
            db.updateTrackDownloadState(
                trackId = trackId,
                status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                clearAudioPath = true,
            )

            val albumId = existingTrack?.albumId?.takeIf { it.isNotBlank() }
            if (albumId != null && db.hasProfileDownload(userId, OfflineTargetType.ALBUM.name, albumId)) {
                val remainingInAlbum = db.getCollectionTrackIds(OfflineTargetType.ALBUM.name, albumId)
                    .any { tid -> localAudioUri(tid) != null }
                if (!remainingInAlbum) {
                    db.removeProfileDownload(userId, OfflineTargetType.ALBUM.name, albumId)
                    runGarbageCollection()
                }
            }

            refreshDownloadedTrackIds()
            bumpStructuralState()
        }
    }

    fun cancelCollectionDownload(userId: String, targetType: OfflineTargetType, targetId: String) {
        val key = targetKey(userId, targetType, targetId)
        cancelTargetInternal(key)
    }

    fun removeDownload(userId: String, targetType: OfflineTargetType, targetId: String) {
        val key = targetKey(userId, targetType, targetId)
        cancelTargetInternal(key)
        targetTrackMap.remove(key)

        scope.launch {
            db.removeProfileDownload(userId, targetType.name, targetId)
            runGarbageCollection()
            refreshDownloadedTrackIds()
            bumpStructuralState()
        }
    }

    private fun cancelTargetInternal(key: String) {
        cancelledTargetKeys.add(key)
        activeTargetKeys.remove(key)
        val tracksToCancel = trackWaiterRegistry.cancelTarget(key)
        for (trackId in tracksToCancel) {
            activeAudioCalls.remove(trackId)?.cancel()
            clearTrackProgress(trackId)
        }
        _inProgressCollectionKeys.value = activeTargetKeys.mapNotNull { activeKey ->
            val parts = activeKey.split(":", limit = 3)
            if (parts.size != 3) return@mapNotNull null
            when (parts[1]) {
                OfflineTargetType.ALBUM.name -> "album_${parts[2]}"
                OfflineTargetType.PLAYLIST.name -> "playlist_${parts[2]}"
                OfflineTargetType.FAVORITES.name -> "favorites"
                OfflineTargetType.ARTIST_FAVORITES.name -> "artist_favorites_${parts[2]}"
                else -> null
            }
        }.toSet()
        scope.launch {
            for (trackId in tracksToCancel) {
                if (!trackWaiterRegistry.hasActiveWaiters(trackId) && localAudioUri(trackId) == null) {
                    db.updateTrackDownloadState(
                        trackId = trackId,
                        status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                        clearAudioPath = true,
                    )
                }
            }
            bumpStructuralState()
        }
    }

    fun observeTargetState(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String
    ): Flow<OfflineTargetState> {
        val key = targetKey(userId, targetType, targetId)
        val snapshotFlow = structuralVersion
            .map { buildTargetStructuralSnapshot(userId, targetType, targetId, key) }
            .flowOn(Dispatchers.IO)

        return combine(snapshotFlow, _trackProgressMap) { snapshot, progressMap ->
            OfflineDownloadProgressCalculator.computeTargetState(snapshot, progressMap)
        }.distinctUntilChanged()
    }

    private fun buildTargetStructuralSnapshot(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String,
        key: String
    ): TargetStructuralSnapshot {
        val isActive = activeTargetKeys.contains(key)
        if (targetType == OfflineTargetType.TRACK) {
            val rec = db.getTrack(targetId)
            val downloaded = if (localAudioUri(targetId) != null) setOf(targetId) else emptySet()
            val downloading = if (downloaded.isEmpty() && rec?.status == OfflineDatabase.STATUS_DOWNLOADING) setOf(targetId) else emptySet()
            val queued = if (downloaded.isEmpty() && rec?.status == OfflineDatabase.STATUS_QUEUED) setOf(targetId) else emptySet()
            val failed = if (downloaded.isEmpty() && rec?.status == OfflineDatabase.STATUS_FAILED) setOf(targetId) else emptySet()
            return TargetStructuralSnapshot(
                targetType = targetType,
                hasProfileDownload = true,
                isTargetActive = isActive,
                trackIds = listOf(targetId),
                downloadedIds = downloaded,
                downloadingIds = downloading,
                queuedIds = queued,
                failedIds = failed,
            )
        }

        val hasProfileDownload = db.hasProfileDownload(userId, targetType.name, targetId)
        if (!hasProfileDownload) {
            return TargetStructuralSnapshot(
                targetType = targetType,
                hasProfileDownload = false,
                isTargetActive = isActive,
                trackIds = emptyList(),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = emptySet(),
            )
        }

        val trackIds = db.getCollectionTrackIds(targetType.name, targetId)
            .ifEmpty { targetTrackMap[key].orEmpty() }
        if (trackIds.isEmpty()) {
            return TargetStructuralSnapshot(
                targetType = targetType,
                hasProfileDownload = true,
                isTargetActive = isActive,
                trackIds = emptyList(),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = emptySet(),
            )
        }

        val records = db.getTracksByIds(trackIds).associateBy { it.trackId }
        val downloaded = HashSet<String>()
        val downloading = HashSet<String>()
        val queued = HashSet<String>()
        val failed = HashSet<String>()

        for (tid in trackIds) {
            val rec = records[tid]
            when {
                localAudioUri(tid) != null -> downloaded.add(tid)
                rec?.status == OfflineDatabase.STATUS_DOWNLOADING -> downloading.add(tid)
                rec?.status == OfflineDatabase.STATUS_QUEUED -> queued.add(tid)
                rec?.status == OfflineDatabase.STATUS_FAILED -> failed.add(tid)
            }
        }

        return TargetStructuralSnapshot(
            targetType = targetType,
            hasProfileDownload = true,
            isTargetActive = isActive,
            trackIds = trackIds,
            downloadedIds = downloaded,
            downloadingIds = downloading,
            queuedIds = queued,
            failedIds = failed,
        )
    }

    private fun startAudioWorkers() {
        repeat(MAX_CONCURRENT_AUDIO_DOWNLOADS) {
            scope.launch {
                for (job in audioJobChannel) {
                    val track = job.track
                    val attemptId = job.attemptId
                    if (!trackWaiterRegistry.hasActiveWaiters(track.id, attemptId)) {
                        continue
                    }

                    if (localAudioUri(track.id) != null) {
                        db.updateTrackDownloadState(
                            trackId = track.id,
                            status = OfflineDatabase.STATUS_DOWNLOADED,
                            localAudioPath = File(audioDir, "${track.id}.audio").absolutePath,
                        )
                        val waiters = trackWaiterRegistry.completeTrack(track.id, attemptId)
                        extrasChannel.trySend(ExtrasJobItem.TrackExtras(track))
                        waiters.forEach { finishTargetIfDone(it) }
                        refreshDownloadedTrackIds()
                        bumpStructuralState()
                        continue
                    }

                    db.updateTrackDownloadState(track.id, OfflineDatabase.STATUS_DOWNLOADING)
                    updateTrackProgress(track.id, 0f)
                    bumpStructuralState()

                    val success = downloadTrackAudio(track, attemptId)
                    val waiters = trackWaiterRegistry.completeTrack(track.id, attemptId)

                    if (success) {
                        clearTrackProgress(track.id)
                        val audioFile = File(audioDir, "${track.id}.audio")
                        db.updateTrackDownloadState(
                            trackId = track.id,
                            status = OfflineDatabase.STATUS_DOWNLOADED,
                            localAudioPath = audioFile.absolutePath,
                            fileSize = audioFile.length(),
                            downloadedAt = System.currentTimeMillis() / 1000L
                        )
                        refreshDownloadedTrackIds()
                        extrasChannel.trySend(ExtrasJobItem.TrackExtras(track))
                    } else if (waiters.isNotEmpty()) {
                        clearTrackProgress(track.id)
                        val anyActiveWaiter = waiters.any { !cancelledTargetKeys.contains(it) }
                        if (anyActiveWaiter) {
                            db.updateTrackDownloadState(track.id, OfflineDatabase.STATUS_FAILED)
                        } else if (localAudioUri(track.id) == null) {
                            db.updateTrackDownloadState(
                                trackId = track.id,
                                status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                                clearAudioPath = true,
                            )
                        }
                    } else if (!trackWaiterRegistry.hasActiveWaiters(track.id)) {
                        clearTrackProgress(track.id)
                        if (localAudioUri(track.id) == null) {
                            db.updateTrackDownloadState(
                                trackId = track.id,
                                status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                                clearAudioPath = true,
                            )
                        }
                    }

                    waiters.forEach { finishTargetIfDone(it) }
                    bumpStructuralState()
                }
            }
        }
    }

    private fun startExtrasWorkers() {
        repeat(MAX_CONCURRENT_EXTRAS_JOBS) {
            scope.launch {
                for (item in extrasChannel) {
                    when (item) {
                        is ExtrasJobItem.CollectionCoverAndArtist -> {
                            val coverKey = item.coverKey
                            val remoteUrl = item.remoteCoverUrl
                            if (!coverKey.isNullOrBlank() && !remoteUrl.isNullOrBlank()) {
                                val localCover = downloadCoverIfNeeded(coverKey, remoteUrl)
                                if (localCover != null) {
                                    db.updateCollectionLocalCoverIfPresent(
                                        collectionType = item.collectionType.name,
                                        collectionId = item.collectionId,
                                        localCoverPath = localCover,
                                    )
                                }
                            }
                            if (!item.artistId.isNullOrBlank()) {
                                ensureArtistSaved(item.artistId, item.artistName, item.artistCoverUrl)
                            }
                        }
                        is ExtrasJobItem.TrackExtras -> {
                            ensureTrackExtras(item.track)
                        }
                    }
                }
            }
        }
    }

    private fun finishTargetIfDone(targetKey: String) {
        val ids = targetTrackMap[targetKey] ?: return
        val anyPending = ids.any { tid ->
            val st = db.getTrack(tid)?.status
            st == OfflineDatabase.STATUS_QUEUED || st == OfflineDatabase.STATUS_DOWNLOADING
        }
        if (!anyPending) {
            activeTargetKeys.remove(targetKey)
        }
    }

    private fun downloadTrackAudio(track: Track, attemptId: Long): Boolean {
        val destFile = File(audioDir, "${track.id}.audio")
        val tmpFile = File(audioDir, "${track.id}.$attemptId.tmp")
        if (tmpFile.exists()) tmpFile.delete()

        val req = Request.Builder()
            .url(ApiClient.streamUrl(track.id))
            .get()
            .build()
        val call = ApiClient.downloadOkHttp.newCall(req)
        activeAudioCalls[track.id] = call

        return try {
            call.execute().use { resp ->
                if (!resp.isSuccessful) return false
                val body = resp.body ?: return false
                val contentLength = body.contentLength()
                var bytesReadTotal = 0L
                val buffer = ByteArray(AUDIO_COPY_BUFFER_BYTES)

                body.byteStream().use { input ->
                    BufferedOutputStream(FileOutputStream(tmpFile), AUDIO_COPY_BUFFER_BYTES).use { output ->
                        while (true) {
                            if (!trackWaiterRegistry.hasActiveWaiters(track.id, attemptId) || call.isCanceled()) {
                                tmpFile.delete()
                                return false
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            bytesReadTotal += read
                            if (contentLength > 0L) {
                                val progress = (bytesReadTotal.toFloat() / contentLength.toFloat()).coerceIn(0f, 1f)
                                updateTrackProgress(track.id, progress)
                            }
                        }
                        output.flush()
                    }
                }
            }

            if (tmpFile.exists() && tmpFile.length() > 0L) {
                if (destFile.exists()) destFile.delete()
                tmpFile.renameTo(destFile)
            } else {
                tmpFile.delete()
                false
            }
        } catch (_: Exception) {
            tmpFile.delete()
            false
        } finally {
            activeAudioCalls.remove(track.id, call)
        }
    }

    private suspend fun ensureTrackExtras(track: Track) {
        val coverPath = ensureTrackCover(track)
        val effectiveArtistId = track.artist?.id?.takeIf { it.isNotBlank() }
            ?: track.album?.artist?.id?.takeIf { it.isNotBlank() }
        val effectiveArtistCover = track.artist?.coverPath ?: track.album?.artist?.coverPath
        if (effectiveArtistId != null) {
            ensureArtistSaved(effectiveArtistId, track.displayArtist, effectiveArtistCover)
        }
        val lyricsPath = ensureTrackLyrics(track.id)
        if (coverPath != null || lyricsPath != null) {
            db.updateTrackExtrasIfPresent(
                trackId = track.id,
                localCoverPath = coverPath,
                localLyricsPath = lyricsPath,
            )
        }
    }

    private suspend fun ensureArtistSaved(
        artistId: String?,
        artistName: String?,
        remoteArtistCoverUrl: String?
    ): String? {
        if (artistId.isNullOrBlank()) return null
        val dedupKey = "artist:$artistId"
        if (!inFlightExtrasRegistry.tryAcquire(dedupKey)) {
            return existingLocalCoverPath("artist_$artistId")
        }
        return try {
            val existingArtist = db.getArtist(artistId)
            var resolvedName = artistName
                ?.takeIf { it.isNotBlank() && it != "Desconhecido" }
                ?: existingArtist?.name?.takeIf { it.isNotBlank() && it != "Desconhecido" }
                ?: "Desconhecido"

            val normalizedInputUrl = remoteArtistCoverUrl
                ?.trim()
                ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                ?.let { if (it.startsWith("http://") || it.startsWith("https://")) it else ApiClient.coverUrl(it) }

            val existingFile = File(coversDir, "artist_$artistId.img")
            if (existingFile.exists() && existingFile.length() > 0L) {
                db.upsertArtist(
                    artistId = artistId,
                    name = resolvedName,
                    localCoverPath = existingFile.absolutePath,
                    remoteCoverUrl = normalizedInputUrl ?: existingArtist?.remoteCoverUrl
                )
                return existingFile.absolutePath
            }

            val candidates = linkedSetOf<String>()
            if (!normalizedInputUrl.isNullOrBlank()) candidates.add(normalizedInputUrl)
            existingArtist?.remoteCoverUrl
                ?.trim()
                ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                ?.let { if (it.startsWith("http://") || it.startsWith("https://")) it else ApiClient.coverUrl(it) }
                ?.let { candidates.add(it) }
            ApiClient.coverUrl("/covers/artist/$artistId")
                .takeIf { it.isNotBlank() && !it.startsWith("file://") }
                ?.let { candidates.add(it) }

            var downloadedPath: String? = null
            var effectiveRemoteUrl: String? = normalizedInputUrl ?: existingArtist?.remoteCoverUrl

            for (url in candidates) {
                val path = downloadCoverIfNeeded("artist_$artistId", url)
                if (path != null) {
                    downloadedPath = path
                    effectiveRemoteUrl = url
                    break
                }
            }

            if (downloadedPath == null && normalizedInputUrl.isNullOrBlank()) {
                try {
                    val res = ApiClient.apiService.getArtist(artistId)
                    if (res.isSuccessful && res.body() != null) {
                        val obj = res.body()!!
                        val apiName = if (obj.has("name") && !obj.get("name").isJsonNull) obj.get("name").asString else null
                        if (!apiName.isNullOrBlank()) {
                            resolvedName = apiName
                        }
                        val apiCover = if (obj.has("cover_path") && !obj.get("cover_path").isJsonNull) obj.get("cover_path").asString else null
                        val apiUrl = apiCover
                            ?.trim()
                            ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                            ?.let { if (it.startsWith("http://") || it.startsWith("https://")) it else ApiClient.coverUrl(it) }
                        if (!apiUrl.isNullOrBlank()) {
                            val path = downloadCoverIfNeeded("artist_$artistId", apiUrl)
                            if (path != null) {
                                downloadedPath = path
                                effectiveRemoteUrl = apiUrl
                            }
                        }
                    }
                } catch (_: Exception) {
                    // Keep metadata even if cover lookup fails
                }
            }

            db.upsertArtist(
                artistId = artistId,
                name = resolvedName,
                localCoverPath = downloadedPath,
                remoteCoverUrl = effectiveRemoteUrl
            )
            if (downloadedPath != null) {
                _artistAssetsVersion.value = _artistAssetsVersion.value + 1L
            }
            downloadedPath
        } finally {
            inFlightExtrasRegistry.release(dedupKey)
        }
    }

    fun backfillMissingArtistAssetsIfOnline() {
        if (!isBackfillingArtists.compareAndSet(false, true)) return
        scope.launch {
            try {
                val isReachable = !com.nocturnus.app.ui.AppDependencies.isOfflineInitialized ||
                    com.nocturnus.app.ui.AppDependencies.reachabilityMonitor.isServerReachable.value
                if (!isReachable) return@launch

                val downloadedTracks = db.getAllTracks().filter {
                    it.status == OfflineDatabase.STATUS_DOWNLOADED && localAudioUri(it.trackId) != null
                }
                if (downloadedTracks.isEmpty()) return@launch

                val needsBackfill = downloadedTracks.any { tr ->
                    val aid = tr.artistId?.takeIf { it.isNotBlank() }
                    aid == null ||
                        db.getArtist(aid) == null ||
                        localCoverUri(artistId = aid) == null
                }
                if (!needsBackfill) return@launch

                val artistsById = mutableMapOf<String, Pair<String, String?>>()
                val artistsByName = mutableMapOf<String, Triple<String, String, String?>>()
                try {
                    val res = ApiClient.apiService.getArtists(limit = 1000)
                    if (res.isSuccessful && res.body() != null) {
                        val array = res.body()?.getAsJsonArray("artists")
                        array?.forEach { el ->
                            if (el.isJsonObject) {
                                val obj = el.asJsonObject
                                val id = if (obj.has("id") && !obj.get("id").isJsonNull) obj.get("id").asString else ""
                                val name = if (obj.has("name") && !obj.get("name").isJsonNull) obj.get("name").asString else ""
                                val cover = if (obj.has("cover_path") && !obj.get("cover_path").isJsonNull) obj.get("cover_path").asString else null
                                if (id.isNotBlank()) {
                                    artistsById[id] = name to cover
                                    if (name.isNotBlank()) {
                                        artistsByName[name.trim().lowercase()] = Triple(id, name, cover)
                                    }
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                    return@launch
                }

                var updatedAny = false
                val resolvedArtistIds = linkedMapOf<String, Pair<String, String?>>()

                for (tr in downloadedTracks) {
                    var aid = tr.artistId?.takeIf { it.isNotBlank() }
                    var aname = tr.artistName
                    var acover: String? = null

                    if (aid == null && !aname.isNullOrBlank()) {
                        val match = artistsByName[aname.trim().lowercase()]
                        if (match != null) {
                            aid = match.first
                            aname = match.second
                            acover = match.third
                            db.updateTrackArtist(tr.trackId, aid, aname)
                            tr.albumId?.takeIf { it.isNotBlank() }?.let { albId ->
                                db.updateCollectionArtist(OfflineTargetType.ALBUM.name, albId, aid, aname)
                            }
                            updatedAny = true
                        }
                    } else if (aid != null) {
                        val info = artistsById[aid]
                        if (info != null) {
                            aname = info.first.ifBlank { aname ?: "Desconhecido" }
                            acover = info.second
                        }
                    }

                    if (aid != null) {
                        resolvedArtistIds.putIfAbsent(aid, (aname ?: "Desconhecido") to acover)
                    }
                }

                for ((aid, info) in resolvedArtistIds) {
                    val hasCover = localCoverUri(artistId = aid) != null
                    val hasRecord = db.getArtist(aid) != null
                    if (!hasCover || !hasRecord) {
                        val savedPath = ensureArtistSaved(aid, info.first, info.second)
                        if (savedPath != null || !hasRecord) {
                            updatedAny = true
                        }
                    }
                }

                if (updatedAny) {
                    _artistAssetsVersion.value = _artistAssetsVersion.value + 1L
                    bumpStructuralState()
                }
            } finally {
                isBackfillingArtists.set(false)
            }
        }
    }

    private fun ensureTrackCover(track: Track): String? {
        val albumId = track.album?.id?.takeIf { it.isNotBlank() }
        val coverKey = if (albumId != null) "album_$albumId" else "track_${track.id}"
        val remoteUrl = track.coverPath?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
            ?: ApiClient.coverUrl(trackId = track.id, albumId = albumId)
        return downloadCoverIfNeeded(coverKey, remoteUrl)
    }

    private fun isValidImageFile(file: File): Boolean {
        if (!file.exists() || file.length() < 4L) return false
        return try {
            val header = ByteArray(12)
            val read = file.inputStream().use { it.read(header) }
            if (read < 4) return false
            val isJpeg = (header[0].toInt() and 0xFF) == 0xFF && (header[1].toInt() and 0xFF) == 0xD8
            val isPng = (header[0].toInt() and 0xFF) == 0x89 &&
                header[1].toInt() == 0x50 &&
                header[2].toInt() == 0x4E &&
                header[3].toInt() == 0x47
            val isGif = header[0].toInt() == 0x47 && header[1].toInt() == 0x49 && header[2].toInt() == 0x46
            val isWebp = read >= 12 &&
                header[0].toInt() == 0x52 && header[1].toInt() == 0x49 &&
                header[2].toInt() == 0x46 && header[3].toInt() == 0x46
            isJpeg || isPng || isGif || isWebp
        } catch (_: Exception) {
            false
        }
    }

    private fun downloadCoverIfNeeded(coverKey: String, remoteUrl: String): String? {
        val destFile = File(coversDir, "$coverKey.img")
        if (destFile.exists() && destFile.length() > 0L) {
            return destFile.absolutePath
        }
        if (remoteUrl.isBlank() || remoteUrl.startsWith("file://")) return null

        val dedupKey = "cover:$coverKey"
        if (!inFlightExtrasRegistry.tryAcquire(dedupKey)) {
            return if (destFile.exists() && destFile.length() > 0L) destFile.absolutePath else null
        }

        val tmpFile = File(coversDir, "$coverKey.${coverTmpSeq.incrementAndGet()}.tmp")
        return try {
            val req = Request.Builder().url(remoteUrl).get().build()
            var contentType = ""
            ApiClient.extrasOkHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                contentType = (resp.header("Content-Type") ?: "").lowercase()
                if (contentType.contains("text/html") || contentType.contains("application/json")) {
                    return null
                }
                val body = resp.body ?: return null
                body.byteStream().use { input ->
                    BufferedOutputStream(FileOutputStream(tmpFile), 32 * 1024).use { output ->
                        input.copyTo(output)
                        output.flush()
                    }
                }
            }
            val validContentType = contentType.startsWith("image/") || isValidImageFile(tmpFile)
            if (tmpFile.exists() && tmpFile.length() > 0L && validContentType) {
                if (destFile.exists()) destFile.delete()
                if (tmpFile.renameTo(destFile)) destFile.absolutePath else null
            } else {
                tmpFile.delete()
                null
            }
        } catch (_: Exception) {
            tmpFile.delete()
            null
        } finally {
            tmpFile.delete()
            inFlightExtrasRegistry.release(dedupKey)
        }
    }

    private fun ensureTrackLyrics(trackId: String): String? {
        val destFile = File(lyricsDir, "$trackId.json")
        if (destFile.exists() && destFile.length() > 0L) {
            return destFile.absolutePath
        }
        val dedupKey = "lyrics:$trackId"
        if (!inFlightExtrasRegistry.tryAcquire(dedupKey)) {
            return if (destFile.exists() && destFile.length() > 0L) destFile.absolutePath else null
        }
        return try {
            val req = Request.Builder()
                .url("${ApiClient.cleanBaseUrl()}/api/tracks/$trackId/lyrics")
                .get()
                .build()
            ApiClient.extrasOkHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val rawBody = resp.body?.string() ?: return null
                val obj = JsonParser.parseString(rawBody).takeIf { it.isJsonObject }?.asJsonObject
                    ?: return null
                val lyrics = if (obj.has("lyrics") && !obj.get("lyrics").isJsonNull) obj.get("lyrics").asString else null
                val synced = when {
                    obj.has("lyricsSynced") && !obj.get("lyricsSynced").isJsonNull -> obj.get("lyricsSynced").asBoolean
                    obj.has("lyrics_synced") && !obj.get("lyrics_synced").isJsonNull -> obj.get("lyrics_synced").asBoolean
                    else -> null
                }
                if (!lyrics.isNullOrBlank()) {
                    val payload = LyricsResponse(lyrics = lyrics, lyricsSynced = synced)
                    destFile.writeText(gson.toJson(payload), Charsets.UTF_8)
                    return destFile.absolutePath
                }
            }
            null
        } catch (_: Exception) {
            // Failure fetching lyrics must never abort audio download
            null
        } finally {
            inFlightExtrasRegistry.release(dedupKey)
        }
    }

    private fun runGarbageCollection() {
        val remainingDownloads = db.getAllProfileDownloads()
        val referencedCollections = mutableSetOf<Pair<String, String>>()
        val referencedTracks = mutableSetOf<String>()

        for (pd in remainingDownloads) {
            if (pd.targetType == OfflineTargetType.TRACK.name) {
                referencedTracks.add(pd.targetId)
            } else {
                referencedCollections.add(pd.targetType to pd.targetId)
                referencedTracks.addAll(db.getCollectionTrackIds(pd.targetType, pd.targetId))
            }
        }

        val allTracks = db.getAllTracks()
        val referencedParentAlbumIds = mutableSetOf<String>()
        for (tr in allTracks) {
            if (
                referencedTracks.contains(tr.trackId) &&
                (localAudioUri(tr.trackId) != null ||
                    tr.status == OfflineDatabase.STATUS_QUEUED ||
                    tr.status == OfflineDatabase.STATUS_DOWNLOADING)
            ) {
                tr.albumId?.takeIf { it.isNotBlank() }?.let { referencedParentAlbumIds.add(it) }
            }
        }
        val parentAlbumMetadataTrackIds = mutableSetOf<String>()
        for (albumId in referencedParentAlbumIds) {
            referencedCollections.add(OfflineTargetType.ALBUM.name to albumId)
            parentAlbumMetadataTrackIds.addAll(
                db.getCollectionTrackIds(OfflineTargetType.ALBUM.name, albumId)
            )
        }

        // Remove unreferenced non-local-only collections
        val referencedCovers = mutableSetOf<String>()
        for (col in db.getAllCollections()) {
            val key = col.collectionType to col.collectionId
            if (!referencedCollections.contains(key) && !col.isLocalOnly) {
                db.deleteCollection(col.collectionType, col.collectionId)
            } else {
                col.localCoverPath?.let { referencedCovers.add(it) }
            }
        }

        // Remove unreferenced tracks & their files
        val referencedArtistIds = mutableSetOf<String>()
        for (tr in allTracks) {
            if (referencedTracks.contains(tr.trackId)) {
                tr.localCoverPath?.let { referencedCovers.add(it) }
                if (localAudioUri(tr.trackId) != null) {
                    tr.artistId?.takeIf { it.isNotBlank() }?.let { referencedArtistIds.add(it) }
                }
            }
        }

        for (col in db.getAllCollections()) {
            val hasDownloadedAudio = db.getCollectionTrackIds(col.collectionType, col.collectionId)
                .any { localAudioUri(it) != null }
            if (hasDownloadedAudio) {
                col.artistId?.takeIf { it.isNotBlank() }?.let { referencedArtistIds.add(it) }
            }
        }

        for (aid in referencedArtistIds) {
            referencedCovers.add(File(coversDir, "artist_$aid.img").absolutePath)
            db.getArtist(aid)?.localCoverPath?.let { referencedCovers.add(it) }
        }

        for (artist in db.getAllArtists()) {
            if (!referencedArtistIds.contains(artist.artistId)) {
                artist.localCoverPath
                    ?.takeIf { it.isNotBlank() && !referencedCovers.contains(it) }
                    ?.let { File(it).delete() }
                db.deleteArtist(artist.artistId)
            }
        }

        val favoriteCachedTrackIds = db.getAllFavoriteTrackIds()
        for (tr in allTracks) {
            if (!referencedTracks.contains(tr.trackId)) {
                tr.localAudioPath?.let { File(it).delete() }
                tr.localLyricsPath?.let { File(it).delete() }
                val cover = tr.localCoverPath
                val coverDeleted = !cover.isNullOrBlank() && !referencedCovers.contains(cover)
                if (coverDeleted) {
                    File(cover!!).delete()
                }
                if (
                    favoriteCachedTrackIds.contains(tr.trackId) ||
                    parentAlbumMetadataTrackIds.contains(tr.trackId)
                ) {
                    db.upsertTrack(
                        tr.copy(
                            status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                            localAudioPath = null,
                            localCoverPath = if (coverDeleted) null else tr.localCoverPath,
                            localLyricsPath = null,
                            downloadedAt = null
                        )
                    )
                } else {
                    db.deleteTrackRecord(tr.trackId)
                }
            }
        }

        // Cleanup orphaned cover files
        coversDir.listFiles()?.forEach { file ->
            if (file.isFile && !referencedCovers.contains(file.absolutePath)) {
                file.delete()
            }
        }
    }
}
