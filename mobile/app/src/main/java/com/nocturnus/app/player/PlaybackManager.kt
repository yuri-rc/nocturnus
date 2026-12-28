package com.nocturnus.app.player

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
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
import com.nocturnus.app.service.MediaCacheProvider
import com.nocturnus.app.service.PlaybackService
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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

    private val _manualQueueCount = MutableStateFlow(0)
    val manualQueueCount: StateFlow<Int> = _manualQueueCount.asStateFlow()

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
        _queue,
    ) { args ->
        val track = args[0] as Track?
        val isCtrl = args[1] as Boolean
        val idx = args[2] as Int
        val repeat = args[3] as Int
        val pos = args[4] as Long
        val remote = args[5] as WsPlaybackState?
        @Suppress("UNCHECKED_CAST")
        val q = args[6] as List<Track>
        if (track == null) {
            false
        } else if (isCtrl) {
            val rSize = remote?.queue?.size ?: q.size
            val remoteIdx = remote?.queue?.indexOf(track.id) ?: idx
            remoteIdx > 0 || (repeat == Player.REPEAT_MODE_ALL && rSize > 1) || pos > 3000L
        } else {
            idx > 0 || (repeat == Player.REPEAT_MODE_ALL && q.size > 1) || pos > 3000L
        }
    }.stateIn(scope, SharingStarted.Eagerly, false)

    val canNext: StateFlow<Boolean> = combine(
        _queue,
        isControllerState,
        _currentIndex,
        _repeatMode,
        _currentTrack,
        wsClient.remotePlaybackState,
    ) { args ->
        @Suppress("UNCHECKED_CAST")
        val q = args[0] as List<Track>
        val isCtrl = args[1] as Boolean
        val idx = args[2] as Int
        val repeat = args[3] as Int
        val track = args[4] as Track?
        val remote = args[5] as WsPlaybackState?
        if (isCtrl && q.isEmpty() && remote != null) {
            val rQueue = remote.queue
            val rIdx = track?.id?.let { rQueue.indexOf(it) } ?: -1
            rQueue.size > 1 && (repeat == Player.REPEAT_MODE_ALL || (rIdx in 0 until rQueue.lastIndex))
        } else {
            q.size > 1 && (repeat == Player.REPEAT_MODE_ALL || idx < q.lastIndex)
        }
    }.stateIn(scope, SharingStarted.Eagerly, false)

    private var lastBroadcastAtMs: Long = 0L
    @Volatile
    private var suppressBroadcastUntilMs: Long = 0L
    @Volatile
    private var ignoreRemoteTrackOverrideUntilMs: Long = 0L
    private val trackMetadataCache = ConcurrentHashMap<String, Track>()
    private val inFlightTrackIds = ConcurrentHashMap.newKeySet<String>()
    private var exoWindowStartIndex: Int = 0
    private var originalQueueSnapshot: List<Track>? = null
    @Volatile
    private var autoplayInFlight: Boolean = false
    private val autoplaySession = AutoplaySessionState()
    @Volatile
    private var playNextAfterPrefetch: Boolean = false
    @Volatile
    private var lastAutoplayNetworkErrorMs: Long = 0L
    private var streamPrefetchJob: Job? = null
    @Volatile
    private var activeCacheWriter: CacheWriter? = null
    @Volatile
    private var lastPrefetchedUpcomingKey: String = ""

    private fun cancelStreamPrefetch() {
        activeCacheWriter?.cancel()
        activeCacheWriter = null
        streamPrefetchJob?.cancel()
        streamPrefetchJob = null
        lastPrefetchedUpcomingKey = ""
    }

    private fun prefetchUpcomingStreams(queue: List<Track>, currentIndex: Int) {
        if (isController || queue.size <= 1 || currentIndex !in queue.indices) return
        if (!isOnlineForAutoplay()) return

        val repeatAll = _repeatMode.value == Player.REPEAT_MODE_ALL
        val upcoming = buildList {
            val next1Idx = when {
                currentIndex + 1 < queue.size -> currentIndex + 1
                repeatAll -> 0
                else -> -1
            }
            if (next1Idx >= 0 && next1Idx != currentIndex) add(queue[next1Idx])
            val next2Idx = when {
                currentIndex + 2 < queue.size -> currentIndex + 2
                repeatAll && queue.size > 2 -> (currentIndex + 2) % queue.size
                else -> -1
            }
            if (next2Idx >= 0 && next2Idx != currentIndex && next2Idx != next1Idx) add(queue[next2Idx])
        }
        if (upcoming.isEmpty()) return

        val key = upcoming.joinToString(",") { it.id }
        if (key == lastPrefetchedUpcomingKey && streamPrefetchJob?.isActive == true) return
        cancelStreamPrefetch()
        lastPrefetchedUpcomingKey = key

        val prefetchBytes = 768L * 1024L
        streamPrefetchJob = scope.launch(Dispatchers.IO) {
            val cache = MediaCacheProvider.getCache(context)
            val httpFactory = DefaultHttpDataSource.Factory()
                .setUserAgent("Nocturnus/1.0 (Android)")
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(15000)
            val cacheDataSourceFactory = CacheDataSource.Factory()
                .setCache(cache)
                .setUpstreamDataSourceFactory(httpFactory)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

            val job = coroutineContext[Job]
            for (track in upcoming) {
                if (!isActive) break
                val offlineUri = if (AppDependencies.isOfflineInitialized) {
                    AppDependencies.offlineDownloadManager.localAudioUri(track.id)
                } else {
                    null
                }
                if (offlineUri != null) continue
                val url = ApiClient.streamUrl(track.id)
                val uri = Uri.parse(url)
                val dataSpec = DataSpec(uri, 0L, prefetchBytes, null)
                try {
                    val alreadyCached = cache.getCachedBytes(url, 0L, prefetchBytes)
                    if (alreadyCached >= prefetchBytes) continue
                    val writer = CacheWriter(
                        cacheDataSourceFactory.createDataSource(),
                        dataSpec,
                        ByteArray(32 * 1024),
                        null,
                    )
                    activeCacheWriter = writer
                    val handle = job?.invokeOnCompletion { writer.cancel() }
                    try {
                        if (!isActive) {
                            writer.cancel()
                            break
                        }
                        writer.cache()
                    } finally {
                        handle?.dispose()
                        if (activeCacheWriter === writer) {
                            activeCacheWriter = null
                        }
                    }
                } catch (_: Exception) {
                    // Best-effort prefetch; nunca interrompe playback normal
                }
            }
        }
    }

    private fun isOnlineForAutoplay(): Boolean =
        !AppDependencies.isOfflineInitialized ||
            AppDependencies.reachabilityMonitor.isServerReachable.value

    private fun maybePrefetchAutoplay(playWhenReadyAtEnd: Boolean = false) {
        val isOnline = isOnlineForAutoplay()
        val q = _queue.value
        val idx = _currentIndex.value
        if (playWhenReadyAtEnd) {
            if (isController || !isOnline || autoplaySession.seedTrackIds.isEmpty() || autoplaySession.exhausted) {
                _isPlaying.value = false
                broadcastStateToWs()
                return
            }
            if (autoplayInFlight) {
                playNextAfterPrefetch = true
                return
            }
            playNextAfterPrefetch = true
        } else {
            val nowMs = System.currentTimeMillis()
            if (nowMs - lastAutoplayNetworkErrorMs < 15_000L) return
            val shouldFetch = autoplaySession.shouldPrefetch(
                queueSize = q.size,
                currentIndex = idx,
                repeatModeOff = _repeatMode.value == Player.REPEAT_MODE_OFF,
                isController = isController,
                isOnline = isOnline,
                inFlight = autoplayInFlight,
            )
            if (!shouldFetch) return
        }

        val reqSessionId = autoplaySession.sessionId
        val seedIds = autoplaySession.seedTrackIds
        val excludeIds = autoplaySession.blacklistSnapshot()
        if (seedIds.isEmpty()) return

        autoplayInFlight = true
        scope.launch {
            try {
                val fetched = repository.getAutoplayTracks(seedIds, excludeIds, limit = 10)
                if (fetched == null) {
                    lastAutoplayNetworkErrorMs = System.currentTimeMillis()
                    if (playNextAfterPrefetch) {
                        playNextAfterPrefetch = false
                        if (controller?.playbackState == Player.STATE_ENDED || !_isPlaying.value) {
                            _isPlaying.value = false
                            broadcastStateToWs()
                        }
                    }
                    return@launch
                }

                val added = autoplaySession.filterAndRecordAutoplayBatch(reqSessionId, fetched)
                if (added.isEmpty()) {
                    autoplaySession.markExhausted(reqSessionId)
                    if (playNextAfterPrefetch) {
                        playNextAfterPrefetch = false
                        _isPlaying.value = false
                        broadcastStateToWs()
                    }
                    return@launch
                }

                added.forEach { if (!isStubTrack(it)) trackMetadataCache[it.id] = it }
                val startIdx = _queue.value.size
                val updated = _queue.value + added
                _queue.value = updated
                if (_shuffleEnabled.value && originalQueueSnapshot != null) {
                    originalQueueSnapshot = originalQueueSnapshot!! + added
                }

                val shouldStartNext = playNextAfterPrefetch &&
                    (controller?.playbackState == Player.STATE_ENDED || !_isPlaying.value || _currentIndex.value == startIdx - 1)
                playNextAfterPrefetch = false

                if (shouldStartNext) {
                    playQueueIndex(startIdx, fromRemoteCommand = false)
                } else {
                    syncExoPlayerQueuePreservingCurrent()
                    syncQueueWithBackend(_currentIndex.value, updated)
                    broadcastStateToWs()
                }
            } catch (_: Exception) {
                lastAutoplayNetworkErrorMs = System.currentTimeMillis()
                if (playNextAfterPrefetch) {
                    playNextAfterPrefetch = false
                    _isPlaying.value = false
                    broadcastStateToWs()
                }
            } finally {
                autoplayInFlight = false
            }
        }
    }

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
                        if (!isController) {
                            syncExoPlayerQueuePreservingCurrent()
                        }
                    }
                }
            } finally {
                toFetch.forEach { inFlightTrackIds.remove(it) }
            }
        }
    }

    private fun applyRepeatModeToController(ctrl: MediaController? = controller) {
        if (isController || ctrl == null) return
        ctrl.repeatMode = when (_repeatMode.value) {
            Player.REPEAT_MODE_ONE -> Player.REPEAT_MODE_ONE
            Player.REPEAT_MODE_ALL -> {
                if (_queue.value.size <= QueueWindowSync.FULL_QUEUE_THRESHOLD) {
                    Player.REPEAT_MODE_ALL
                } else {
                    Player.REPEAT_MODE_OFF
                }
            }
            else -> Player.REPEAT_MODE_OFF
        }
    }

    private fun setExoPlayerQueueWindow(
        ctrl: MediaController,
        queue: List<Track>,
        targetIndex: Int,
        initialSeekMs: Long = 0L,
        autoPlay: Boolean = true,
    ) {
        val window = QueueWindowSync.computeWindow(queue.size, targetIndex) ?: return
        exoWindowStartIndex = window.start
        ctrl.setMediaItems(
            queue.subList(window.start, window.endExclusive).map { buildMediaItem(it) },
            window.currentIndexInWindow,
            initialSeekMs.coerceAtLeast(0L),
        )
        applyRepeatModeToController(ctrl)
        ctrl.prepare()
        if (autoPlay) ctrl.play() else ctrl.pause()
        prefetchUpcomingStreams(queue, targetIndex)
    }

    private fun syncExoPlayerQueuePreservingCurrent(ctrl: MediaController? = controller) {
        if (isController || ctrl == null) return
        val queue = _queue.value
        val currIdx = _currentIndex.value
        val window = QueueWindowSync.computeWindow(queue.size, currIdx) ?: return
        val currExoIdx = ctrl.currentMediaItemIndex
        val exoCount = ctrl.mediaItemCount
        val currentTrackId = queue[currIdx].id

        if (currExoIdx in 0 until exoCount && ctrl.currentMediaItem?.mediaId == currentTrackId) {
            if (currExoIdx + 1 < exoCount) {
                ctrl.removeMediaItems(currExoIdx + 1, exoCount)
            }
            if (currExoIdx > 0) {
                ctrl.removeMediaItems(0, currExoIdx)
            }
            val beforeItems = queue.subList(window.start, currIdx).map { buildMediaItem(it) }
            if (beforeItems.isNotEmpty()) {
                ctrl.addMediaItems(0, beforeItems)
            }
            val afterItems = queue.subList(currIdx + 1, window.endExclusive).map { buildMediaItem(it) }
            if (afterItems.isNotEmpty()) {
                ctrl.addMediaItems(afterItems)
            }
            exoWindowStartIndex = window.start
            applyRepeatModeToController(ctrl)
            prefetchUpcomingStreams(queue, currIdx)
        } else if (
            exoCount > 0 &&
            ctrl.currentMediaItem?.mediaId != currentTrackId &&
            ctrl.playbackState != Player.STATE_IDLE
        ) {
            setExoPlayerQueueWindow(
                ctrl = ctrl,
                queue = queue,
                targetIndex = currIdx,
                initialSeekMs = 0L,
                autoPlay = ctrl.playWhenReady,
            )
        }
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
        applyRepeatModeToController(ctrl)
        ctrl.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isController) return
                // Durante seek/buffering do ExoPlayer, isPlaying cai para false temporariamente
                // mesmo com playWhenReady=true. Não propague esse falso PAUSE para o Desktop.
                val bufferingWithIntent =
                    !isPlaying &&
                        ctrl.playWhenReady &&
                        ctrl.playbackState == Player.STATE_BUFFERING
                if (bufferingWithIntent) return
                _isPlaying.value = isPlaying
                broadcastStateToWs()
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                if (isController) return
                if (!playWhenReady && _isPlaying.value) {
                    _isPlaying.value = false
                    broadcastStateToWs()
                }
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
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) {
                    _playbackPosition.value = 0L
                    _currentTrack.value?.let { resetAndStartActivePlay(it, _playbackSource.value?.type) }
                    broadcastStateToWs()
                    return
                }
                if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO &&
                    reason != Player.MEDIA_ITEM_TRANSITION_REASON_SEEK
                ) {
                    return
                }
                val mediaId = mediaItem?.mediaId ?: return
                val q = _queue.value
                if (q.isEmpty()) {
                    ctrl.pause()
                    _isPlaying.value = false
                    return
                }
                val idx = QueueWindowSync.resolveQueueIndex(
                    queueIds = q.map { it.id },
                    exoWindowStartIndex = exoWindowStartIndex,
                    exoCurrentIndex = ctrl.currentMediaItemIndex,
                    mediaId = mediaId,
                )
                if (idx < 0) {
                    playQueueIndex(_currentIndex.value.coerceIn(0, q.lastIndex))
                    return
                }
                if (idx != _currentIndex.value) {
                    val oldIdx = _currentIndex.value
                    val targetTrack = q[idx]
                    _manualQueueCount.value = QueueWindowSync.adjustManualQueueOnIndexChange(
                        oldIndex = oldIdx,
                        newIndex = idx,
                        manualQueueCount = _manualQueueCount.value,
                        queueSize = q.size,
                    )
                    _currentIndex.value = idx
                    _currentTrack.value = targetTrack
                    _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
                    _playbackPosition.value = 0L
                    _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
                    loadLyricsForTrack(targetTrack.id)
                    if (autoplaySession.isAutoplayTrack(targetTrack.id)) {
                        _playbackSource.value = null
                    }
                    val source = _playbackSource.value
                    resetAndStartActivePlay(targetTrack, source?.type)
                    recordPlayback(
                        type = source?.type ?: "track",
                        itemId = source?.id ?: targetTrack.id,
                        trackId = targetTrack.id,
                    )
                    syncQueueWithBackend(idx, q)
                    broadcastStateToWs()
                    prefetchUpcomingStreams(q, idx)
                    maybePrefetchAutoplay()
                }
                if (QueueWindowSync.shouldSlideWindow(q.size, exoWindowStartIndex, ctrl.mediaItemCount, idx)) {
                    syncExoPlayerQueuePreservingCurrent(ctrl)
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
            idx < q.lastIndex -> {
                playQueueIndex(idx + 1, fromRemoteCommand = true)
            }
            _repeatMode.value == Player.REPEAT_MODE_ALL && q.isNotEmpty() -> {
                playQueueIndex(0, fromRemoteCommand = true)
            }
            else -> {
                flushActivePlay(final = true)
                val isOnline = isOnlineForAutoplay()
                if (isController || !isOnline || autoplaySession.exhausted) {
                    _isPlaying.value = false
                    broadcastStateToWs()
                } else if (autoplayInFlight) {
                    playNextAfterPrefetch = true
                } else {
                    maybePrefetchAutoplay(playWhenReadyAtEnd = true)
                }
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
                    cancelStreamPrefetch()
                    controller?.pause()
                    wsClient.remotePlaybackState.value?.let { hydrateFromRemoteState(it) }
                } else if (!isCtrl && wasController) {
                    val track = _currentTrack.value
                    val ctrl = controller
                    if (track != null && ctrl != null) {
                        val targetPos = _playbackPosition.value
                        val q = _queue.value
                        val idx = _currentIndex.value
                        if (q.isNotEmpty() && idx in q.indices) {
                            setExoPlayerQueueWindow(ctrl, q, idx, targetPos, autoPlay = _isPlaying.value)
                        } else {
                            setExoPlayerQueueWindow(ctrl, listOf(track), 0, targetPos, autoPlay = _isPlaying.value)
                        }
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
                } else {
                    val remoteTrackId = remoteState.currentTrack?.trackId
                    val trackChanged = !remoteTrackId.isNullOrBlank() && remoteTrackId != _currentTrack.value?.id
                    val nowMs = System.currentTimeMillis()
                    val shouldApply = remoteState.isSync ||
                        (trackChanged && nowMs >= suppressBroadcastUntilMs && nowMs >= ignoreRemoteTrackOverrideUntilMs)
                    if (shouldApply) {
                        suppressBroadcastUntilMs = System.currentTimeMillis() + 800L
                        hydrateFromRemoteState(remoteState)
                        val ctrl = controller
                        val q = _queue.value
                        val idx = _currentIndex.value
                        if (ctrl != null && q.isNotEmpty() && idx in q.indices) {
                            setExoPlayerQueueWindow(ctrl, q, idx, _playbackPosition.value, autoPlay = remoteState.isPlaying)
                        }
                    }
                }
            }
        }

        scope.launch {
            var prevSessionId: String? = null
            wsClient.sessionId.collect { sid ->
                if (prevSessionId == null && sid != null && wsClient.lastSessionActionWasStart && !isController && _currentTrack.value != null) {
                    broadcastStateToWs(force = true)
                }
                prevSessionId = sid
            }
        }

        scope.launch {
            var lastDevicesSessionId: String? = null
            var prevDeviceCount = 0
            wsClient.devices.collect { list ->
                val sid = wsClient.sessionId.value
                if (sid != lastDevicesSessionId) {
                    lastDevicesSessionId = sid
                    prevDeviceCount = 0
                }
                if (sid == null) {
                    prevDeviceCount = 0
                    return@collect
                }
                val count = list.size
                if (prevDeviceCount >= 1 && count > prevDeviceCount && !isController && _currentTrack.value != null) {
                    // Novo dispositivo acabou de entrar nesta sessão: o Android mantém sua faixa/fila
                    // e ignora overrides de faixa por 2s enquanto o peer termina de sincronizar.
                    ignoreRemoteTrackOverrideUntilMs = System.currentTimeMillis() + 2000L
                    broadcastStateToWs(force = true)
                }
                prevDeviceCount = count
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
                _manualQueueCount.value = 0
                if (missingIds.isNotEmpty()) {
                    hydrateQueueBatch(missingIds)
                }
            }
            val activeId = ct?.trackId ?: _currentTrack.value?.id
            val idx = _queue.value.indexOfFirst { it.id == activeId }
            val safeIdx = if (idx >= 0) idx else 0
            _currentIndex.value = safeIdx
            _manualQueueCount.value = QueueWindowSync.clampManualQueueCount(
                queueSize = _queue.value.size,
                currentIndex = safeIdx,
                manualQueueCount = _manualQueueCount.value,
            )
        }
        wireToRepeatMode(remoteState.repeatMode)?.let { parsedRepeat ->
            if (_repeatMode.value != parsedRepeat) {
                _repeatMode.value = parsedRepeat
                if (!isController) {
                    applyRepeatModeToController()
                }
            }
        }
        remoteState.shuffleEnabled?.let { remoteShuffle ->
            if (_shuffleEnabled.value != remoteShuffle) {
                _shuffleEnabled.value = remoteShuffle
            }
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
                if (map?.get("resetAutoplay") == true) {
                    val seedIds = queueIds?.takeIf { it.isNotEmpty() } ?: listOfNotNull(trackId)
                    if (seedIds.isNotEmpty()) {
                        autoplaySession.resetFromIds(seedIds, queueIds ?: seedIds)
                    }
                }
                val willSwitchTrack = !trackId.isNullOrBlank() &&
                    (trackId != _currentTrack.value?.id || isStubTrack(_currentTrack.value))

                if (!queueIds.isNullOrEmpty()) {
                    reorderQueueByIds(queueIds, trackId, broadcast = false, syncPlayer = !willSwitchTrack)
                }

                if (willSwitchTrack && trackId != null) {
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
            "SET_REPEAT" -> {
                val parsedRepeat = wireToRepeatMode(map?.get("repeatMode") as? String) ?: return
                setRepeatMode(parsedRepeat, forceBroadcast = true)
            }
            "SET_SHUFFLE" -> {
                val enabled = map?.get("enabled") as? Boolean ?: return
                setShuffleEnabled(enabled, forceBroadcast = true)
            }
        }
    }

    private fun reorderQueueByIds(
        queueIds: List<String>,
        activeTrackId: String?,
        broadcast: Boolean,
        syncPlayer: Boolean = true,
    ) {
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
        val previousIds = _queue.value.map { it.id }
        _queue.value = newQueue
        val idx = activeTrackId?.let { id -> newQueue.indexOfFirst { it.id == id } } ?: -1
        if (idx >= 0) _currentIndex.value = idx
        _manualQueueCount.value = if (previousIds != queueIds) {
            0
        } else {
            QueueWindowSync.clampManualQueueCount(
                queueSize = newQueue.size,
                currentIndex = _currentIndex.value,
                manualQueueCount = _manualQueueCount.value,
            )
        }
        if (syncPlayer && !isController) {
            syncExoPlayerQueuePreservingCurrent()
        }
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

    private fun canEnqueueTrack(t: Track): Boolean = isStubTrack(t) || t.isPlayable

    private fun canEnqueueForCurrentMode(t: Track): Boolean {
        if (!canEnqueueTrack(t)) return false
        if (isController) return true
        val isOffline = AppDependencies.isOfflineInitialized &&
            !AppDependencies.reachabilityMonitor.isServerReachable.value
        if (isOffline) {
            return AppDependencies.offlineDownloadManager.localAudioUri(t.id) != null
        }
        return true
    }

    fun playTrack(
        track: Track,
        contextQueue: List<Track> = listOf(track),
        startIndex: Int = 0,
        source: PlaybackSource? = null,
        preserveShuffleSnapshot: Boolean = false,
    ) {
        if (!canEnqueueTrack(track)) return
        if (!preserveShuffleSnapshot) {
            originalQueueSnapshot = null
            _shuffleEnabled.value = false
        }
        val filteredQueue = contextQueue.filter(::canEnqueueTrack)
        val list = if (filteredQueue.isEmpty()) listOf(track) else filteredQueue
        val initialIndex = if (startIndex in list.indices && list[startIndex].id == track.id) {
            startIndex
        } else {
            list.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
        }
        val targetTrack = list[initialIndex]
        list.forEach { if (!isStubTrack(it)) trackMetadataCache[it.id] = it }
        autoplaySession.reset(list)
        _playbackSource.value = source
        _queue.value = list
        _currentIndex.value = initialIndex
        _manualQueueCount.value = 0
        _currentTrack.value = targetTrack
        _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
        _playbackPosition.value = 0L
        _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        if (autoplaySession.isAutoplayTrack(targetTrack.id)) {
            _playbackSource.value = null
        }
        resetAndStartActivePlay(targetTrack, _playbackSource.value?.type)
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
                    "resetAutoplay" to true,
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
        maybePrefetchAutoplay()
    }

    fun playShuffle(tracks: List<Track>, source: PlaybackSource? = null) {
        val playable = tracks.filter(::canEnqueueTrack)
        if (playable.isEmpty()) return
        originalQueueSnapshot = playable
        _shuffleEnabled.value = true
        val shuffled = playable.shuffled()
        playTrack(
            track = shuffled.first(),
            contextQueue = shuffled,
            startIndex = 0,
            source = source,
            preserveShuffleSnapshot = true,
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
            else -> !ctrl.playWhenReady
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
                val idx = _currentIndex.value
                val nextIdx = when {
                    idx < queue.lastIndex -> idx + 1
                    _repeatMode.value == Player.REPEAT_MODE_ALL && queue.size > 1 -> 0
                    else -> null
                }
                if (nextIdx != null) {
                    applyOptimisticTrackSwitch(queue, nextIdx)
                    if (!localOnly) wsClient.sendCommand("NEXT")
                }
            } else if (!localOnly && canNext.value) {
                wsClient.sendCommand("NEXT")
            }
            return
        }
        val queue = _queue.value
        if (queue.isEmpty()) return
        val nextIdx = when {
            _currentIndex.value < queue.lastIndex -> _currentIndex.value + 1
            _repeatMode.value == Player.REPEAT_MODE_ALL && queue.size > 1 -> 0
            else -> return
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
                    val idx = _currentIndex.value
                    val prevIdx = when {
                        idx > 0 -> idx - 1
                        _repeatMode.value == Player.REPEAT_MODE_ALL && queue.size > 1 -> queue.lastIndex
                        else -> null
                    }
                    if (prevIdx != null) {
                        applyOptimisticTrackSwitch(queue, prevIdx)
                        if (!localOnly) wsClient.sendCommand("PREV")
                    } else {
                        _playbackPosition.value = 0L
                        if (!localOnly) wsClient.sendCommand("SEEK", mapOf("currentTime" to 0.0))
                    }
                } else if (!localOnly && canPrev.value) {
                    wsClient.sendCommand("PREV")
                }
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
        val prevIdx = when {
            _currentIndex.value > 0 -> _currentIndex.value - 1
            _repeatMode.value == Player.REPEAT_MODE_ALL && queue.size > 1 -> queue.lastIndex
            else -> {
                ctrl.seekTo(0L)
                _playbackPosition.value = 0L
                broadcastStateToWs()
                return
            }
        }
        playQueueIndex(prevIdx, fromRemoteCommand = localOnly)
    }

    private fun applyOptimisticTrackSwitch(queue: List<Track>, index: Int) {
        if (index !in queue.indices) return
        val oldIdx = _currentIndex.value
        val target = queue[index]
        _manualQueueCount.value = QueueWindowSync.adjustManualQueueOnIndexChange(
            oldIndex = oldIdx,
            newIndex = index,
            manualQueueCount = _manualQueueCount.value,
            queueSize = queue.size,
        )
        _currentIndex.value = index
        _currentTrack.value = target
        _isLiked.value = _likedTrackIds.value.contains(target.id)
        _playbackPosition.value = 0L
        _duration.value = ((target.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        loadLyricsForTrack(target.id)
    }

    fun toggleShuffle() {
        val enabling = !_shuffleEnabled.value
        if (isController) {
            _shuffleEnabled.value = enabling
            wsClient.sendCommand("SET_SHUFFLE", mapOf("enabled" to enabling))
            return
        }
        setShuffleEnabled(enabling)
    }

    fun setShuffleEnabled(enabling: Boolean, forceBroadcast: Boolean = false) {
        _shuffleEnabled.value = enabling
        val currentQueue = _queue.value
        if (enabling) {
            if (originalQueueSnapshot == null && currentQueue.isNotEmpty()) {
                originalQueueSnapshot = currentQueue
            }
            if (currentQueue.size > 1) {
                val safeIdx = _currentIndex.value.coerceIn(0, currentQueue.lastIndex)
                val clampedManual = QueueWindowSync.clampManualQueueCount(
                    queueSize = currentQueue.size,
                    currentIndex = safeIdx,
                    manualQueueCount = _manualQueueCount.value,
                )
                val shuffled = QueueWindowSync.buildShuffledQueue(
                    queue = currentQueue,
                    currentIndex = safeIdx,
                    manualQueueCount = clampedManual,
                )
                _queue.value = shuffled
                _currentIndex.value = 0
                _manualQueueCount.value = clampedManual
            }
        } else {
            val snapshot = originalQueueSnapshot
            originalQueueSnapshot = null
            if (snapshot != null && currentQueue.isNotEmpty()) {
                val prevManual = _manualQueueCount.value
                val (restored, newIdx) = QueueWindowSync.restoreUnshuffledQueue(
                    originalSnapshot = snapshot,
                    currentQueue = currentQueue,
                    currentTrackId = _currentTrack.value?.id,
                    manualQueueCount = prevManual,
                )
                _queue.value = restored
                _currentIndex.value = newIdx
                _manualQueueCount.value = QueueWindowSync.clampManualQueueCount(
                    queueSize = restored.size,
                    currentIndex = newIdx,
                    manualQueueCount = prevManual,
                )
            }
        }

        if (!isController) {
            syncExoPlayerQueuePreservingCurrent()
            syncQueueWithBackend(_currentIndex.value, _queue.value)
            broadcastStateToWs(force = forceBroadcast)
        }
    }

    fun toggleRepeat() {
        val nextMode = when (_repeatMode.value) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
        if (isController) {
            _repeatMode.value = nextMode
            wsClient.sendCommand("SET_REPEAT", mapOf("repeatMode" to repeatModeToWire(nextMode)))
            return
        }
        setRepeatMode(nextMode)
    }

    fun setRepeatMode(mode: Int, forceBroadcast: Boolean = false) {
        _repeatMode.value = mode
        if (!isController) {
            applyRepeatModeToController()
            broadcastStateToWs(force = forceBroadcast)
            val q = _queue.value
            val idx = _currentIndex.value
            if (q.size > 1 && idx in q.indices) {
                prefetchUpcomingStreams(q, idx)
            }
            if (mode == Player.REPEAT_MODE_OFF) {
                maybePrefetchAutoplay()
            }
        }
    }

    private fun repeatModeToWire(mode: Int): String = when (mode) {
        Player.REPEAT_MODE_ALL -> "all"
        Player.REPEAT_MODE_ONE -> "one"
        else -> "off"
    }

    private fun wireToRepeatMode(wire: String?): Int? = when (wire) {
        "all" -> Player.REPEAT_MODE_ALL
        "one" -> Player.REPEAT_MODE_ONE
        "off" -> Player.REPEAT_MODE_OFF
        else -> null
    }

    fun addToQueue(track: Track): Int = addAllToQueue(listOf(track))

    fun addAllToQueue(tracks: List<Track>): Int {
        val playable = tracks.filter(::canEnqueueForCurrentMode)
        if (playable.isEmpty()) return 0

        playable.forEach { if (!isStubTrack(it)) trackMetadataCache[it.id] = it }

        val currentQueue = _queue.value
        val currentTrack = _currentTrack.value
        if (currentQueue.isEmpty() || currentTrack == null) {
            val started = QueueWindowSync.insertAddToQueue(emptyList(), -1, 0, playable)
            if (started.insertedCount == 0) return 0
            playTrack(
                track = started.queue.first(),
                contextQueue = started.queue,
                startIndex = 0,
            )
            return started.insertedCount
        }

        val currIdx = _currentIndex.value.takeIf { it in currentQueue.indices }
            ?: currentQueue.indexOfFirst { it.id == currentTrack.id }.coerceAtLeast(0)
        val prevManual = _manualQueueCount.value
        val result = QueueWindowSync.insertAddToQueue(currentQueue, currIdx, prevManual, playable)
        if (result.insertedCount == 0) return 0

        _queue.value = result.queue
        _currentIndex.value = result.currentIndex
        _manualQueueCount.value = result.manualQueueCount
        autoplaySession.addToBlacklist(playable.map { it.id })

        if (_shuffleEnabled.value && originalQueueSnapshot != null) {
            val snap = originalQueueSnapshot!!
            val snapIdx = snap.indexOfFirst { it.id == currentTrack.id }.coerceAtLeast(0)
            originalQueueSnapshot = QueueWindowSync.insertAddToQueue(
                snap,
                snapIdx,
                prevManual,
                playable,
            ).queue
        }

        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to result.queue.map { it.id }))
            return result.insertedCount
        }
        syncExoPlayerQueuePreservingCurrent()
        syncQueueWithBackend(result.currentIndex, result.queue)
        broadcastStateToWs()
        return result.insertedCount
    }

    fun playNext(track: Track): Int = playNext(listOf(track))

    fun playNext(tracks: List<Track>): Int {
        val playable = tracks.filter(::canEnqueueForCurrentMode)
        if (playable.isEmpty()) return 0

        playable.forEach { if (!isStubTrack(it)) trackMetadataCache[it.id] = it }

        val currentQueue = _queue.value
        val currentTrack = _currentTrack.value
        if (currentQueue.isEmpty() || currentTrack == null) {
            val started = QueueWindowSync.insertPlayNext(emptyList(), -1, playable, 0)
            if (started.insertedCount == 0) return 0
            playTrack(
                track = started.queue.first(),
                contextQueue = started.queue,
                startIndex = 0,
            )
            return started.insertedCount
        }

        val currIdx = _currentIndex.value.takeIf { it in currentQueue.indices }
            ?: currentQueue.indexOfFirst { it.id == currentTrack.id }.coerceAtLeast(0)
        val prevManual = _manualQueueCount.value
        val result = QueueWindowSync.insertPlayNext(currentQueue, currIdx, playable, prevManual)
        if (result.insertedCount == 0) return 0

        _queue.value = result.queue
        _currentIndex.value = result.currentIndex
        _manualQueueCount.value = result.manualQueueCount
        autoplaySession.addToBlacklist(playable.map { it.id })

        if (_shuffleEnabled.value && originalQueueSnapshot != null) {
            val snap = originalQueueSnapshot!!
            val snapIdx = snap.indexOfFirst { it.id == currentTrack.id }.coerceAtLeast(0)
            originalQueueSnapshot = QueueWindowSync.insertPlayNext(
                snap,
                snapIdx,
                playable,
                prevManual,
            ).queue
        }

        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to result.queue.map { it.id }))
            return result.insertedCount
        }

        syncExoPlayerQueuePreservingCurrent()
        syncQueueWithBackend(result.currentIndex, result.queue)
        broadcastStateToWs()
        return result.insertedCount
    }

    fun clearManualQueue(): Int {
        val currentQueue = _queue.value
        val currentTrack = _currentTrack.value ?: return 0
        if (currentQueue.isEmpty()) return 0

        val currIdx = _currentIndex.value.takeIf { it in currentQueue.indices }
            ?: currentQueue.indexOfFirst { it.id == currentTrack.id }.takeIf { it >= 0 }
            ?: return 0
        val result = QueueWindowSync.clearManualQueueItems(currentQueue, currIdx, _manualQueueCount.value)
        if (result.removedCount == 0) return 0

        if (_shuffleEnabled.value && originalQueueSnapshot != null) {
            val removedSet = result.removedIds.toSet()
            originalQueueSnapshot = originalQueueSnapshot!!.filter {
                it.id == currentTrack.id || it.id !in removedSet
            }
        }

        _queue.value = result.queue
        _currentIndex.value = result.currentIndex
        _manualQueueCount.value = 0

        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to result.queue.map { it.id }))
            return result.removedCount
        }
        syncExoPlayerQueuePreservingCurrent()
        syncQueueWithBackend(result.currentIndex, result.queue)
        broadcastStateToWs()
        return result.removedCount
    }

    fun playQueueIndex(index: Int, fromRemoteCommand: Boolean = false) {
        val queue = _queue.value
        if (index !in queue.indices) return
        val oldIdx = _currentIndex.value
        _manualQueueCount.value = QueueWindowSync.adjustManualQueueOnIndexChange(
            oldIndex = oldIdx,
            newIndex = index,
            manualQueueCount = _manualQueueCount.value,
            queueSize = queue.size,
        )
        _currentIndex.value = index
        val targetTrack = queue[index]
        _currentTrack.value = targetTrack
        _isLiked.value = _likedTrackIds.value.contains(targetTrack.id)
        _playbackPosition.value = 0L
        _duration.value = ((targetTrack.duration ?: 0.0) * 1000.0).toLong()
        _isPlaying.value = true
        if (autoplaySession.isAutoplayTrack(targetTrack.id)) {
            _playbackSource.value = null
        }
        resetAndStartActivePlay(targetTrack, _playbackSource.value?.type)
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
        maybePrefetchAutoplay()
    }

    fun removeFromQueue(index: Int) {
        val currentList = _queue.value
        if (index !in currentList.indices || currentList.size <= 1) return
        val oldIdx = _currentIndex.value
        val list = currentList.toMutableList()
        list.removeAt(index)
        val newIdx = if (index < oldIdx) {
            oldIdx - 1
        } else {
            oldIdx.coerceAtMost(list.size - 1)
        }
        _manualQueueCount.value = QueueWindowSync.adjustManualQueueOnRemove(
            currentIndex = oldIdx,
            removedIndex = index,
            manualQueueCount = _manualQueueCount.value,
            prevQueueSize = currentList.size,
        )
        _queue.value = list
        _currentIndex.value = newIdx
        if (isController) {
            val ids = list.map { it.id }
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to ids))
            if (index == oldIdx) {
                val targetTrack = list[newIdx]
                applyOptimisticTrackSwitch(list, newIdx)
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
        if (index == oldIdx) {
            playQueueIndex(newIdx)
            return
        }
        syncExoPlayerQueuePreservingCurrent()
        syncQueueWithBackend(newIdx, list)
        broadcastStateToWs()
        maybePrefetchAutoplay()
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
        _manualQueueCount.value = QueueWindowSync.adjustManualQueueOnMove(
            currentIndex = currIdx,
            newCurrentIndex = newIdx,
            fromIndex = fromIndex,
            toIndex = toIndex,
            manualQueueCount = _manualQueueCount.value,
            queueSize = mutable.size,
        )
        _queue.value = mutable
        _currentIndex.value = newIdx
        if (isController) {
            wsClient.sendCommand("REORDER_QUEUE", mapOf("queue" to mutable.map { it.id }))
            return
        }
        syncExoPlayerQueuePreservingCurrent()
        syncQueueWithBackend(newIdx, mutable)
        broadcastStateToWs()
        maybePrefetchAutoplay()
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

    private fun broadcastStateToWs(force: Boolean = false) {
        if (isController) return
        if (!force && System.currentTimeMillis() < suppressBroadcastUntilMs) return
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
            repeatMode = repeatModeToWire(_repeatMode.value),
            shuffleEnabled = _shuffleEnabled.value,
        )
    }

    fun release() {
        cancelStreamPrefetch()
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
