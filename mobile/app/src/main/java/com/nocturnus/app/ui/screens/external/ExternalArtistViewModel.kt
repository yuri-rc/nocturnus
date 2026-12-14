package com.nocturnus.app.ui.screens.external

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.ExternalArtistAlbum
import com.nocturnus.app.data.model.ExternalArtistDetail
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

enum class ExternalArtistFilter {
    ALL,
    ALBUMS,
    SINGLES_EPS,
}

@Immutable
data class ExternalArtistUiState(
    val isLoading: Boolean = true,
    val isLoadingMore: Boolean = false,
    val error: String? = null,
    val detail: ExternalArtistDetail? = null,
    val nextCursor: String? = null,
    val hasMore: Boolean = false,
    val filter: ExternalArtistFilter = ExternalArtistFilter.ALL,
    val submittingIds: Set<String> = emptySet(),
    val queuedIds: Set<String> = emptySet(),
)

class ExternalArtistViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ExternalArtistUiState())
    val uiState: StateFlow<ExternalArtistUiState> = _uiState.asStateFlow()

    private var currentExternalId: String? = null
    private var pollingJob: Job? = null

    fun load(externalId: String, silent: Boolean = false) {
        if (externalId.isBlank()) return
        currentExternalId = externalId
        if (!silent) {
            _uiState.update { it.copy(isLoading = true, error = null) }
        }
        viewModelScope.launch {
            repository.getExternalArtist(externalId)
                .onSuccess { detail ->
                    _uiState.update { prev ->
                        val mergedDetail = if (silent && prev.detail != null) {
                            val byId = detail.albums.associateBy { it.externalId }
                            val mergedAlbums = detail.albums + prev.detail.albums.filter { it.externalId !in byId }
                            detail.copy(albums = mergedAlbums)
                        } else {
                            detail
                        }
                        val resolvedIds = detail.albums
                            .filter { !it.downloadStatus.isNullOrBlank() }
                            .mapTo(HashSet()) { it.externalId }
                        prev.copy(
                            isLoading = false,
                            error = null,
                            detail = mergedDetail,
                            nextCursor = if (silent) prev.nextCursor else detail.nextCursor,
                            hasMore = if (silent) prev.hasMore else detail.hasMore,
                            queuedIds = if (silent) prev.queuedIds - resolvedIds else emptySet(),
                        )
                    }
                    syncPolling()
                }
                .onFailure { err ->
                    if (!silent) {
                        _uiState.update {
                            it.copy(
                                isLoading = false,
                                error = err.message ?: "Artista não encontrado no catálogo externo.",
                            )
                        }
                    }
                }
        }
    }

    fun setFilter(filter: ExternalArtistFilter) {
        _uiState.update { it.copy(filter = filter) }
    }

    fun loadNextPage() {
        val state = _uiState.value
        val externalId = currentExternalId ?: return
        val cursor = state.nextCursor
        if (state.isLoadingMore || !state.hasMore || cursor.isNullOrBlank()) return

        _uiState.update { it.copy(isLoadingMore = true) }
        viewModelScope.launch {
            repository.getExternalArtist(externalId, cursor)
                .onSuccess { page ->
                    _uiState.update { prev ->
                        val currentDetail = prev.detail ?: page
                        val existingIds = currentDetail.albums.mapTo(HashSet()) { it.externalId }
                        val appended = page.albums.filter { it.externalId !in existingIds }
                        prev.copy(
                            isLoadingMore = false,
                            detail = currentDetail.copy(
                                albums = currentDetail.albums + appended,
                            ),
                            nextCursor = page.nextCursor,
                            hasMore = page.hasMore,
                        )
                    }
                }
                .onFailure {
                    _uiState.update { it.copy(isLoadingMore = false) }
                }
        }
    }

    fun downloadAlbum(album: ExternalArtistAlbum) {
        val state = _uiState.value
        if (album.externalId in state.submittingIds) return
        val status = if (album.externalId in state.queuedIds) "queued" else album.downloadStatus
        if (status == "queued" || status == "downloading" || status == "downloaded") return

        _uiState.update { it.copy(submittingIds = it.submittingIds + album.externalId) }
        viewModelScope.launch {
            val fallbackQuery = "${album.artist} ${album.title}".trim().ifBlank { null }
            val ok = repository.downloadAlbum(
                query = fallbackQuery,
                externalId = album.externalId,
            )
            _uiState.update {
                it.copy(
                    submittingIds = it.submittingIds - album.externalId,
                    queuedIds = if (ok) it.queuedIds + album.externalId else it.queuedIds,
                )
            }
            if (ok) {
                currentExternalId?.let { id -> load(id, silent = true) }
            }
        }
    }

    private fun syncPolling() {
        val state = _uiState.value
        val hasActive = state.queuedIds.isNotEmpty() || (state.detail?.albums?.any {
            it.downloadStatus == "queued" || it.downloadStatus == "downloading"
        } == true)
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
                repository.getExternalArtist(id).onSuccess { detail ->
                    _uiState.update { it.copy(detail = detail, queuedIds = emptySet()) }
                    val stillActive = detail.albums.any {
                        it.downloadStatus == "queued" || it.downloadStatus == "downloading"
                    }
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
