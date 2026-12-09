package com.nocturnus.app.ui.screens.artists

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

data class ArtistFavoritesUiState(
    val artist: Artist? = null,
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
                    track.displayAlbum.lowercase().contains(q) ||
                    track.displayArtist.lowercase().contains(q)
            }
        }

    val totalDurationSeconds: Long
        get() = tracks.sumOf { (it.duration ?: 0.0).toLong() }.coerceAtLeast(0L)
}

class ArtistFavoritesViewModel(
    private val artistId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ArtistFavoritesUiState())
    val uiState: StateFlow<ArtistFavoritesUiState> = _uiState.asStateFlow()

    init {
        load()
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect {
                        load(silent = true)
                    }
            }
        }
    }

    fun load(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            try {
                val (artist, tracks) = repository.getArtistFavorites(artistId)
                val resolvedArtist = artist ?: _uiState.value.artist
                _uiState.value = _uiState.value.copy(
                    artist = resolvedArtist,
                    tracks = tracks,
                    isLoading = false,
                    error = if (resolvedArtist == null && tracks.isEmpty()) {
                        "Artista não encontrado"
                    } else {
                        null
                    },
                )
                if (
                    artist != null &&
                    AppDependencies.isOfflineInitialized &&
                    AppDependencies.reachabilityMonitor.isServerReachable.value &&
                    ApiClient.userId.isNotBlank()
                ) {
                    AppDependencies.offlineDownloadManager.syncCollectionTracksIfNeeded(
                        userId = ApiClient.userId,
                        targetType = OfflineTargetType.ARTIST_FAVORITES,
                        targetId = artistId,
                        tracks = tracks,
                    )
                }
            } catch (e: Exception) {
                if (!silent) {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        error = e.message ?: "Erro ao carregar músicas curtidas",
                    )
                }
            }
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    fun removeTrackLocally(trackId: String) {
        _uiState.value = _uiState.value.copy(
            tracks = _uiState.value.tracks.filterNot { it.id == trackId },
        )
    }

    companion object {
        fun factory(artistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return ArtistFavoritesViewModel(artistId) as T
                }
            }
    }
}
