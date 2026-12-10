package com.nocturnus.app.ui.screens.album

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class DiscGroup(
    val discNumber: Int,
    val tracks: List<Track>,
)

fun groupTracksByDisc(tracks: List<Track>): List<DiscGroup> {
    if (tracks.isEmpty()) return emptyList()
    val grouped = linkedMapOf<Int, MutableList<Track>>()
    for (track in tracks) {
        val disc = track.discNumber.coerceAtLeast(1)
        grouped.getOrPut(disc) { mutableListOf() }.add(track)
    }
    return grouped.entries
        .sortedBy { it.key }
        .map { (disc, list) -> DiscGroup(discNumber = disc, tracks = list) }
}

fun filterPlayableTracks(tracks: List<Track>): List<Track> =
    tracks.filter { it.isPlayable }

data class AlbumDetailUiState(
    val album: Album? = null,
    val tracks: List<Track> = emptyList(),
    val filterQuery: String = "",
    val isLoading: Boolean = true,
    val isSavingLibrary: Boolean = false,
    val submittingTrackIds: Set<String> = emptySet(),
) {
    val filteredTracks: List<Track>
        get() {
            val q = filterQuery.trim().lowercase()
            if (q.isEmpty()) return tracks
            return tracks.filter { track ->
                track.title.lowercase().contains(q) ||
                    track.displayArtist.lowercase().contains(q)
            }
        }

    val discGroups: List<DiscGroup>
        get() = groupTracksByDisc(filteredTracks)

    val hasMultipleDiscs: Boolean
        get() = groupTracksByDisc(tracks).size > 1

    val playableTracks: List<Track>
        get() = filterPlayableTracks(tracks)

    val hasActiveDownloads: Boolean
        get() = tracks.any { track ->
            !track.isPlayable && (
                submittingTrackIds.contains(track.id) ||
                    track.downloadStatus == "queued" ||
                    track.downloadStatus == "downloading"
                )
        }
}

class AlbumDetailViewModel(
    private val albumId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(AlbumDetailUiState())
    val uiState: StateFlow<AlbumDetailUiState> = _uiState.asStateFlow()
    private var pollingJob: Job? = null

    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 60_000L,
        bus = AppDependencies.dataInvalidationBus,
    )
    private var activeLoadJob: Job? = null
    private var activeEpoch: Long = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch

    init {
        load(silent = false)
    }

    fun revalidateIfNeeded() {
        val isOnline = !AppDependencies.isOfflineInitialized ||
            AppDependencies.reachabilityMonitor.isServerReachable.value
        if (tracker.hasEpochChanged()) {
            load(silent = false)
            return
        }
        if (tracker.shouldRevalidate(isOnline)) {
            load(silent = tracker.hasLoadedOnce)
        }
    }

    fun load(silent: Boolean = false) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            val hasContent = _uiState.value.album != null || _uiState.value.tracks.isNotEmpty()
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }
            val (album, tracks) = repository.getAlbumWithTracks(albumId)
            _uiState.value = _uiState.value.copy(
                album = album,
                tracks = tracks,
                isLoading = false,
            )
            tracker.markFetchCompleted(capturedSnapshot)
            syncPolling()
        }
    }

    fun refreshSilent() {
        viewModelScope.launch {
            val (album, tracks) = repository.getAlbumWithTracks(albumId)
            _uiState.value = _uiState.value.copy(
                album = album ?: _uiState.value.album,
                tracks = tracks,
            )
            syncPolling()
        }
    }

    fun downloadTrackOnServer(trackId: String, onFeedback: (String) -> Unit = {}) {
        if (_uiState.value.submittingTrackIds.contains(trackId)) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds + trackId,
            )
            val ok = repository.downloadLibraryTrack(trackId)
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds - trackId,
            )
            if (ok) {
                onFeedback("Faixa adicionada à fila do servidor")
                refreshSilent()
            } else {
                onFeedback("Não foi possível enfileirar o download")
            }
        }
    }

    fun toggleSaveAlbum(
        onSuccess: (() -> Unit)? = null,
        onError: (String) -> Unit = {},
    ) {
        val current = _uiState.value.album ?: return
        if (_uiState.value.isSavingLibrary) return
        val nextSaved = !current.isSaved
        _uiState.value = _uiState.value.copy(
            album = current.copy(isSaved = nextSaved),
            isSavingLibrary = true,
        )
        viewModelScope.launch {
            val ok = if (nextSaved) {
                repository.saveAlbum(current.id)
            } else {
                repository.unsaveAlbum(current.id)
            }
            if (ok) {
                _uiState.value = _uiState.value.copy(isSavingLibrary = false)
                onSuccess?.invoke()
            } else {
                _uiState.value = _uiState.value.copy(
                    album = current,
                    isSavingLibrary = false,
                )
                onError("Não foi possível atualizar a biblioteca")
            }
        }
    }

    private fun syncPolling() {
        if (_uiState.value.hasActiveDownloads) {
            if (pollingJob?.isActive == true) return
            pollingJob = viewModelScope.launch {
                while (isActive && _uiState.value.hasActiveDownloads) {
                    delay(5000L)
                    val (album, tracks) = repository.getAlbumWithTracks(albumId)
                    _uiState.value = _uiState.value.copy(
                        album = album ?: _uiState.value.album,
                        tracks = tracks,
                    )
                }
            }
        } else {
            pollingJob?.cancel()
            pollingJob = null
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    override fun onCleared() {
        super.onCleared()
        pollingJob?.cancel()
    }

    companion object {
        val DOMAINS = setOf(DataDomain.LIBRARY)

        fun factory(albumId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AlbumDetailViewModel(albumId) as T
                }
            }
    }
}
