package com.nocturnus.app.ui.screens.artists

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.ReleaseItem
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

data class ArtistDetailUiState(
    val artist: Artist? = null,
    val releases: List<ReleaseItem> = emptyList(),
    val isLoading: Boolean = true,
    val error: String? = null,
)

class ArtistDetailViewModel(
    private val artistId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ArtistDetailUiState())
    val uiState: StateFlow<ArtistDetailUiState> = _uiState.asStateFlow()

    init {
        load()
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect {
                        load()
                    }
            }
        }
    }

    fun load() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val artistDeferred = async { repository.getArtist(artistId) }
                val releasesDeferred = async {
                    repository.getReleases(scope = "all", artistId = artistId)
                }
                val artist = artistDeferred.await()
                val releases = releasesDeferred.await()
                _uiState.value = ArtistDetailUiState(
                    artist = artist,
                    releases = releases,
                    isLoading = false,
                    error = if (artist == null) "Artista não encontrado" else null,
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Erro ao carregar artista",
                )
            }
        }
    }

    companion object {
        fun factory(artistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return ArtistDetailViewModel(artistId) as T
                }
            }
    }
}
