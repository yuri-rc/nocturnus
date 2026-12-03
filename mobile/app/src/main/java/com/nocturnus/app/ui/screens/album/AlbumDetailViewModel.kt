package com.nocturnus.app.ui.screens.album

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class AlbumDetailUiState(
    val album: Album? = null,
    val tracks: List<Track> = emptyList(),
    val filterQuery: String = "",
    val isLoading: Boolean = true,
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
}

class AlbumDetailViewModel(
    private val albumId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(AlbumDetailUiState())
    val uiState: StateFlow<AlbumDetailUiState> = _uiState.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true)
            val (album, tracks) = repository.getAlbumWithTracks(albumId)
            _uiState.value = _uiState.value.copy(
                album = album,
                tracks = tracks,
                isLoading = false,
            )
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    companion object {
        fun factory(albumId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AlbumDetailViewModel(albumId) as T
                }
            }
    }
}
