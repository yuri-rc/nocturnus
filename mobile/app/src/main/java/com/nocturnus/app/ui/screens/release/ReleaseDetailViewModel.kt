package com.nocturnus.app.ui.screens.release

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.ReleaseDetail
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class ReleaseDetailUiState(
    val release: ReleaseDetail? = null,
    val isLoading: Boolean = true,
    val isSubmittingAlbum: Boolean = false,
    val submittingTrackIds: Set<String> = emptySet(),
    val isDismissing: Boolean = false,
    val error: String? = null,
) {
    val shouldPoll: Boolean
        get() {
            val rel = release ?: return false
            if (rel.status == "downloading") return true
            return rel.tracks.any {
                it.downloadStatus == "pending" || it.downloadStatus == "running"
            }
        }
}

class ReleaseDetailViewModel(
    private val releaseId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ReleaseDetailUiState())
    val uiState: StateFlow<ReleaseDetailUiState> = _uiState.asStateFlow()

    private var seenSent = false
    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 30_000L,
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

    fun load(
        silent: Boolean = false,
    ) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            val hasContent = _uiState.value.release != null
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            val detail = repository.getRelease(releaseId)
            if (detail != null) {
                _uiState.value = _uiState.value.copy(
                    release = detail,
                    isLoading = false,
                    error = null,
                )
                tracker.markFetchCompleted(capturedSnapshot)
            } else if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = "Lançamento não encontrado",
                )
            }
        }
    }

    fun markSeenIfNeeded(onMarkedSeen: () -> Unit) {
        val rel = _uiState.value.release ?: return
        if (rel.isSeen || seenSent) return
        seenSent = true
        viewModelScope.launch {
            if (repository.markReleaseSeen(rel.id)) {
                onMarkedSeen()
            }
        }
    }

    fun downloadAlbum(onFeedback: (String) -> Unit) {
        val rel = _uiState.value.release ?: return
        if (_uiState.value.isSubmittingAlbum) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSubmittingAlbum = true)
            val ok = repository.downloadRelease(rel.id)
            _uiState.value = _uiState.value.copy(isSubmittingAlbum = false)
            if (ok) {
                onFeedback("Lançamento adicionado à fila do servidor")
                load(silent = true)
            } else {
                onFeedback("Não foi possível iniciar o download no servidor")
            }
        }
    }

    fun downloadTrack(trackId: String, trackTitle: String, onFeedback: (String) -> Unit) {
        val rel = _uiState.value.release ?: return
        if (_uiState.value.submittingTrackIds.contains(trackId)) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds + trackId,
            )
            val ok = repository.downloadReleaseTrack(rel.id, trackId)
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds - trackId,
            )
            if (ok) {
                onFeedback("\"$trackTitle\" adicionada à fila do servidor")
                load(silent = true)
            } else {
                onFeedback("Não foi possível baixar \"$trackTitle\"")
            }
        }
    }

    fun dismiss(onSuccess: () -> Unit, onFeedback: (String) -> Unit) {
        val rel = _uiState.value.release ?: return
        if (_uiState.value.isDismissing) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isDismissing = true)
            val ok = repository.dismissRelease(rel.id)
            _uiState.value = _uiState.value.copy(isDismissing = false)
            if (ok) {
                onSuccess()
            } else {
                onFeedback("Erro ao dispensar lançamento")
            }
        }
    }

    companion object {
        val DOMAINS = setOf(DataDomain.RELEASES, DataDomain.LIBRARY)

        fun factory(releaseId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return ReleaseDetailViewModel(releaseId) as T
                }
            }
    }
}
