package com.nocturnus.app.ui.screens.external

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.ExternalAlbumDetail
import com.nocturnus.app.data.model.ExternalAlbumTrack
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

@Immutable
data class ExternalAlbumUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val detail: ExternalAlbumDetail? = null,
    val submittingAlbum: Boolean = false,
    val albumQueued: Boolean = false,
    val submittingTrackIds: Set<String> = emptySet(),
    val queuedTrackIds: Set<String> = emptySet(),
)

class ExternalAlbumViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ExternalAlbumUiState())
    val uiState: StateFlow<ExternalAlbumUiState> = _uiState.asStateFlow()

    private var currentExternalId: String? = null
    private var pollingJob: Job? = null

    fun load(externalId: String, silent: Boolean = false) {
        if (externalId.isBlank()) return
        currentExternalId = externalId
        if (!silent) {
            _uiState.update { it.copy(isLoading = true, error = null) }
        }
        viewModelScope.launch {
            repository.getExternalAlbum(externalId)
                .onSuccess { detail ->
                    _uiState.update {
                        it.copy(
                            isLoading = false,
                            error = null,
                            detail = detail,
                            albumQueued = false,
                            queuedTrackIds = emptySet(),
                        )
                    }
                    syncPolling()
                }
                .onFailure { err ->
                    if (!silent) {
                        _uiState.update {
                            it.copy(
                                isLoading = false,
                                error = err.message ?: "Álbum não encontrado no catálogo externo.",
                            )
                        }
                    }
                }
        }
    }

    fun downloadAlbum() {
        val state = _uiState.value
        val detail = state.detail ?: return
        if (state.submittingAlbum) return
        val status = if (state.albumQueued) "queued" else detail.album.downloadStatus
        if (status == "queued" || status == "downloading" || status == "downloaded") return

        _uiState.update { it.copy(submittingAlbum = true) }
        viewModelScope.launch {
            val fallbackQuery = "${detail.album.artist} ${detail.album.title}".trim().ifBlank { null }
            val ok = repository.downloadAlbum(
                spotifyAlbumId = detail.album.spotifyId,
                query = fallbackQuery,
                externalId = detail.album.externalId,
            )
            _uiState.update {
                it.copy(
                    submittingAlbum = false,
                    albumQueued = if (ok) true else it.albumQueued,
                )
            }
            if (ok) {
                currentExternalId?.let { id -> load(id, silent = true) }
            }
        }
    }

    fun downloadTrack(track: ExternalAlbumTrack) {
        val state = _uiState.value
        val detail = state.detail ?: return
        if (track.externalId in state.submittingTrackIds) return
        val status = if (track.externalId in state.queuedTrackIds) "queued" else track.downloadStatus
        if (status == "queued" || status == "downloading" || status == "downloaded") return

        _uiState.update { it.copy(submittingTrackIds = it.submittingTrackIds + track.externalId) }
        viewModelScope.launch {
            val payload = buildMap<String, Any> {
                put("artist", track.artist.ifBlank { detail.album.artist })
                put("title", track.title)
                if (detail.album.title.isNotBlank()) put("album", detail.album.title)
                track.isrc?.takeIf { it.isNotBlank() }?.let { put("isrc", it) }
                track.duration?.let { put("duration", it) }
                detail.album.image?.takeIf { it.isNotBlank() }?.let { put("albumCoverUrl", it) }
            }
            val ok = repository.downloadTrack(payload)
            _uiState.update {
                it.copy(
                    submittingTrackIds = it.submittingTrackIds - track.externalId,
                    queuedTrackIds = if (ok) it.queuedTrackIds + track.externalId else it.queuedTrackIds,
                )
            }
            if (ok) {
                currentExternalId?.let { id -> load(id, silent = true) }
            }
        }
    }

    private fun syncPolling() {
        val state = _uiState.value
        val detail = state.detail
        val hasActive = state.albumQueued ||
            state.queuedTrackIds.isNotEmpty() ||
            detail?.album?.downloadStatus == "queued" ||
            detail?.album?.downloadStatus == "downloading" ||
            (detail?.tracks?.any { it.downloadStatus == "queued" || it.downloadStatus == "downloading" } == true)

        if (!hasActive) {
            pollingJob?.cancel()
            pollingJob = null
            return
        }
        if (pollingJob?.isActive == true) return
        pollingJob = viewModelScope.launch {
            while (isActive) {
                delay(5000L)
                val id = currentExternalId ?: break
                repository.getExternalAlbum(id).onSuccess { fresh ->
                    _uiState.update {
                        it.copy(
                            detail = fresh,
                            albumQueued = false,
                            queuedTrackIds = emptySet(),
                        )
                    }
                    val stillActive = fresh.album.downloadStatus == "queued" ||
                        fresh.album.downloadStatus == "downloading" ||
                        fresh.tracks.any { it.downloadStatus == "queued" || it.downloadStatus == "downloading" }
                    if (!stillActive) {
                        pollingJob?.cancel()
                    }
                }
            }
            pollingJob = null
        }
    }

    override fun onCleared() {
        super.onCleared()
        pollingJob?.cancel()
    }
}
