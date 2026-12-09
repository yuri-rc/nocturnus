package com.nocturnus.app.ui.screens.playlists

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class PlaylistDetailUiState(
    val playlist: Playlist? = null,
    val tracks: List<Track> = emptyList(),
    val filterQuery: String = "",
    val isLoading: Boolean = true,
    val error: String? = null,
) {
    val filteredTracks: List<Track>
        get() {
            val q = filterQuery.trim().lowercase()
            if (q.isEmpty()) return tracks
            return tracks.filter { track ->
                track.title.lowercase().contains(q) ||
                    track.displayArtist.lowercase().contains(q) ||
                    track.displayAlbum.lowercase().contains(q)
            }
        }
}

class PlaylistDetailViewModel(
    private val playlistId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(PlaylistDetailUiState())
    val uiState: StateFlow<PlaylistDetailUiState> = _uiState.asStateFlow()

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
            val hasContent = _uiState.value.playlist != null || _uiState.value.tracks.isNotEmpty()
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            try {
                val playlist = repository.getPlaylist(playlistId)
                _uiState.value = _uiState.value.copy(
                    playlist = playlist,
                    tracks = playlist?.tracks.orEmpty(),
                    isLoading = false,
                    error = if (playlist == null) "Playlist não encontrada" else null,
                )
                tracker.markFetchCompleted(capturedSnapshot)
            } catch (e: Exception) {
                if (!silent || !hasContent) {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        error = e.message ?: "Erro ao carregar playlist",
                    )
                }
            }
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    companion object {
        val DOMAINS = setOf(DataDomain.PLAYLISTS)

        fun factory(playlistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return PlaylistDetailViewModel(playlistId) as T
                }
            }
    }
}
