package com.nocturnus.app.data.offline

import android.content.Context
import android.net.Uri
import com.google.gson.Gson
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
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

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
        val currentProgress: Float
    ) : OfflineTargetState()
    object Downloaded : OfflineTargetState()
    data class Partial(
        val downloadedCount: Int,
        val totalCount: Int
    ) : OfflineTargetState()
    object Failed : OfflineTargetState()
}

private data class DownloadJobItem(
    val targetKey: String,
    val track: Track
)

class OfflineDownloadManager(
    context: Context,
    private val db: OfflineDatabase
) {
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

    private val stateVersion = MutableStateFlow(0L)
    private val _artistAssetsVersion = MutableStateFlow(0L)
    val artistAssetsVersion: StateFlow<Long> = _artistAssetsVersion.asStateFlow()
    private val isBackfillingArtists = AtomicBoolean(false)
    private val activeTargetKeys = ConcurrentHashMap.newKeySet<String>()
    private val cancelledTargetKeys = ConcurrentHashMap.newKeySet<String>()
    private val targetTrackMap = ConcurrentHashMap<String, List<String>>()
    private val currentTrackIdFlow = MutableStateFlow<String?>(null)
    val activeTrackId: StateFlow<String?> = currentTrackIdFlow.asStateFlow()
    private val currentTrackProgress = MutableStateFlow(0f)
    val activeTrackProgress: StateFlow<Float> = currentTrackProgress.asStateFlow()

    private val jobChannel = Channel<DownloadJobItem>(Channel.UNLIMITED)

    init {
        refreshDownloadedTrackIds()
        startWorker()
    }

    private fun bumpState() {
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
        stateVersion.value = stateVersion.value + 1L
    }

    private fun targetKey(userId: String, targetType: OfflineTargetType, targetId: String): String =
        "$userId:${targetType.name}:$targetId"

    private fun refreshDownloadedTrackIds() {
        _downloadedTrackIds.value = db.getDownloadedTrackIds()
        _inProgressTrackIds.value = db.getInProgressTrackIds()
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
            val localCoverPath = if (coverKey != null && !collectionMeta.remoteCoverUrl.isNullOrBlank()) {
                downloadCoverIfNeeded(coverKey, collectionMeta.remoteCoverUrl)
            } else null

            val artistId = collectionMeta.artistId?.takeIf { it.isNotBlank() }
            if (artistId != null) {
                ensureArtistSaved(artistId, collectionMeta.artistName, collectionMeta.artistCoverUrl)
            }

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
                    localCoverPath = localCoverPath,
                    remoteCoverUrl = collectionMeta.remoteCoverUrl,
                    isLocalOnly = false,
                    updatedAt = now
                )
            )
            db.replaceCollectionTracks(targetType.name, targetId, tracks.map { it.id })
            db.addProfileDownload(userId, targetType.name, targetId, now)

            tracks.forEach { track ->
                val alreadyOnDisk = localAudioUri(track.id) != null
                db.upsertTrackMetadataOnly(
                    track = track,
                    defaultStatus = if (alreadyOnDisk) OfflineDatabase.STATUS_DOWNLOADED else OfflineDatabase.STATUS_QUEUED
                )
                if (!alreadyOnDisk) {
                    db.updateTrackStatus(track.id, OfflineDatabase.STATUS_QUEUED)
                    jobChannel.trySend(DownloadJobItem(targetKey = key, track = track))
                } else {
                    // Ensure cover & lyrics exist even if audio was already downloaded by another profile
                    ensureTrackExtras(track)
                }
            }

            if (tracks.all { localAudioUri(it.id) != null }) {
                activeTargetKeys.remove(key)
            }
            refreshDownloadedTrackIds()
            bumpState()

            if (targetType == OfflineTargetType.ARTIST_FAVORITES || targetType == OfflineTargetType.FAVORITES) {
                hydrateParentAlbumsMetadata(
                    userId = userId,
                    targetType = targetType,
                    targetId = targetId,
                    key = key,
                    tracks = tracks,
                    now = now,
                )
                bumpState()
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
            tracks.forEach { t ->
                val status = if (localAudioUri(t.id) != null) {
                    OfflineDatabase.STATUS_DOWNLOADED
                } else {
                    OfflineDatabase.STATUS_NOT_DOWNLOADED
                }
                db.upsertTrackMetadataOnly(track = t, defaultStatus = status)
            }
            bumpState()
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

            fullAlbumTracks.forEach { t ->
                val status = if (localAudioUri(t.id) != null) {
                    OfflineDatabase.STATUS_DOWNLOADED
                } else {
                    OfflineDatabase.STATUS_NOT_DOWNLOADED
                }
                db.upsertTrackMetadataOnly(track = t, defaultStatus = status)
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
            if (albumId != null) {
                val albumTitle = track.album.title.ifBlank { track.title }
                val remoteAlbumCover = track.album.coverPath?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                    ?.let { ApiClient.coverUrl(it, albumId = albumId) }
                    ?: ApiClient.coverUrl(albumId = albumId)
                val localAlbumCover = downloadCoverIfNeeded("album_$albumId", remoteAlbumCover)
                val effectiveArtistId = track.artist?.id?.takeIf { it.isNotBlank() }
                    ?: track.album?.artist?.id?.takeIf { it.isNotBlank() }
                val effectiveArtistCover = track.artist?.coverPath ?: track.album?.artist?.coverPath
                if (effectiveArtistId != null) {
                    ensureArtistSaved(effectiveArtistId, track.displayArtist, effectiveArtistCover)
                }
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
                        localCoverPath = localAlbumCover,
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
                fullAlbumTracks.forEach { t ->
                    val status = if (localAudioUri(t.id) != null) {
                        OfflineDatabase.STATUS_DOWNLOADED
                    } else {
                        OfflineDatabase.STATUS_NOT_DOWNLOADED
                    }
                    db.upsertTrackMetadataOnly(track = t, defaultStatus = status)
                }
            } else {
                val effectiveArtistId = track.artist?.id?.takeIf { it.isNotBlank() }
                    ?: track.album?.artist?.id?.takeIf { it.isNotBlank() }
                val effectiveArtistCover = track.artist?.coverPath ?: track.album?.artist?.coverPath
                if (effectiveArtistId != null) {
                    ensureArtistSaved(effectiveArtistId, track.displayArtist, effectiveArtistCover)
                }
                db.addProfileDownload(userId, OfflineTargetType.TRACK.name, track.id, now)
            }

            val alreadyOnDisk = localAudioUri(track.id) != null
            db.upsertTrackMetadataOnly(
                track = track,
                defaultStatus = if (alreadyOnDisk) OfflineDatabase.STATUS_DOWNLOADED else OfflineDatabase.STATUS_QUEUED
            )

            if (!alreadyOnDisk) {
                db.updateTrackStatus(track.id, OfflineDatabase.STATUS_QUEUED)
                jobChannel.trySend(DownloadJobItem(targetKey = key, track = track))
            } else {
                ensureTrackExtras(track)
                activeTargetKeys.remove(key)
            }
            refreshDownloadedTrackIds()
            bumpState()
        }
    }

    fun removeSingleTrackDownload(userId: String, trackId: String) {
        val key = targetKey(userId, OfflineTargetType.TRACK, trackId)
        cancelledTargetKeys.add(key)
        activeTargetKeys.remove(key)
        targetTrackMap.remove(key)

        scope.launch {
            val existingTrack = db.getTrack(trackId)
            db.removeProfileDownload(userId, OfflineTargetType.TRACK.name, trackId)
            val audioFile = File(audioDir, "$trackId.audio")
            if (audioFile.exists()) audioFile.delete()
            val tmpFile = File(audioDir, "$trackId.tmp")
            if (tmpFile.exists()) tmpFile.delete()
            db.updateTrackStatus(
                trackId = trackId,
                status = OfflineDatabase.STATUS_NOT_DOWNLOADED,
                localAudioPath = null,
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
            bumpState()
        }
    }

    fun cancelCollectionDownload(userId: String, targetType: OfflineTargetType, targetId: String) {
        val key = targetKey(userId, targetType, targetId)
        cancelledTargetKeys.add(key)
        activeTargetKeys.remove(key)
        bumpState()
    }

    fun removeDownload(userId: String, targetType: OfflineTargetType, targetId: String) {
        val key = targetKey(userId, targetType, targetId)
        cancelledTargetKeys.add(key)
        activeTargetKeys.remove(key)
        targetTrackMap.remove(key)

        scope.launch {
            db.removeProfileDownload(userId, targetType.name, targetId)
            runGarbageCollection()
            refreshDownloadedTrackIds()
            bumpState()
        }
    }

    fun observeTargetState(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String
    ): Flow<OfflineTargetState> {
        val key = targetKey(userId, targetType, targetId)
        return stateVersion.map {
            computeTargetState(userId, targetType, targetId, key)
        }
    }

    private fun computeTargetState(
        userId: String,
        targetType: OfflineTargetType,
        targetId: String,
        key: String
    ): OfflineTargetState {
        if (targetType == OfflineTargetType.TRACK) {
            val rec = db.getTrack(targetId)
            return when {
                localAudioUri(targetId) != null -> OfflineTargetState.Downloaded
                rec?.status == OfflineDatabase.STATUS_DOWNLOADING -> OfflineTargetState.Downloading(
                    completed = 0,
                    total = 1,
                    currentProgress = if (currentTrackIdFlow.value == targetId) currentTrackProgress.value else 0f
                )
                rec?.status == OfflineDatabase.STATUS_QUEUED -> OfflineTargetState.Queued
                else -> OfflineTargetState.NotDownloaded
            }
        }
        if (!db.hasProfileDownload(userId, targetType.name, targetId)) {
            return OfflineTargetState.NotDownloaded
        }
        val trackIds = when (targetType) {
            OfflineTargetType.TRACK -> listOf(targetId)
            else -> db.getCollectionTrackIds(targetType.name, targetId)
                .ifEmpty { targetTrackMap[key].orEmpty() }
        }
        if (trackIds.isEmpty()) {
            if (targetType == OfflineTargetType.ARTIST_FAVORITES && !activeTargetKeys.contains(key)) {
                return OfflineTargetState.NotDownloaded
            }
            return if (activeTargetKeys.contains(key)) OfflineTargetState.Queued else OfflineTargetState.Downloaded
        }

        val records = db.getTracksByIds(trackIds).associateBy { it.trackId }
        val total = trackIds.size
        var downloaded = 0
        var downloading = 0
        var queued = 0
        var failed = 0

        for (tid in trackIds) {
            val rec = records[tid]
            when {
                localAudioUri(tid) != null -> downloaded++
                rec?.status == OfflineDatabase.STATUS_DOWNLOADING -> downloading++
                rec?.status == OfflineDatabase.STATUS_QUEUED -> queued++
                rec?.status == OfflineDatabase.STATUS_FAILED -> failed++
            }
        }

        return when {
            downloaded == total -> OfflineTargetState.Downloaded
            downloading > 0 || (activeTargetKeys.contains(key) && queued > 0) -> {
                val activeTid = currentTrackIdFlow.value
                val prog = if (activeTid != null && trackIds.contains(activeTid)) currentTrackProgress.value else 0f
                OfflineTargetState.Downloading(
                    completed = downloaded,
                    total = total,
                    currentProgress = prog
                )
            }
            queued > 0 -> OfflineTargetState.Queued
            downloaded > 0 -> OfflineTargetState.Partial(downloadedCount = downloaded, totalCount = total)
            failed > 0 -> OfflineTargetState.Failed
            else -> OfflineTargetState.NotDownloaded
        }
    }

    private fun startWorker() {
        scope.launch {
            for (job in jobChannel) {
                if (cancelledTargetKeys.contains(job.targetKey)) {
                    continue
                }
                val track = job.track
                if (localAudioUri(track.id) != null) {
                    ensureTrackExtras(track)
                    finishTargetIfDone(job.targetKey)
                    bumpState()
                    continue
                }

                currentTrackIdFlow.value = track.id
                currentTrackProgress.value = 0f
                db.updateTrackStatus(track.id, OfflineDatabase.STATUS_DOWNLOADING)
                bumpState()

                val success = downloadTrackAudio(track, job.targetKey)
                if (success) {
                    val coverPath = ensureTrackCover(track)
                    val lyricsPath = ensureTrackLyrics(track.id)
                    val effectiveArtistId = track.artist?.id?.takeIf { it.isNotBlank() }
                        ?: track.album?.artist?.id?.takeIf { it.isNotBlank() }
                    val effectiveArtistCover = track.artist?.coverPath ?: track.album?.artist?.coverPath
                    if (effectiveArtistId != null) {
                        ensureArtistSaved(effectiveArtistId, track.displayArtist, effectiveArtistCover)
                    }
                    val audioFile = File(audioDir, "${track.id}.audio")
                    db.updateTrackStatus(
                        trackId = track.id,
                        status = OfflineDatabase.STATUS_DOWNLOADED,
                        localAudioPath = audioFile.absolutePath,
                        localCoverPath = coverPath,
                        localLyricsPath = lyricsPath,
                        fileSize = audioFile.length(),
                        downloadedAt = System.currentTimeMillis() / 1000L
                    )
                    refreshDownloadedTrackIds()
                } else {
                    if (!cancelledTargetKeys.contains(job.targetKey)) {
                        db.updateTrackStatus(track.id, OfflineDatabase.STATUS_FAILED)
                    }
                }

                currentTrackIdFlow.value = null
                currentTrackProgress.value = 0f
                finishTargetIfDone(job.targetKey)
                bumpState()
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

    private fun downloadTrackAudio(track: Track, targetKey: String): Boolean {
        val destFile = File(audioDir, "${track.id}.audio")
        val tmpFile = File(audioDir, "${track.id}.tmp")
        if (tmpFile.exists()) tmpFile.delete()

        return try {
            val req = Request.Builder()
                .url(ApiClient.streamUrl(track.id))
                .get()
                .build()

            ApiClient.okHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return false
                val body = resp.body ?: return false
                val contentLength = body.contentLength()
                var bytesReadTotal = 0L
                val buffer = ByteArray(16 * 1024)
                var lastProgressEmit = 0L

                body.byteStream().use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        while (true) {
                            if (cancelledTargetKeys.contains(targetKey)) {
                                tmpFile.delete()
                                return false
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            bytesReadTotal += read
                            if (contentLength > 0L) {
                                val now = System.currentTimeMillis()
                                if (now - lastProgressEmit >= 250L) {
                                    currentTrackProgress.value =
                                        (bytesReadTotal.toFloat() / contentLength.toFloat()).coerceIn(0f, 1f)
                                    bumpState()
                                    lastProgressEmit = now
                                }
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
            val existing = db.getTrack(track.id)
            if (existing != null) {
                db.updateTrackStatus(
                    trackId = track.id,
                    status = existing.status,
                    localCoverPath = coverPath ?: existing.localCoverPath,
                    localLyricsPath = lyricsPath ?: existing.localLyricsPath
                )
            }
        }
    }

    private suspend fun ensureArtistSaved(
        artistId: String?,
        artistName: String?,
        remoteArtistCoverUrl: String?
    ): String? {
        if (artistId.isNullOrBlank()) return null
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
        return downloadedPath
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
                    bumpState()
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

        val tmpFile = File(coversDir, "$coverKey.tmp")
        return try {
            val req = Request.Builder().url(remoteUrl).get().build()
            var contentType = ""
            ApiClient.okHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                contentType = (resp.header("Content-Type") ?: "").lowercase()
                if (contentType.contains("text/html") || contentType.contains("application/json")) {
                    return null
                }
                val body = resp.body ?: return null
                body.byteStream().use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        input.copyTo(output)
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
        }
    }

    private suspend fun ensureTrackLyrics(trackId: String): String? {
        val destFile = File(lyricsDir, "$trackId.json")
        if (destFile.exists() && destFile.length() > 0L) {
            return destFile.absolutePath
        }
        return try {
            val res = ApiClient.apiService.getLyrics(trackId)
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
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
