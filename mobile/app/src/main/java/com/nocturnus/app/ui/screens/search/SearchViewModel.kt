package com.nocturnus.app.ui.screens.search

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.AlbumRef
import com.nocturnus.app.data.model.ArtistRef
import com.nocturnus.app.data.model.DownloadSession
import com.nocturnus.app.data.model.SearchItem
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class DownloadItemState {
    IDLE,
    SUBMITTING,
    QUEUED,
    DOWNLOADING,
    DOWNLOADED,
    ERROR,
}

@Immutable
data class LocalSearchTrack(
    val item: SearchItem.TrackItem,
    val track: Track,
)

@Immutable
data class SearchUiState(
    val query: String = "",
    val isLoading: Boolean = false,
    val isLoadingExternal: Boolean = false,
    val error: String? = null,
    val localArtists: List<SearchItem.ArtistItem> = emptyList(),
    val localAlbums: List<SearchItem.AlbumItem> = emptyList(),
    val localTracks: List<LocalSearchTrack> = emptyList(),
    val localSectionOrder: List<SearchSectionKey> = SearchSectionKey.DEFAULT_ORDER,
    val externalArtists: List<SearchItem.ArtistItem> = emptyList(),
    val externalAlbums: List<SearchItem.AlbumItem> = emptyList(),
    val externalTracks: List<SearchItem.TrackItem> = emptyList(),
    val externalSectionOrder: List<SearchSectionKey> = SearchSectionKey.DEFAULT_ORDER,
    val submittingKeys: Set<String> = emptySet(),
    val queuedKeys: Set<String> = emptySet(),
    val errorKeys: Set<String> = emptySet(),
    val sessionStatusMap: Map<String, DownloadItemState> = emptyMap(),
)

class SearchViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(SearchUiState())
    val uiState: StateFlow<SearchUiState> = _uiState.asStateFlow()

    private var localSearchJob: Job? = null
    private var externalSearchJob: Job? = null
    private var pollingJob: Job? = null

    fun onQueryChange(newQuery: String, isServerReachable: Boolean = true) {
        localSearchJob?.cancel()
        externalSearchJob?.cancel()
        val trimmed = newQuery.trim()
        if (trimmed.isEmpty()) {
            pollingJob?.cancel()
            _uiState.update {
                it.copy(
                    query = newQuery,
                    isLoading = false,
                    isLoadingExternal = false,
                    error = null,
                    localArtists = emptyList(),
                    localAlbums = emptyList(),
                    localTracks = emptyList(),
                    localSectionOrder = SearchSectionKey.DEFAULT_ORDER,
                    externalArtists = emptyList(),
                    externalAlbums = emptyList(),
                    externalTracks = emptyList(),
                    externalSectionOrder = SearchSectionKey.DEFAULT_ORDER,
                    queuedKeys = emptySet(),
                    errorKeys = emptySet(),
                    sessionStatusMap = emptyMap(),
                )
            }
            return
        }

        _uiState.update {
            it.copy(
                query = newQuery,
                isLoading = true,
                isLoadingExternal = isServerReachable,
                error = null,
                localArtists = emptyList(),
                localAlbums = emptyList(),
                localTracks = emptyList(),
                externalArtists = emptyList(),
                externalAlbums = emptyList(),
                externalTracks = emptyList(),
                queuedKeys = emptySet(),
                errorKeys = emptySet(),
            )
        }

        localSearchJob = viewModelScope.launch {
            delay(180L)
            executeLocalSearch(trimmed)
        }

        if (isServerReachable) {
            externalSearchJob = viewModelScope.launch {
                delay(450L)
                executeExternalSearch(trimmed)
            }
        }
    }

    fun submitSearch(isServerReachable: Boolean = true) {
        val trimmed = _uiState.value.query.trim()
        if (trimmed.isEmpty()) return
        localSearchJob?.cancel()
        externalSearchJob?.cancel()
        _uiState.update {
            it.copy(
                isLoading = true,
                isLoadingExternal = isServerReachable,
                error = null,
            )
        }
        localSearchJob = viewModelScope.launch {
            executeLocalSearch(trimmed)
        }
        if (isServerReachable) {
            externalSearchJob = viewModelScope.launch {
                executeExternalSearch(trimmed)
            }
        }
    }

    fun playLocalTrack(
        item: SearchItem.TrackItem,
        playbackManager: PlaybackManager,
    ) {
        val trackId = item.id?.takeIf { it.isNotBlank() } ?: return
        viewModelScope.launch {
            val fullTrack = repository.getTrack(trackId) ?: item.toTrack()
            playbackManager.playTrack(
                track = fullTrack,
                contextQueue = listOf(fullTrack),
                startIndex = 0,
                source = PlaybackSource(type = "search", id = "search"),
            )
        }
    }

    fun externalItemKey(item: SearchItem): String = when (item) {
        is SearchItem.AlbumItem -> "album:${item.externalId ?: "${item.artist}::${item.title}"}"
        is SearchItem.TrackItem -> "track:${item.isrc ?: item.externalId ?: "${item.artist}::${item.title}"}"
        is SearchItem.ArtistItem -> "artist:${item.name}"
    }

    fun resolveDownloadState(
        item: SearchItem,
        state: SearchUiState = _uiState.value,
    ): DownloadItemState {
        if (item is SearchItem.ArtistItem) return DownloadItemState.IDLE
        val key = externalItemKey(item)
        if (key in state.submittingKeys) return DownloadItemState.SUBMITTING
        if (key in state.errorKeys) return DownloadItemState.ERROR

        when (item) {
            is SearchItem.AlbumItem -> {
                val live = state.sessionStatusMap["album:${norm(item.artist)}::${norm(item.title)}"]
                if (live != null) return live
            }

            is SearchItem.TrackItem -> {
                val liveIsrc = item.isrc?.takeIf { it.isNotBlank() }?.let {
                    state.sessionStatusMap["isrc:${norm(it)}"]
                }
                val liveKey = state.sessionStatusMap["track:${norm(item.artist)}::${norm(item.title)}"]
                val live = liveIsrc ?: liveKey
                if (live != null) return live
            }

            is SearchItem.ArtistItem -> Unit
        }

        if (key in state.queuedKeys) return DownloadItemState.QUEUED

        val backendStatus = when (item) {
            is SearchItem.AlbumItem -> item.downloadStatus
            is SearchItem.TrackItem -> item.downloadStatus
            is SearchItem.ArtistItem -> null
        }

        return when (backendStatus) {
            "downloading" -> DownloadItemState.DOWNLOADING
            "queued" -> DownloadItemState.QUEUED
            "downloaded" -> DownloadItemState.DOWNLOADED
            else -> DownloadItemState.IDLE
        }
    }

    fun triggerExternalDownload(item: SearchItem) {
        if (item is SearchItem.ArtistItem) return
        val key = externalItemKey(item)
        val currentState = resolveDownloadState(item)
        if (
            currentState == DownloadItemState.SUBMITTING ||
            currentState == DownloadItemState.QUEUED ||
            currentState == DownloadItemState.DOWNLOADING ||
            currentState == DownloadItemState.DOWNLOADED
        ) {
            return
        }

        _uiState.update {
            it.copy(
                submittingKeys = it.submittingKeys + key,
                errorKeys = it.errorKeys - key,
            )
        }

        viewModelScope.launch {
            val success = when (item) {
                is SearchItem.AlbumItem -> {
                    val fallbackQuery = "${item.artist} ${item.title}".trim()
                    repository.downloadAlbum(
                        query = fallbackQuery.ifBlank { null },
                        externalId = item.externalId,
                    )
                }

                is SearchItem.TrackItem -> {
                    val payload = buildMap<String, Any> {
                        put("artist", item.artist)
                        put("title", item.title)
                        item.album?.takeIf { it.isNotBlank() }?.let { put("album", it) }
                        item.isrc?.takeIf { it.isNotBlank() }?.let { put("isrc", it) }
                        item.duration?.let { put("duration", it) }
                        item.cover?.takeIf { it.isNotBlank() }?.let { put("albumCoverUrl", it) }
                    }
                    repository.downloadTrack(payload)
                }

                is SearchItem.ArtistItem -> false
            }

            _uiState.update {
                if (success) {
                    it.copy(
                        submittingKeys = it.submittingKeys - key,
                        queuedKeys = it.queuedKeys + key,
                    )
                } else {
                    it.copy(
                        submittingKeys = it.submittingKeys - key,
                        errorKeys = it.errorKeys + key,
                    )
                }
            }
            syncPolling()
        }
    }

    private suspend fun executeLocalSearch(trimmedQuery: String) {
        repository.searchLocal(trimmedQuery)
            .onSuccess { localPayload ->
                val localArtists = localPayload.items.filterIsInstance<SearchItem.ArtistItem>()
                val localAlbums = localPayload.items.filterIsInstance<SearchItem.AlbumItem>()
                val localTracks = localPayload.items.filterIsInstance<SearchItem.TrackItem>()
                    .map { LocalSearchTrack(item = it, track = it.toTrack()) }
                val localOrder = SearchSectionKey.normalizeOrder(localPayload.sectionOrder)

                _uiState.update {
                    it.copy(
                        isLoading = false,
                        error = null,
                        localArtists = localArtists,
                        localAlbums = localAlbums,
                        localTracks = localTracks,
                        localSectionOrder = localOrder,
                    )
                }
            }
            .onFailure { err ->
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        error = err.message ?: "Não foi possível realizar a busca.",
                        localArtists = emptyList(),
                        localAlbums = emptyList(),
                        localTracks = emptyList(),
                    )
                }
            }
    }

    private suspend fun executeExternalSearch(trimmedQuery: String) {
        repository.searchExternal(trimmedQuery)
            .onSuccess { externalPayload ->
                val externalArtists = externalPayload.items.filterIsInstance<SearchItem.ArtistItem>()
                val externalAlbums = externalPayload.items.filterIsInstance<SearchItem.AlbumItem>()
                val externalTracks = externalPayload.items.filterIsInstance<SearchItem.TrackItem>()
                val externalOrder = SearchSectionKey.normalizeOrder(externalPayload.sectionOrder)

                _uiState.update {
                    it.copy(
                        isLoadingExternal = false,
                        externalArtists = externalArtists,
                        externalAlbums = externalAlbums,
                        externalTracks = externalTracks,
                        externalSectionOrder = externalOrder,
                        queuedKeys = emptySet(),
                        errorKeys = emptySet(),
                    )
                }
                syncPolling()
            }
            .onFailure {
                _uiState.update { it.copy(isLoadingExternal = false) }
            }
    }

    private fun hasActiveDownloads(state: SearchUiState): Boolean {
        if (state.query.isBlank()) return false
        if (state.queuedKeys.isNotEmpty()) return true
        return state.externalAlbums.any {
            it.downloadStatus == "queued" || it.downloadStatus == "downloading"
        } || state.externalTracks.any {
            it.downloadStatus == "queued" || it.downloadStatus == "downloading"
        }
    }

    private fun syncPolling() {
        val state = _uiState.value
        if (!hasActiveDownloads(state)) {
            pollingJob?.cancel()
            pollingJob = null
            return
        }
        if (pollingJob?.isActive == true) return

        pollingJob = viewModelScope.launch {
            while (isActive) {
                val current = _uiState.value
                val trimmed = current.query.trim()
                if (trimmed.isEmpty()) break

                try {
                    val sessions = repository.getDownloadSessions()
                    val statusMap = buildSessionStatusMap(sessions)
                    val stillActive = sessions.any { it.pending > 0 || it.running > 0 }

                    _uiState.update { it.copy(sessionStatusMap = statusMap) }

                    if (!stillActive) {
                        repository.searchExternal(trimmed).onSuccess { externalPayload ->
                            val extArtists = externalPayload.items.filterIsInstance<SearchItem.ArtistItem>()
                            val extAlbums = externalPayload.items.filterIsInstance<SearchItem.AlbumItem>()
                            val extTracks = externalPayload.items.filterIsInstance<SearchItem.TrackItem>()
                            _uiState.update {
                                it.copy(
                                    externalArtists = extArtists,
                                    externalAlbums = extAlbums,
                                    externalTracks = extTracks,
                                    queuedKeys = emptySet(),
                                    sessionStatusMap = emptyMap(),
                                )
                            }
                        }
                        break
                    }
                } catch (_: Exception) {
                    // Ignora falhas transitórias durante polling
                }

                delay(3000L)
            }
            pollingJob = null
        }
    }

    private fun buildSessionStatusMap(sessions: List<DownloadSession>): Map<String, DownloadItemState> {
        val map = mutableMapOf<String, DownloadItemState>()
        for (s in sessions) {
            if (s.running == 0 && s.pending == 0) continue
            val albumStatus = if (s.running > 0) DownloadItemState.DOWNLOADING else DownloadItemState.QUEUED
            if (s.artist.isNotBlank() && s.title.isNotBlank()) {
                map["album:${norm(s.artist)}::${norm(s.title)}"] = albumStatus
            }
            for (t in s.tracks) {
                if (t.status != "running" && t.status != "pending") continue
                val trackStatus = if (t.status == "running") DownloadItemState.DOWNLOADING else DownloadItemState.QUEUED
                if (!t.isrc.isNullOrBlank()) {
                    map["isrc:${norm(t.isrc)}"] = trackStatus
                }
                if (t.artist.isNotBlank() && t.title.isNotBlank()) {
                    map["track:${norm(t.artist)}::${norm(t.title)}"] = trackStatus
                }
            }
        }
        return map
    }

    private fun norm(value: String?): String = value.orEmpty().trim().lowercase()

    override fun onCleared() {
        super.onCleared()
        localSearchJob?.cancel()
        externalSearchJob?.cancel()
        pollingJob?.cancel()
    }
}

fun SearchItem.TrackItem.toTrack(): Track = Track(
    id = id.orEmpty(),
    title = title,
    duration = duration,
    isrc = isrc,
    coverPath = cover,
    album = AlbumRef(
        id = albumId.orEmpty(),
        title = album ?: "Álbum",
        artist = ArtistRef(name = artist),
    ),
    artist = ArtistRef(name = artist),
)
