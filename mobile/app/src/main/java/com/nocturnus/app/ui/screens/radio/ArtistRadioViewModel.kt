package com.nocturnus.app.ui.screens.radio

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.ArtistRadio
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.text.Normalizer

data class ArtistRadioUiState(
    val artist: Artist? = null,
    val radio: ArtistRadio? = null,
    val tracks: List<Track> = emptyList(),
    val isLoading: Boolean = true,
    val isSubmitting: Boolean = false,
    val isSavingPlaylist: Boolean = false,
    val error: String? = null,
)

class ArtistRadioViewModel(
    private val artistId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ArtistRadioUiState())
    val uiState: StateFlow<ArtistRadioUiState> = _uiState.asStateFlow()

    init {
        load(silent = false)
    }

    fun load(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            try {
                val currentArtist = _uiState.value.artist
                val (artist, radioResp) = coroutineScope {
                    val artistDeferred = async {
                        currentArtist ?: repository.getArtist(artistId)
                    }
                    val radioDeferred = async {
                        repository.getArtistRadio(artistId)
                    }
                    Pair(artistDeferred.await(), radioDeferred.await())
                }
                _uiState.value = _uiState.value.copy(
                    artist = artist,
                    radio = radioResp.radio,
                    tracks = radioResp.tracks,
                    isLoading = false,
                    error = null,
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Erro ao carregar rádio",
                )
            }
        }
    }

    fun generateRadio(onMessage: (String) -> Unit) {
        if (_uiState.value.isSubmitting) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSubmitting = true)
            val result = repository.generateArtistRadio(artistId)
            result.onSuccess { resp ->
                _uiState.value = _uiState.value.copy(
                    radio = resp.radio,
                    tracks = resp.tracks,
                    isSubmitting = false,
                )
            }.onFailure { err ->
                _uiState.value = _uiState.value.copy(isSubmitting = false)
                if (err.message == "CONFLICT_409") {
                    onMessage("A rádio já está sendo gerada.")
                    load(silent = true)
                } else {
                    onMessage("Não foi possível gerar a rádio agora.")
                }
            }
        }
    }

    fun saveAsPlaylist(onMessage: (String) -> Unit) {
        if (_uiState.value.isSavingPlaylist || _uiState.value.tracks.isEmpty()) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSavingPlaylist = true)
            val result = repository.saveRadioAsPlaylist(artistId)
            _uiState.value = _uiState.value.copy(isSavingPlaylist = false)
            result.onSuccess { name ->
                onMessage("Playlist \"$name\" salva na biblioteca")
            }.onFailure {
                onMessage("Não foi possível salvar a rádio como playlist.")
            }
        }
    }

    fun removeBlockedArtistLocally(artistName: String) {
        val targetNorm = normalizeArtistName(artistName)
        if (targetNorm.isEmpty()) return
        _uiState.value = _uiState.value.copy(
            tracks = _uiState.value.tracks.filterNot {
                normalizeArtistName(it.displayArtist) == targetNorm
            },
        )
    }

    companion object {
        fun normalizeArtistName(raw: String): String {
            val nfd = Normalizer.normalize(raw.lowercase(), Normalizer.Form.NFD)
            return nfd
                .replace(Regex("[\\u0300-\\u036f]"), "")
                .replace(Regex("[^a-z0-9\\s]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
        }

        fun factory(artistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return ArtistRadioViewModel(artistId) as T
                }
            }
    }
}
