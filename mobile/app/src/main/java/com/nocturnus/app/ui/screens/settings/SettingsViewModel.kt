package com.nocturnus.app.ui.screens.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.BlockedArtist
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val blockedArtists: List<BlockedArtist> = emptyList(),
    val isLoading: Boolean = true,
    val unblockingNorm: String? = null,
    val libraryArtists: List<Artist> = emptyList(),
    val isLoadingArtists: Boolean = false,
    val isSyncingReleases: Boolean = false,
)

class SettingsViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    companion object {
        val DOMAINS = setOf(DataDomain.BLOCKED_ARTISTS)
    }

    private val _uiState = MutableStateFlow(SettingsUiState())
    val uiState: StateFlow<SettingsUiState> = _uiState.asStateFlow()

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

    fun load(silent: Boolean = false) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            val hasContent = _uiState.value.blockedArtists.isNotEmpty()
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }
            val list = repository.getBlockedArtists()
            _uiState.value = _uiState.value.copy(
                blockedArtists = list,
                isLoading = false,
                unblockingNorm = null,
            )
            tracker.markFetchCompleted(capturedSnapshot)
        }
    }

    fun loadLibraryArtists() {
        if (_uiState.value.isLoadingArtists) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoadingArtists = true)
            val artists = repository.getArtists()
            _uiState.value = _uiState.value.copy(
                libraryArtists = artists,
                isLoadingArtists = false,
            )
        }
    }

    fun syncArtistReleases(
        artistId: String,
        onResult: (String) -> Unit,
    ) {
        if (_uiState.value.isSyncingReleases) return
        _uiState.value = _uiState.value.copy(isSyncingReleases = true)
        viewModelScope.launch {
            repository.syncArtistReleases(artistId)
                .onSuccess { res ->
                    _uiState.value = _uiState.value.copy(isSyncingReleases = false)
                    val msg = if (res.insertedReleases > 0) {
                        "${res.insertedReleases} novo(s) lançamento(s) encontrado(s) para ${res.artistName}."
                    } else {
                        "Nenhum lançamento novo encontrado para ${res.artistName}."
                    }
                    onResult(msg)
                }
                .onFailure { err ->
                    _uiState.value = _uiState.value.copy(isSyncingReleases = false)
                    onResult(err.message ?: "Não foi possível verificar lançamentos agora.")
                }
        }
    }

    fun unblock(item: BlockedArtist) {
        if (_uiState.value.unblockingNorm != null) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(unblockingNorm = item.artistNameNorm)
            val ok = repository.unblockArtist(item.artistNameNorm)
            _uiState.value = _uiState.value.copy(
                blockedArtists = if (ok) {
                    _uiState.value.blockedArtists.filterNot {
                        it.artistNameNorm == item.artistNameNorm
                    }
                } else {
                    _uiState.value.blockedArtists
                },
                unblockingNorm = null,
            )
        }
    }
}
