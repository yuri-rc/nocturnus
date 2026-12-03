package com.nocturnus.app.ui.screens.playlists

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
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

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val playlist = repository.getPlaylist(playlistId)
                _uiState.value = _uiState.value.copy(
                    playlist = playlist,
                    tracks = playlist?.tracks.orEmpty(),
                    isLoading = false,
                    error = if (playlist == null) "Playlist não encontrada" else null,
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Erro ao carregar playlist",
                )
            }
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    companion object {
        fun factory(playlistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return PlaylistDetailViewModel(playlistId) as T
                }
            }
    }
}
