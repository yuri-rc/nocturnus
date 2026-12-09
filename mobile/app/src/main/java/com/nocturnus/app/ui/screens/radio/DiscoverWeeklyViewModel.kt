package com.nocturnus.app.ui.screens.radio

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.model.WeeklyDiscovery
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import java.text.Normalizer

data class DiscoverWeeklyUiState(
    val discovery: WeeklyDiscovery? = null,
    val tracks: List<Track> = emptyList(),
    val isLoading: Boolean = true,
    val isSavingPlaylist: Boolean = false,
)

class DiscoverWeeklyViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(DiscoverWeeklyUiState())
    val uiState: StateFlow<DiscoverWeeklyUiState> = _uiState.asStateFlow()

    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 60_000L,
        bus = AppDependencies.dataInvalidationBus,
    )
    private var activeLoadJob: Job? = null
    private var activeEpoch: Long = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch

    init {
        load(silent = false)

        // Recarrega automaticamente quando a conectividade com o servidor alternar
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect { load(silent = tracker.hasLoadedOnce) }
            }
        }

        // Polling leve a cada 3000ms enquanto status == "generating" e online
        viewModelScope.launch {
            while (true) {
                delay(3000L)

                val isOnline = !AppDependencies.isOfflineInitialized ||
                    AppDependencies.reachabilityMonitor.isServerReachable.value
                if (isOnline && _uiState.value.discovery?.status == "generating") {
                    load(silent = true)
                }
            }
        }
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

    fun refresh() {
        load(silent = tracker.hasLoadedOnce)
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
            val hasContent = _uiState.value.discovery != null || _uiState.value.tracks.isNotEmpty()
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }
            val response = repository.getDiscoverWeekly()
            _uiState.value = _uiState.value.copy(
                discovery = response.discovery,
                tracks = response.tracks,
                isLoading = false,
            )
            tracker.markFetchCompleted(capturedSnapshot)
        }
    }

    fun saveAsPlaylist(onFeedback: (String) -> Unit, onSaved: () -> Unit = {}) {
        if (_uiState.value.isSavingPlaylist || _uiState.value.tracks.isEmpty()) return
        val isOnline = !AppDependencies.isOfflineInitialized ||
            AppDependencies.reachabilityMonitor.isServerReachable.value
        if (!isOnline) {
            onFeedback("Conecte-se ao servidor para salvar como playlist")
            return
        }

        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSavingPlaylist = true)
            val created = repository.saveDiscoverWeeklyAsPlaylist()
            _uiState.value = _uiState.value.copy(isSavingPlaylist = false)
            if (created != null) {
                onFeedback("Playlist \"${created.name}\" salva na biblioteca")
                onSaved()
            } else {
                onFeedback("Não foi possível salvar como playlist")
            }
        }
    }

    fun removeTracksByBlockedArtist(artistName: String) {
        val targetNorm = normalizeArtist(artistName)
        if (targetNorm.isBlank()) return
        _uiState.value = _uiState.value.copy(
            tracks = _uiState.value.tracks.filter {
                normalizeArtist(it.displayArtist) != targetNorm
            },
        )
    }

    companion object {
        val DOMAINS = setOf(DataDomain.DISCOVER_WEEKLY, DataDomain.BLOCKED_ARTISTS)

        private fun normalizeArtist(raw: String): String {
            val decomposed = Normalizer.normalize(raw.lowercase(), Normalizer.Form.NFD)
            return decomposed
                .replace(Regex("[\\u0300-\\u036f]"), "")
                .replace(Regex("[^a-z0-9\\s]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
        }
    }
}
