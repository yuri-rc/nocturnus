package com.nocturnus.app.player

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.AlbumRef
import com.nocturnus.app.data.model.ArtistRef
import com.nocturnus.app.data.model.LyricsResponse
import com.nocturnus.app.data.model.ParsedLyricLine
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.model.WsPlaybackState
import com.nocturnus.app.data.model.WsTrackState
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.ws.NocturnusWsClient
import com.nocturnus.app.service.PlaybackService
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

data class PlaybackSource(
    val type: String,
    val id: String,
)

class PlaybackManager private constructor(
    private val context: Context,
    val repository: NocturnusRepository = AppDependencies.repository,
    val wsClient: NocturnusWsClient = AppDependencies.wsClient,
) {
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private var controllerFuture: ListenableFuture<MediaController>? = null
    var controller: MediaController? = null
        private set

    private val _currentTrack = MutableStateFlow<Track?>(null)
    val currentTrack = _currentTrack.asStateFlow()

    private val _isPlaying = MutableStateFlow(false)
    val isPlaying = _isPlaying.asStateFlow()

    private val _playbackPosition = MutableStateFlow(0L)
    val playbackPosition = _playbackPosition.asStateFlow()

    private val _duration = MutableStateFlow(0L)
    val duration = _duration.asStateFlow()

    private val _isBuffering = MutableStateFlow(false)
    val isBuffering = _isBuffering.asStateFlow()

    private val _queue = MutableStateFlow<List<Track>>(emptyList())
    val queue = _queue.asStateFlow()

    private val _currentIndex = MutableStateFlow(0)
    val currentIndex = _currentIndex.asStateFlow()

    private val _shuffleEnabled = MutableStateFlow(false)
    val shuffleEnabled = _shuffleEnabled.asStateFlow()

    private val _repeatMode = MutableStateFlow(Player.REPEAT_MODE_OFF)
    val repeatMode = _repeatMode.asStateFlow()

    private val _isLiked = MutableStateFlow(false)
    val isLiked = _isLiked.asStateFlow()

    private val _lyrics = MutableStateFlow<LyricsResponse?>(null)
    val lyrics = _lyrics.asStateFlow()

    private val _parsedLyrics = MutableStateFlow<List<ParsedLyricLine>>(emptyList())
    val parsedLyrics = _parsedLyrics.asStateFlow()

    private val _currentLyricIndex = MutableStateFlow(-1)
    val currentLyricIndex = _currentLyricIndex.asStateFlow()

    private val _isFetchingLyrics = MutableStateFlow(false)
    val isFetchingLyrics = _isFetchingLyrics.asStateFlow()

    private val _recentlyPlayed = MutableStateFlow<List<Track>>(emptyList())
    val recentlyPlayed = _recentlyPlayed.asStateFlow()

    private val _likedTrackIds = MutableStateFlow<Set<String>>(emptySet())
    val likedTrackIds = _likedTrackIds.asStateFlow()

    private val _playbackSource = MutableStateFlow<PlaybackSource?>(null)
    val playbackSource: StateFlow<PlaybackSource?> = _playbackSource.asStateFlow()

    val isController: Boolean
        get() = wsClient.sessionId.value != null && wsClient.role.value == "controller"

    val isControllerState: StateFlow<Boolean> = combine(
        wsClient.sessionId,
        wsClient.role,
    ) { sessionId, role ->
        sessionId != null && role == "controller"
    }.stateIn(scope, SharingStarted.Eagerly, false)

    val canPrev: StateFlow<Boolean> = combine(
        _currentTrack,
        isControllerState,
        _currentIndex,
        _repeatMode,
        _playbackPosition,
        wsClient.remotePlaybackState,
    ) { args ->
        val track = args[0] as Track?
        val isCtrl = args[1] as Boolean
        val idx = args[2] as Int
        val repeat = args[3] as Int
        val pos = args[4] as Long
        val remote = args[5] as WsPlaybackState?
        if (track == null) {
            false
        } else if (isCtrl) {
            val remoteIdx = remote?.queue?.indexOf(track.id) ?: -1
            remoteIdx > 0 || pos > 3000L
        } else {
            idx > 0 || repeat == Player.REPEAT_MODE_ALL || pos > 3000L
        }
    }.stateIn(scope, SharingStarted.Eagerly, false)

    val canNext: StateFlow<Boolean> = combine(
        _queue,
        isControllerState,
        _currentIndex,
        _shuffleEnabled,
        _repeatMode,
        _currentTrack,
        wsClient.remotePlaybackState,
    ) { args ->
        @Suppress("UNCHECKED_CAST")
        val q = args[0] as List<Track>
        val isCtrl = args[1] as Boolean
        val idx = args[2] as Int
        val shuffle = args[3] as Boolean
        val repeat = args[4] as Int
        val track = args[5] as Track?
        val remote = args[6] as WsPlaybackState?
        if (isCtrl && q.isEmpty() && remote != null) {
            val rQueue = remote.queue
            val rIdx = track?.id?.let { rQueue.indexOf(it) } ?: -1
            rQueue.size > 1 && (shuffle || repeat == Player.REPEAT_MODE_ALL || (rIdx in 0 until rQueue.lastIndex))
        } else {
            q.size > 1 && (shuffle || repeat == Player.REPEAT_MODE_ALL || idx < q.lastIndex)
        }
    }.stateIn(scope, SharingStarted.Eagerly, false)

    private var lastBroadcastAtMs: Long = 0L
    @Volatile
    private var suppressBroadcastUntilMs: Long = 0L
    private val trackMetadataCache = ConcurrentHashMap<String, Track>()
    private val inFlightTrackIds = ConcurrentHashMap.newKeySet<String>()

    @Volatile private var activePlayTrackId: String? = null
    @Volatile private var activePlayDurationMs: Long = 0L
    @Volatile private var activePlayAccumulatedMs: Long = 0L
    @Volatile private var activePlayClientEventId: String? = null
    @Volatile private var activePlayInstanceId: String? = null
    @Volatile private var activePlaySourceType: String? = null
    @Volatile private var activePlaySentInitial: Boolean = false
    @Volatile private var activePlaySentFinal: Boolean = false

    private fun resetAndStartActivePlay(
        track: Track,
        sourceType: String? = _playbackSource.value?.type
    ) {
        flushActivePlay(final = true)
        activePlayTrackId = track.id
        activePlayDurationMs = ((track.duration ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L)
        activePlayAccumulatedMs = 0L
        activePlayClientEventId = java.util.UUID.randomUUID().toString()
        activePlayInstanceId = wsClient.playInstanceId.value
        activePlaySourceType = sourceType
        activePlaySentInitial = false
        activePlaySentFinal = false
    }

    private fun flushActivePlay(final: Boolean) {
        val tid = activePlayTrackId ?: return
        val durMs = activePlayDurationMs
        val accMs = activePlayAccumulatedMs
        val clientId = activePlayClientEventId
        val instanceId = activePlayInstanceId ?: wsClient.playInstanceId.value
        val srcType = activePlaySourceType

        val listenedSec = (accMs / 1000L).toInt()
        val minThresholdSec = if (durMs > 0L) minOf(30, ((durMs / 1000.0) * 0.5).toInt()) else 30
        if (listenedSec < minThresholdSec) return
        if (final && activePlaySentFinal) return
        if (!final && activePlaySentInitial) return

        if (final) {
            activePlaySentFinal = true
        } else {
            activePlaySentInitial = true
        }

        val completed = durMs > 0L && accMs >= (durMs * 0.85)
        val devId = wsClient.deviceId.value
        val playedAt = System.currentTimeMillis() / 1000L
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            repository.recordPlay(
                trackId = tid,
                listenedSeconds = listenedSec,
                completed = completed,
                sourceType = srcType,
                deviceId = devId,
                playInstanceId = instanceId,
                clientEventId = clientId,
                playedAt = playedAt,
            )
        }
    }

    private fun isStubTrack(t: Track?): Boolean =
        t == null || t.title.isBlank() || t.title == "Faixa" || t.artist?.name.isNullOrBlank()

    private fun updateTrackInQueue(track: Track) {
        val current = _queue.value
        if (current.any { it.id == track.id }) {
            _queue.value = current.map { if (it.id == track.id) track else it }
        }
    }

    private fun hydrateQueueBatch(ids: List<String>) {
        val toFetch = ids.filter { it.isNotBlank() && inFlightTrackIds.add(it) }
        if (toFetch.isEmpty()) return
        scope.launch(Dispatchers.IO) {
            try {
                val fetched = repository.getTracksBatch(toFetch)
                if (fetched.isNotEmpty()) {
                    val fetchedMap = fetched.associateBy { it.id }
                    fetchedMap.forEach { (id, track) ->
                        trackMetadataCache[id] = track
                    }
                    withContext(Dispatchers.Main) {
                        _queue.value = _queue.value.map { existing ->
                            fetchedMap[existing.id] ?: existing
                        }
                        val curr = _currentTrack.value
                        if (curr != null) {
                            fetchedMap[curr.id]?.let { full ->
                                _currentTrack.value = full
                                val dur = full.duration ?: 0.0
                                if (dur > 0.0) _duration.value = (dur * 1000.0).toLong()
                            }
                        }
                    }
                }
            } finally {
                toFetch.forEach { inFlightTrackIds.remove(it) }
            }
        }
    }

    private fun setExoPlayerQueueWindow(
        ctrl: MediaController,
        queue: List<Track>,
        targetIndex: Int,
        initialSeekMs: Long = 0L,
    ) {
        if (queue.isEmpty() || targetIndex !in queue.indices) return
        val window: List<Track>
        val startIndexInWindow: Int
        if (queue.size <= 50) {
            window = queue
            startIndexInWindow = targetIndex
        } else {
            val start = (targetIndex - 10).coerceAtLeast(0)
            val end = (targetIndex + 30).coerceAtMost(queue.size)
            window = queue.subList(start, end)
            startIndexInWindow = targetIndex - start
        }
        ctrl.setMediaItems(
            window.map { buildMediaItem(it) },
            startIndexInWindow,
            initialSeekMs.coerceAtLeast(0L),
        )
        ctrl.prepare()
        ctrl.play()
    }

    init {
        initializeController()
        startPositionPolling()
        listenToWsEvents()
        observeCurrentTrackForRecent()
        refreshLikedTracks()
    }

    private fun observeCurrentTrackForRecent() {
        scope.launch {
            _currentTrack.collect { track ->
                if (track == null) return@collect
                val prev = _recentlyPlayed.value
                if (prev.firstOrNull()?.id == track.id) {
                    if (isStubTrack(prev.first()) && !isStubTrack(track)) {
                        _recentlyPlayed.value = listOf(track) + prev.drop(1)
                    }
                } else {
                    _recentlyPlayed.value = (listOf(track) + prev.filter { it.id != track.id }).take(50)
                }
            }
        }
    }

    private fun initializeController() {
        val sessionToken = SessionToken(
            context,
            ComponentName(context, PlaybackService::class.java),
        )
        controllerFuture = MediaController.Builder(context, sessionToken).buildAsync()
        controllerFuture?.addListener({
            controller = controllerFuture?.get()
            setupControllerListener()
        }, MoreExecutors.directExecutor())
    }

    private fun setupControllerListener() {
        val ctrl = controller ?: return
        ctrl.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isController) return
                _isPlaying.value = isPlaying
                broadcastStateToWs()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (isController) return
                _isBuffering.value = (playbackState == Player.STATE_BUFFERING)
                if (playbackState == Player.STATE_READY) {
                    val dur = ctrl.duration.coerceAtLeast(0L)
                    if (dur > 0) _duration.value = dur
                } else if (playbackState == Player.STATE_ENDED) {
                    handlePlaybackEnded(ctrl)
                }
            }

            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                if (isController) return
                _isPlaying.value = false
                _isBuffering.value = false
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                if (isController) return
                if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO &&
                    reason != Player.MEDIA_ITEM_TRANSITION_REASON_SEEK
                ) {
                    return
                }
                val mediaId = mediaItem?.mediaId ?: return
                val q = _queue.value
                val idx = q.indexOfFirst { it.id == mediaId }
                if (idx >= 0 && idx != _currentIndex.value) {
                    val targetTrack = q[idx]
                    _currentIndex.value = idx
                    _currentTrack.value = targetTrack
                    _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
                    _playbackPosition.value = 0L
                    _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
                    loadLyricsForTrack(targetTrack.id)
                    val source = _playbackSource.value
                    resetAndStartActivePlay(targetTrack, source?.type)
                    recordPlayback(
                        type = source?.type ?: "track",
                        itemId = source?.id ?: targetTrack.id,
                        trackId = targetTrack.id,
                    )
                    broadcastStateToWs()
                }
            }
        })
    }

    private fun handlePlaybackEnded(ctrl: MediaController) {
        if (isController) return
        val q = _queue.value
        val idx = _currentIndex.value
        when {
            _repeatMode.value == Player.REPEAT_MODE_ONE -> {
                _currentTrack.value?.let { resetAndStartActivePlay(it) }
                ctrl.seekTo(0)
                ctrl.play()
            }
            _shuffleEnabled.value && q.size > 1 -> {
                val candidates = q.indices.filter { it != idx }
                val nextIdx = if (candidates.isNotEmpty()) candidates.random() else (idx + 1) % q.size
                playQueueIndex(nextIdx, fromRemoteCommand = true)
            }
            idx < q.lastIndex -> {
                playQueueIndex(idx + 1, fromRemoteCommand = true)
            }
            _repeatMode.value == Player.REPEAT_MODE_ALL && q.isNotEmpty() -> {
                playQueueIndex(0, fromRemoteCommand = true)
            }
            else -> {
                flushActivePlay(final = true)
                _isPlaying.value = false
                broadcastStateToWs()
            }
        }
    }

    private fun startPositionPolling() {
        scope.launch {
            while (isActive) {
                if (isController) {
                    val remote = wsClient.remotePlaybackState.value
                    if (remote != null) {
                        val remoteTs = remote.timestamp ?: wsClient.serverNowMs()
                        val elapsedMs = (wsClient.serverNowMs() - remoteTs).coerceAtLeast(0L)
                        val rawPosMs = if (remote.isPlaying) {
                            ((remote.currentTime * 1000.0) + elapsedMs).toLong()
                        } else {
                            (remote.currentTime * 1000.0).toLong()
                        }
                        val maxDur = _duration.value
                        val clamped = if (maxDur > 0L) rawPosMs.coerceIn(0L, maxDur) else rawPosMs.coerceAtLeast(0L)
                        _playbackPosition.value = clamped
                        updateActiveLyricIndex(clamped)
                    }
                } else {
                    val ctrl = controller
                    if (ctrl != null) {
                        val pos = ctrl.currentPosition.coerceAtLeast(0L)
                        _playbackPosition.value = pos
                        val dur = ctrl.duration.coerceAtLeast(0L)
                        if (dur > 0) _duration.value = dur
                        updateActiveLyricIndex(pos)
                    }
                }

                val currTrack = _currentTrack.value
                if (currTrack != null && _isPlaying.value && !_isBuffering.value) {
                    if (activePlayTrackId == null) {
                        resetAndStartActivePlay(currTrack)
                    }
                    if (activePlayDurationMs <= 0L && _duration.value > 0L) {
                        activePlayDurationMs = _duration.value
                    }
                    if (activePlayInstanceId == null) {
                        activePlayInstanceId = wsClient.playInstanceId.value
                    }
                    activePlayAccumulatedMs += 250L
                    val minThresholdMs = if (activePlayDurationMs > 0L) {
                        minOf(30_000L, activePlayDurationMs / 2)
                    } else {
                        30_000L
                    }
                    if (!activePlaySentInitial && activePlayAccumulatedMs >= minThresholdMs) {
                        flushActivePlay(final = false)
                    }
                }
                delay(250)
            }
        }
    }

    private fun updateActiveLyricIndex(posMs: Long) {
        val parsed = _parsedLyrics.value
        if (parsed.isEmpty()) return
        var activeIdx = -1
        for (i in parsed.indices) {
            if (parsed[i].timeMs in 0..posMs) {
                activeIdx = i
            } else if (parsed[i].timeMs > posMs) {
                break
            }
        }
        _currentLyricIndex.value = activeIdx
    }

    private fun listenToWsEvents() {
        // SPEC-12A: WebSocket is opt-in (always disconnected on boot)
        var wasController = isControllerState.value
        scope.launch {
            isControllerState.collect { isCtrl ->
                if (isCtrl && !wasController) {
                    controller?.pause()
                    wsClient.remotePlaybackState.value?.let { hydrateFromRemoteState(it) }
                } else if (!isCtrl && wasController) {
                    val track = _currentTrack.value
                    val ctrl = controller
                    if (track != null && ctrl != null) {
                        ctrl.setMediaItem(buildMediaItem(track))
                        ctrl.prepare()
                        val targetPos = _playbackPosition.value
                        if (targetPos > 0L) ctrl.seekTo(targetPos)
                        if (_isPlaying.value) ctrl.play() else ctrl.pause()
                    }
                }
                wasController = isCtrl
            }
        }

        scope.launch {
            wsClient.remotePlaybackState.collect { remoteState ->
                if (remoteState == null || wsClient.sessionId.value == null) return@collect
                val myDeviceId = wsClient.deviceId.value
                if (!remoteState.fromDeviceId.isNullOrEmpty() && remoteState.fromDeviceId == myDeviceId) {
                    return@collect
                }
                if (isControllerState.value) {
                    hydrateFromRemoteState(remoteState)
                } else if (remoteState.isSync) {
                    suppressBroadcastUntilMs = System.currentTimeMillis() + 800L
                    hydrateFromRemoteState(remoteState)
                    val ctrl = controller
                    val q = _queue.value
                    val idx = _currentIndex.value
                    if (ctrl != null && q.isNotEmpty() && idx in q.indices) {
                        setExoPlayerQueueWindow(ctrl, q, idx, _playbackPosition.value)
                        if (!remoteState.isPlaying) {
                            ctrl.pause()
                        }
                    }
                }
            }
        }

        scope.launch {
            wsClient.incomingCommands.collect { (action, payload) ->
                if (isControllerState.value) {
                    handleControllerIncomingCommand(action, payload)
                } else {
                    handleIncomingCommand(action, payload)
                }
            }
        }
    }

    private fun handleControllerIncomingCommand(action: String, payload: Any?) {
        val map = payload as? Map<*, *> ?: return
        when (action) {
            "PLAY" -> {
                val trackId = map["trackId"] as? String ?: return
                val queueIds = (map["queue"] as? List<*>)?.mapNotNull { it as? String }
                if (!queueIds.isNullOrEmpty()) {
                    reorderQueueByIds(queueIds, trackId, broadcast = false)
                }
                val payloadTitle = (map["title"] as? String)?.trim().orEmpty()
                val payloadArtist = (map["artist"] as? String)?.trim().orEmpty()
                val payloadAlbum = (map["album"] as? String)?.trim().orEmpty()
                val payloadDuration = (map["duration"] as? Number)?.toDouble() ?: 0.0
                val payloadCover = map["coverUrl"] as? String

                val isTrackChanged = trackId != _currentTrack.value?.id
                if (isTrackChanged || isStubTrack(_currentTrack.value)) {
                    val existing = _queue.value.find { it.id == trackId && !isStubTrack(it) }
                        ?: trackMetadataCache[trackId]
                    val target = existing ?: Track(
                        id = trackId,
                        title = payloadTitle.ifBlank { "Faixa" },
                        artist = ArtistRef(name = payloadArtist),
                        album = AlbumRef(title = payloadAlbum),
                        duration = payloadDuration,
                        coverPath = ApiClient.coverUrl(payloadCover, trackId = trackId),
                    )
                    _currentTrack.value = target
                    updateTrackInQueue(target)
                    _isLiked.value = _likedTrackIds.value.contains(trackId)
                    val dur = (target.duration ?: 0.0)
                    if (dur > 0.0) _duration.value = (dur * 1000.0).toLong()
                    if (isTrackChanged || _parsedLyrics.value.isEmpty()) {
                        loadLyricsForTrack(trackId)
                    }
                    if (existing == null || isStubTrack(target)) {
                        scope.launch {
                            try {
                                val full = repository.getTrack(trackId)
                                if (full != null) {
                                    trackMetadataCache[full.id] = full
                                    if (_currentTrack.value?.id == trackId) {
                                        _currentTrack.value = full
                                    }
                                    updateTrackInQueue(full)
                                }
                            } catch (_: Exception) {
                            }
                        }
                    }
                }
                val idx = _queue.value.indexOfFirst { it.id == trackId }
                if (idx >= 0) _currentIndex.value = idx
                val currentTimeSec = (map["currentTime"] as? Number)?.toDouble()
                if (currentTimeSec != null) {
                    _playbackPosition.value = (currentTimeSec * 1000.0).toLong().coerceAtLeast(0L)
                }
                _isPlaying.value = true
            }
            "PAUSE" -> {
                _isPlaying.value = false
            }
            "SEEK" -> {
                val currentTimeSec = (map["currentTime"] as? Number)?.toDouble() ?: return
                _playbackPosition.value = (currentTimeSec * 1000.0).toLong().coerceAtLeast(0L)
            }
        }
    }

    private fun hydrateFromRemoteState(remoteState: WsPlaybackState) {
        val ct = remoteState.currentTrack
        if (ct != null && ct.trackId.isNotBlank()) {
            val isNewTrack = ct.trackId != _currentTrack.value?.id
            val shouldUpdateCurrent = isNewTrack || (isStubTrack(_currentTrack.value) && ct.title.isNotBlank())
            if (shouldUpdateCurrent) {
                val cached = trackMetadataCache[ct.trackId]
                val newTrack = cached ?: Track(
                    id = ct.trackId,
                    title = ct.title.ifBlank { "Faixa" },
                    artist = ArtistRef(name = ct.artist),
                    album = AlbumRef(title = ct.album),
                    duration = ct.duration,
                    coverPath = ApiClient.coverUrl(ct.coverUrl, trackId = ct.trackId),
                )
                _currentTrack.value = newTrack
                updateTrackInQueue(newTrack)
                _isLiked.value = _likedTrackIds.value.contains(ct.trackId)
                if (isNewTrack) {
                    resetAndStartActivePlay(newTrack, null)
                    loadLyricsForTrack(ct.trackId)
                }

                if (cached == null) {
                    scope.launch {
                        try {
                            val full = repository.getTrack(ct.trackId)
                            if (full != null) {
                                trackMetadataCache[full.id] = full
                                if (_currentTrack.value?.id == ct.trackId) {
                                    _currentTrack.value = full
                                }
                                updateTrackInQueue(full)
                            }
                        } catch (_: Exception) {
                        }
                    }
                }
            }
            if (ct.duration > 0.0) {
                _duration.value = (ct.duration * 1000.0).toLong()
            }
        } else if (ct == null) {
            flushActivePlay(final = true)
            activePlayTrackId = null
            _currentTrack.value = null
            _duration.value = 0L
        }

        _isPlaying.value = remoteState.isPlaying
        val remoteTs = remoteState.timestamp ?: wsClient.serverNowMs()
        val elapsedMs = (wsClient.serverNowMs() - remoteTs).coerceAtLeast(0L)
        val rawPos = if (remoteState.isPlaying) {
            ((remoteState.currentTime * 1000.0) + elapsedMs).toLong()
        } else {
            (remoteState.currentTime * 1000.0).toLong()
        }
        val maxDur = _duration.value
        _playbackPosition.value = if (maxDur > 0L) rawPos.coerceIn(0L, maxDur) else rawPos.coerceAtLeast(0L)

        if (remoteState.queue.isNotEmpty()) {
            val currentQueueIds = _queue.value.map { it.id }
            if (currentQueueIds != remoteState.queue) {
                val missingIds = mutableListOf<String>()
                val newQueueTracks = remoteState.queue.map { tid ->
                    val existing = _queue.value.find { it.id == tid && !isStubTrack(it) }
                    val resolved = existing ?: trackMetadataCache[tid] ?: if (tid == ct?.trackId && ct.title.isNotBlank()) {
                        Track(
                            id = tid,
                            title = ct.title,
                            artist = ArtistRef(name = ct.artist),
                            album = AlbumRef(title = ct.album),
                            duration = ct.duration,
                            coverPath = ApiClient.coverUrl(ct.coverUrl, trackId = tid),
                        )
                    } else {
                        Track(
                            id = tid,
                            title = "Faixa",
                            coverPath = ApiClient.coverUrl(trackId = tid),
                        )
                    }
                    if (isStubTrack(resolved) && !inFlightTrackIds.contains(tid)) {
                        missingIds.add(tid)
                    }
                    resolved
                }
                _queue.value = newQueueTracks
                if (missingIds.isNotEmpty()) {
                    hydrateQueueBatch(missingIds)
                }
            }
            val activeId = ct?.trackId ?: _currentTrack.value?.id
            val idx = _queue.value.indexOfFirst { it.id == activeId }
            _currentIndex.value = if (idx >= 0) idx else 0
        }
    }

    private fun handleIncomingCommand(action: String, payload: Any?) {
        val map = payload as? Map<*, *>
        val ctrl = controller
        suppressBroadcastUntilMs = System.currentTimeMillis() + 800L
        when (action) {
            "PLAY" -> {
                val trackId = map?.get("trackId") as? String
                val currentTimeSec = (map?.get("currentTime") as? Number)?.toDouble()
                val queueIds = (map?.get("queue") as? List<*>)?.mapNotNull { it as? String }

                if (!queueIds.isNullOrEmpty()) {
                    reorderQueueByIds(queueIds, trackId, broadcast = false)
                }

                if (!trackId.isNullOrBlank() && (trackId != _currentTrack.value?.id || isStubTrack(_currentTrack.value))) {
                    val existing = _queue.value.find { it.id == trackId && !isStubTrack(it) }
                        ?: trackMetadataCache[trackId]
                    val payloadTitle = (map?.get("title") as? String)?.trim().orEmpty()
                    val target = existing ?: Track(
                        id = trackId,
                        title = payloadTitle.ifBlank { "Faixa" },
                        artist = ArtistRef(name = (map?.get("artist") as? String) ?: ""),
                        album = AlbumRef(title = (map?.get("album") as? String) ?: ""),
                        duration = (map?.get("duration") as? Number)?.toDouble() ?: 0.0,
                        coverPath = ApiClient.coverUrl(map?.get("coverUrl") as? String, trackId = trackId),
                    )
                    if (existing == null || isStubTrack(target)) {
                        scope.launch {
                            try {
                                val full = repository.getTrack(trackId)
                                if (full != null) {
                                    trackMetadataCache[full.id] = full
                                    if (_currentTrack.value?.id == trackId) {
                                        _currentTrack.value = full
                                    }
                                    updateTrackInQueue(full)
                                }
                            } catch (_: Exception) {
                            }
                        }
                    }
                    updateTrackInQueue(target)
                    val idx = _queue.value.indexOfFirst { it.id == trackId }
                    if (idx >= 0) {
                        _currentIndex.value = idx
                    } else if (_queue.value.isEmpty()) {
                        _queue.value = listOf(target)
                        _currentIndex.value = 0
                    }
                    _currentTrack.value = target
                    _isLiked.value = _likedTrackIds.value.contains(trackId)
                    loadLyricsForTrack(trackId)
                    if (ctrl != null) {
                        val targetIdx = _queue.value.indexOfFirst { it.id == trackId }.coerceAtLeast(0)
                        val seekMs = if (currentTimeSec != null && currentTimeSec > 0) (currentTimeSec * 1000.0).toLong() else 0L
                        setExoPlayerQueueWindow(ctrl, _queue.value, targetIdx, seekMs)
                    }
                    _isPlaying.value = true
                } else if (ctrl != null) {
                    if (currentTimeSec != null) {
                        val posMs = (currentTimeSec * 1000.0).toLong()
                        if (abs(ctrl.currentPosition - posMs) > 500L) {
                            ctrl.seekTo(posMs)
                        }
                    }
                    ctrl.play()
                    _isPlaying.value = true
                }
            }
            "PAUSE" -> {
                ctrl?.pause()
                _isPlaying.value = false
            }
            "SEEK" -> {
                val targetMs = (((map?.get("currentTime") as? Number)?.toDouble() ?: 0.0) * 1000.0).toLong()
                ctrl?.seekTo(targetMs)
                _playbackPosition.value = targetMs
            }
            "NEXT" -> {
                next(localOnly = true)
            }
            "PREV" -> {
                previous(localOnly = true)
            }
            "REORDER_QUEUE" -> {
                val queueIds = (map?.get("queue") as? List<*>)?.mapNotNull { it as? String } ?: return
                reorderQueueByIds(queueIds, _currentTrack.value?.id, broadcast = false)
            }
        }
    }

    private fun reorderQueueByIds(queueIds: List<String>, activeTrackId: String?, broadcast: Boolean) {
        val currentMap = _queue.value.associateBy { it.id }
        val missingIds = mutableListOf<String>()
        val newQueue = queueIds.map { tid ->
            val existing = currentMap[tid]?.takeIf { !isStubTrack(it) }
            val resolved = existing ?: trackMetadataCache[tid] ?: Track(
                id = tid,
                title = "Faixa",
                coverPath = ApiClient.coverUrl(trackId = tid),
            )
            if (isStubTrack(resolved) && !inFlightTrackIds.contains(tid)) {
                missingIds.add(tid)
            }
            resolved
        }
        _queue.value = newQueue
        val idx = activeTrackId?.let { id -> newQueue.indexOfFirst { it.id == id } } ?: -1
        if (idx >= 0) _currentIndex.value = idx
        if (missingIds.isNotEmpty()) {
            hydrateQueueBatch(missingIds)
        }
        if (broadcast) broadcastStateToWs()
    }

    fun refreshLikedTracks() {
        scope.launch {
            val favs = repository.getFavorites()
            _likedTrackIds.value = favs.map { it.id }.toSet()
            _currentTrack.value?.let { curr ->
                _isLiked.value = _likedTrackIds.value.contains(curr.id)
            }
        }
    }

    private fun buildMediaItem(t: Track): MediaItem {
        val localAudio = if (AppDependencies.isOfflineInitialized) {
            AppDependencies.offlineDownloadManager.localAudioUri(t.id)
        } else null
        val uri = localAudio ?: Uri.parse(ApiClient.streamUrl(t.id))

        val localCover = if (AppDependencies.isOfflineInitialized) {
            AppDependencies.offlineDownloadManager.localCoverUri(
                albumId = t.album?.id,
                trackId = t.id
            )
        } else null
        val coverUri = (localCover ?: t.coverPath)?.let { Uri.parse(it) }

        val metadata = MediaMetadata.Builder()
            .setTitle(t.title)
            .setArtist(t.displayArtist)
            .setAlbumTitle(t.displayAlbum)
            .setArtworkUri(coverUri)
            .setExtras(Bundle().apply {
                putString("trackId", t.id)
            })
            .build()

        return MediaItem.Builder()
            .setMediaId(t.id)
            .setUri(uri)
            .setMediaMetadata(metadata)
            .build()
    }

    fun playTrack(
        track: Track,
        contextQueue: List<Track> = listOf(track),
        startIndex: Int = 0,
        source: PlaybackSource? = null,
    ) {
        val list = if (contextQueue.isEmpty()) listOf(track) else contextQueue
        val initialIndex = if (startIndex in list.indices) {
            startIndex
        } else {
            list.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
        }
        val targetTrack = list[initialIndex]
        list.forEach { if (!isStubTrack(it)) trackMetadataCache[it.id] = it }
        _playbackSource.value = source
        _queue.value = list
        _currentIndex.value = initialIndex
        _currentTrack.value = targetTrack
        _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
        _playbackPosition.value = 0L
        _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        resetAndStartActivePlay(targetTrack)
        loadLyricsForTrack(targetTrack.id)

        if (isController) {
            val ids = list.map { it.id }
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to ids))
            wsClient.sendCommand(
                "PLAY",
                mapOf(
                    "trackId" to targetTrack.id,
                    "title" to targetTrack.title,
                    "artist" to targetTrack.displayArtist,
                    "album" to targetTrack.displayAlbum,
                    "coverUrl" to targetTrack.coverPath,
                    "duration" to (targetTrack.duration ?: 0.0),
                    "currentTime" to 0.0,
                    "queue" to ids,
                ),
            )
            return
        }

        val ctrl = controller ?: return
        setExoPlayerQueueWindow(ctrl, list, initialIndex)

        syncQueueWithBackend(initialIndex, list)
        recordPlayback(
            type = source?.type ?: "track",
            itemId = source?.id ?: targetTrack.id,
            trackId = targetTrack.id,
        )
        broadcastStateToWs()
    }

    fun playShuffle(tracks: List<Track>, source: PlaybackSource? = null) {
        if (tracks.isEmpty()) return
        _shuffleEnabled.value = true
        val shuffled = tracks.shuffled()
        playTrack(
            track = shuffled.first(),
            contextQueue = shuffled,
            startIndex = 0,
            source = source,
        )
    }

    private fun syncQueueWithBackend(currentIndex: Int, queueList: List<Track>) {
        if (queueList.isEmpty()) return
        if (AppDependencies.isOfflineInitialized && !AppDependencies.reachabilityMonitor.isServerReachable.value) {
            return
        }
        scope.launch {
            repository.syncPlaybackQueue(currentIndex, queueList.map { it.id })
        }
    }

    fun togglePlayPause(forcePlay: Boolean = false, forcePause: Boolean = false) {
        if (isController) {
            val shouldPlay = when {
                forcePlay -> true
                forcePause -> false
                else -> !_isPlaying.value
            }
            _isPlaying.value = shouldPlay
            if (shouldPlay) {
                wsClient.sendCommand(
                    "PLAY",
                    mapOf(
                        "trackId" to _currentTrack.value?.id,
                        "currentTime" to (_playbackPosition.value / 1000.0),
                    ),
                )
            } else {
                wsClient.sendCommand("PAUSE")
            }
            return
        }

        val ctrl = controller ?: return
        val shouldPlay = when {
            forcePlay -> true
            forcePause -> false
            else -> !ctrl.isPlaying
        }
        if (shouldPlay) {
            ctrl.play()
            _isPlaying.value = true
        } else {
            ctrl.pause()
            _isPlaying.value = false
        }
        broadcastStateToWs()
    }

    fun pauseLocalOnly() {
        if (isController) return
        val ctrl = controller ?: return
        if (ctrl.isPlaying) {
            ctrl.pause()
            _isPlaying.value = false
        }
    }

    fun seekTo(positionMs: Long) {
        val clamped = positionMs.coerceAtLeast(0L)
        _playbackPosition.value = clamped
        if (isController) {
            wsClient.sendCommand("SEEK", mapOf("currentTime" to (clamped / 1000.0)))
            return
        }
        val ctrl = controller ?: return
        ctrl.seekTo(clamped)
        broadcastStateToWs()
    }

    fun next(localOnly: Boolean = false) {
        if (isController) {
            val queue = _queue.value
            if (queue.isNotEmpty()) {
                val nextIdx = if (_shuffleEnabled.value && queue.size > 1) {
                    val valid = queue.indices.filter { it != _currentIndex.value }
                    if (valid.isNotEmpty()) valid.random() else (_currentIndex.value + 1) % queue.size
                } else {
                    (_currentIndex.value + 1) % queue.size
                }
                applyOptimisticTrackSwitch(queue, nextIdx)
            }
            if (!localOnly) wsClient.sendCommand("NEXT")
            return
        }
        val queue = _queue.value
        if (queue.isEmpty()) return
        val nextIdx = if (_shuffleEnabled.value && queue.size > 1) {
            val valid = queue.indices.filter { it != _currentIndex.value }
            if (valid.isNotEmpty()) valid.random() else (_currentIndex.value + 1) % queue.size
        } else {
            (_currentIndex.value + 1) % queue.size
        }
        playQueueIndex(nextIdx, fromRemoteCommand = localOnly)
    }

    fun previous(localOnly: Boolean = false) {
        if (isController) {
            if (_playbackPosition.value > 3000L) {
                _playbackPosition.value = 0L
                if (!localOnly) wsClient.sendCommand("SEEK", mapOf("currentTime" to 0.0))
            } else {
                val queue = _queue.value
                if (queue.isNotEmpty()) {
                    val prevIdx = (_currentIndex.value - 1 + queue.size) % queue.size
                    applyOptimisticTrackSwitch(queue, prevIdx)
                }
                if (!localOnly) wsClient.sendCommand("PREV")
            }
            return
        }
        val ctrl = controller ?: return
        if (ctrl.currentPosition > 3000L) {
            ctrl.seekTo(0L)
            _playbackPosition.value = 0L
            broadcastStateToWs()
            return
        }
        val queue = _queue.value
        if (queue.isEmpty()) return
        val prevIdx = (_currentIndex.value - 1 + queue.size) % queue.size
        playQueueIndex(prevIdx, fromRemoteCommand = localOnly)
    }

    private fun applyOptimisticTrackSwitch(queue: List<Track>, index: Int) {
        if (index !in queue.indices) return
        val target = queue[index]
        _currentIndex.value = index
        _currentTrack.value = target
        _isLiked.value = _likedTrackIds.value.contains(target.id)
        _playbackPosition.value = 0L
        _duration.value = ((target.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        loadLyricsForTrack(target.id)
    }

    fun toggleShuffle() {
        _shuffleEnabled.value = !_shuffleEnabled.value
    }

    fun toggleRepeat() {
        val nextMode = when (_repeatMode.value) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
        _repeatMode.value = nextMode
    }

    fun addToQueue(track: Track) {
        val updated = _queue.value + track
        _queue.value = updated
        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to updated.map { it.id }))
            return
        }
        syncQueueWithBackend(_currentIndex.value, updated)
        broadcastStateToWs()
    }

    fun addAllToQueue(tracks: List<Track>) {
        if (tracks.isEmpty()) return
        val updated = _queue.value + tracks
        _queue.value = updated
        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to updated.map { it.id }))
            return
        }
        syncQueueWithBackend(_currentIndex.value, updated)
        broadcastStateToWs()
    }

    fun playQueueIndex(index: Int, fromRemoteCommand: Boolean = false) {
        val queue = _queue.value
        if (index !in queue.indices) return
        _currentIndex.value = index
        val targetTrack = queue[index]
        _currentTrack.value = targetTrack
        _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
        _playbackPosition.value = 0L
        _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        resetAndStartActivePlay(targetTrack)
        loadLyricsForTrack(targetTrack.id)

        if (isController) {
            if (!fromRemoteCommand) {
                val ids = queue.map { it.id }
                wsClient.sendCommand(
                    "PLAY",
                    mapOf(
                        "trackId" to targetTrack.id,
                        "title" to targetTrack.title,
                        "artist" to targetTrack.displayArtist,
                        "album" to targetTrack.displayAlbum,
                        "coverUrl" to targetTrack.coverPath,
                        "duration" to (targetTrack.duration ?: 0.0),
                        "currentTime" to 0.0,
                        "queue" to ids,
                    ),
                )
            }
            return
        }

        val ctrl = controller ?: return
        setExoPlayerQueueWindow(ctrl, queue, index)
        syncQueueWithBackend(index, queue)

        val source = _playbackSource.value
        recordPlayback(
            type = source?.type ?: "track",
            itemId = source?.id ?: targetTrack.id,
            trackId = targetTrack.id,
        )
        broadcastStateToWs()
    }

    fun removeFromQueue(index: Int) {
        if (index in _queue.value.indices && _queue.value.size > 1) {
            val list = _queue.value.toMutableList()
            list.removeAt(index)
            _queue.value = list
            val newIdx = if (index < _currentIndex.value) {
                _currentIndex.value - 1
            } else {
                _currentIndex.value.coerceAtMost(list.size - 1)
            }
            _currentIndex.value = newIdx
            if (isController) {
                wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to list.map { it.id }))
                return
            }
            syncQueueWithBackend(newIdx, list)
            broadcastStateToWs()
        }
    }

    fun moveQueueItem(fromIndex: Int, toIndex: Int) {
        val currentList = _queue.value
        if (fromIndex !in currentList.indices || toIndex !in currentList.indices || fromIndex == toIndex) return
        val mutable = currentList.toMutableList()
        val moved = mutable.removeAt(fromIndex)
        mutable.add(toIndex, moved)
        val currIdx = _currentIndex.value
        val newIdx = when {
            currIdx == fromIndex -> toIndex
            fromIndex < currIdx && toIndex >= currIdx -> currIdx - 1
            fromIndex > currIdx && toIndex <= currIdx -> currIdx + 1
            else -> currIdx
        }
        _queue.value = mutable
        _currentIndex.value = newIdx
        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to mutable.map { it.id }))
            return
        }
        syncQueueWithBackend(newIdx, mutable)
        broadcastStateToWs()
    }

    fun toggleLike(track: Track) {
        val isCurrentlyLiked = _likedTrackIds.value.contains(track.id)
        // Optimistic UI update
        if (isCurrentlyLiked) {
            _likedTrackIds.value = _likedTrackIds.value - track.id
        } else {
            _likedTrackIds.value = _likedTrackIds.value + track.id
        }
        if (_currentTrack.value?.id == track.id) {
            _isLiked.value = !isCurrentlyLiked
        }

        scope.launch {
            if (isCurrentlyLiked) {
                repository.removeFromFavorites(track.id)
            } else {
                repository.addToFavorites(track.id)
            }
        }
    }

    fun fetchLyricsForCurrentTrack(onResult: ((found: Boolean) -> Unit)? = null) {
        val trackId = _currentTrack.value?.id ?: return
        loadLyricsForTrack(trackId, onResult)
    }

    fun updateTrackLyrics(trackId: String, lyricsText: String?, lyricsSynced: Boolean? = null) {
        if (_currentTrack.value?.id == trackId) {
            val resp = LyricsResponse(lyrics = lyricsText, lyricsSynced = lyricsSynced)
            _lyrics.value = resp
            _parsedLyrics.value = if (!lyricsText.isNullOrBlank()) {
                NocturnusRepository.parseLrc(lyricsText)
            } else {
                emptyList()
            }
            _currentLyricIndex.value = -1
        }
    }

    private fun loadLyricsForTrack(trackId: String, onResult: ((found: Boolean) -> Unit)? = null) {
        _lyrics.value = null
        _parsedLyrics.value = emptyList()
        _currentLyricIndex.value = -1
        _isFetchingLyrics.value = true
        scope.launch {
            try {
                val localResp = if (AppDependencies.isOfflineInitialized) {
                    withContext(Dispatchers.IO) {
                        AppDependencies.offlineDownloadManager.localLyrics(trackId)
                    }
                } else null

                val resp = if (localResp != null && !localResp.lyrics.isNullOrBlank()) {
                    localResp
                } else {
                    val isReachable = !AppDependencies.isOfflineInitialized ||
                        AppDependencies.reachabilityMonitor.isServerReachable.value
                    if (isReachable) repository.getLyrics(trackId) else null
                }

                if (_currentTrack.value?.id != trackId) return@launch
                _lyrics.value = resp
                val hasContent = resp != null && !resp.lyrics.isNullOrBlank()
                if (hasContent) {
                    _parsedLyrics.value = NocturnusRepository.parseLrc(resp!!.lyrics!!)
                } else {
                    _parsedLyrics.value = emptyList()
                }
                _currentLyricIndex.value = -1
                onResult?.invoke(hasContent)
            } finally {
                if (_currentTrack.value?.id == trackId) {
                    _isFetchingLyrics.value = false
                }
            }
        }
    }

    private fun recordPlayback(type: String, itemId: String, trackId: String) {
        val playedAt = System.currentTimeMillis() / 1000L
        scope.launch {
            repository.recordPlayback(type, itemId, trackId, playedAt)
        }
    }

    private fun broadcastStateToWs() {
        if (isController) return
        if (System.currentTimeMillis() < suppressBroadcastUntilMs) return
        val curr = _currentTrack.value ?: return
        lastBroadcastAtMs = System.currentTimeMillis()
        val posSec = _playbackPosition.value / 1000.0
        val durSec = _duration.value / 1000.0

        val trackObj = WsTrackState(
            trackId = curr.id,
            title = curr.title,
            artist = curr.displayArtist,
            album = curr.displayAlbum,
            coverUrl = curr.coverPath,
            duration = durSec,
        )

        wsClient.sendStateUpdate(
            currentTrack = trackObj,
            currentTime = posSec,
            isPlaying = _isPlaying.value,
            queue = _queue.value.map { it.id },
        )
    }

    fun release() {
        flushActivePlay(final = true)
        scope.cancel()
        controllerFuture?.let { MediaController.releaseFuture(it) }
    }

    companion object {
        @Volatile
        private var instance: PlaybackManager? = null

        fun getInstance(context: Context): PlaybackManager {
            return instance ?: synchronized(this) {
                instance ?: PlaybackManager(context.applicationContext).also { instance = it }
            }
        }
    }
}
