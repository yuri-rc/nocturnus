package com.nocturnus.app.ui.screens.album

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class DiscGroup(
    val discNumber: Int,
    val tracks: List<Track>,
)

fun groupTracksByDisc(tracks: List<Track>): List<DiscGroup> {
    if (tracks.isEmpty()) return emptyList()
    val grouped = linkedMapOf<Int, MutableList<Track>>()
    for (track in tracks) {
        val disc = track.discNumber.coerceAtLeast(1)
        grouped.getOrPut(disc) { mutableListOf() }.add(track)
    }
    return grouped.entries
        .sortedBy { it.key }
        .map { (disc, list) -> DiscGroup(discNumber = disc, tracks = list) }
}

fun filterPlayableTracks(tracks: List<Track>): List<Track> =
    tracks.filter { it.isPlayable }

fun hasLocalAlbum(album: Album?): Boolean {
    if (album == null) return false
    if (!album.localAlbumId.isNullOrBlank()) return true
    return album.id.isNotBlank() && !album.id.startsWith("td:") && !album.id.startsWith("dz:")
}

fun canInteractTrack(track: Track): Boolean =
    track.id.isNotBlank() && !track.id.startsWith("ext:")

data class AlbumDetailUiState(
    val album: Album? = null,
    val tracks: List<Track> = emptyList(),
    val filterQuery: String = "",
    val isLoading: Boolean = true,
    val isRefreshingCatalog: Boolean = false,
    val isSubmittingWholeAlbum: Boolean = false,
    val isSavingLibrary: Boolean = false,
    val submittingTrackIds: Set<String> = emptySet(),
) {
    val availability: String
        get() = album?.availability ?: when {
            tracks.isEmpty() || tracks.none { it.isPlayable } -> "remote"
            tracks.any { !it.isPlayable } -> "partial"
            else -> "full"
        }
    val filteredTracks: List<Track>
        get() {
            val q = filterQuery.trim().lowercase()
            if (q.isEmpty()) return tracks
            return tracks.filter { track ->
                track.title.lowercase().contains(q) ||
                    track.displayArtist.lowercase().contains(q)
            }
        }

    val discGroups: List<DiscGroup>
        get() = groupTracksByDisc(filteredTracks)

    val hasMultipleDiscs: Boolean
        get() = groupTracksByDisc(tracks).size > 1

    val playableTracks: List<Track>
        get() = filterPlayableTracks(tracks)

    val hasActiveDownloads: Boolean
        get() = isSubmittingWholeAlbum || tracks.any { track ->
            !track.isPlayable && (
                submittingTrackIds.contains(track.id) ||
                    track.downloadStatus == "queued" ||
                    track.downloadStatus == "downloading"
                )
        }
}

class AlbumDetailViewModel(
    private val albumId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(AlbumDetailUiState())
    val uiState: StateFlow<AlbumDetailUiState> = _uiState.asStateFlow()
    private var pollingJob: Job? = null

    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 60_000L,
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

    fun load(silent: Boolean = false, forceRefresh: Boolean = false) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (!forceRefresh && activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        if (forceRefresh) {
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            val hasContent = _uiState.value.album != null || _uiState.value.tracks.isNotEmpty()
            if (forceRefresh) {
                _uiState.value = _uiState.value.copy(isRefreshingCatalog = true)
            } else if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }
            val (album, tracks) = repository.getAlbumWithTracks(albumId, refresh = forceRefresh)
            _uiState.value = _uiState.value.copy(
                album = album ?: _uiState.value.album,
                tracks = tracks,
                isLoading = false,
                isRefreshingCatalog = false,
            )
            tracker.markFetchCompleted(capturedSnapshot)
            syncPolling()
        }
    }

    fun refreshSilent() {
        viewModelScope.launch {
            val (album, tracks) = repository.getAlbumWithTracks(albumId)
            _uiState.value = _uiState.value.copy(
                album = album ?: _uiState.value.album,
                tracks = tracks,
            )
            syncPolling()
        }
    }

    fun downloadWholeAlbumOnServer(onFeedback: (String) -> Unit = {}) {
        val album = _uiState.value.album ?: return
        if (_uiState.value.isSubmittingWholeAlbum) return
        val extId = album.externalId ?: album.id
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSubmittingWholeAlbum = true)
            val ok = repository.downloadAlbum(
                query = "${album.artist.name} ${album.title}".trim().ifBlank { null },
                externalId = extId,
            )
            _uiState.value = _uiState.value.copy(isSubmittingWholeAlbum = false)
            if (ok) {
                onFeedback("Álbum adicionado à fila do servidor")
                refreshSilent()
            } else {
                onFeedback("Não foi possível enfileirar o álbum")
            }
        }
    }

    fun downloadMissingTracksOnServer(onFeedback: (String) -> Unit = {}) {
        if (_uiState.value.isSubmittingWholeAlbum) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isSubmittingWholeAlbum = true)
            val ok = repository.downloadMissingAlbumTracks(albumId)
            _uiState.value = _uiState.value.copy(isSubmittingWholeAlbum = false)
            if (ok) {
                onFeedback("Músicas restantes adicionadas à fila do servidor")
                refreshSilent()
            } else {
                onFeedback("Não foi possível enfileirar as músicas restantes")
            }
        }
    }

    fun downloadTrackOnServer(track: Track, onFeedback: (String) -> Unit = {}) {
        if (_uiState.value.submittingTrackIds.contains(track.id)) return
        val album = _uiState.value.album
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds + track.id,
            )
            val ok = if (track.id.startsWith("ext:")) {
                val payload = buildMap<String, Any> {
                    put("artist", album?.artist?.name ?: track.displayArtist)
                    put("title", track.title)
                    (album?.title ?: track.album?.title)?.takeIf { it.isNotBlank() }?.let { put("album", it) }
                    track.isrc?.takeIf { it.isNotBlank() }?.let { put("isrc", it) }
                    track.duration?.let { put("duration", it) }
                    album?.externalId?.takeIf { it.isNotBlank() }?.let { put("externalAlbumId", it) }
                    put("externalId", track.id.removePrefix("ext:"))
                    track.trackNumber?.let { put("trackNumber", it) }
                    put("discNumber", track.discNumber)
                    album?.year?.let { put("year", it) }
                    album?.coverPath?.takeIf { it.isNotBlank() }?.let { put("albumCoverUrl", it) }
                }
                repository.downloadTrack(payload)
            } else {
                repository.downloadLibraryTrack(track.id)
            }
            _uiState.value = _uiState.value.copy(
                submittingTrackIds = _uiState.value.submittingTrackIds - track.id,
            )
            if (ok) {
                onFeedback("Faixa adicionada à fila do servidor")
                refreshSilent()
            } else {
                onFeedback("Não foi possível enfileirar o download")
            }
        }
    }

    fun toggleSaveAlbum(
        onSuccess: (() -> Unit)? = null,
        onError: (String) -> Unit = {},
    ) {
        val current = _uiState.value.album ?: return
        if (_uiState.value.isSavingLibrary) return
        val nextSaved = !current.isSaved
        _uiState.value = _uiState.value.copy(
            album = current.copy(isSaved = nextSaved),
            isSavingLibrary = true,
        )
        viewModelScope.launch {
            val ok = if (nextSaved) {
                repository.saveAlbum(current.id)
            } else {
                repository.unsaveAlbum(current.id)
            }
            if (ok) {
                _uiState.value = _uiState.value.copy(isSavingLibrary = false)
                onSuccess?.invoke()
            } else {
                _uiState.value = _uiState.value.copy(
                    album = current,
                    isSavingLibrary = false,
                )
                onError("Não foi possível atualizar a biblioteca")
            }
        }
    }

    private fun syncPolling() {
        if (_uiState.value.hasActiveDownloads) {
            if (pollingJob?.isActive == true) return
            pollingJob = viewModelScope.launch {
                while (isActive && _uiState.value.hasActiveDownloads) {
                    delay(4000L)
                    val (album, tracks) = repository.getAlbumWithTracks(albumId)
                    _uiState.value = _uiState.value.copy(
                        album = album ?: _uiState.value.album,
                        tracks = tracks,
                    )
                }
            }
        } else {
            pollingJob?.cancel()
            pollingJob = null
        }
    }

    fun onFilterChange(query: String) {
        _uiState.value = _uiState.value.copy(filterQuery = query)
    }

    override fun onCleared() {
        super.onCleared()
        pollingJob?.cancel()
    }

    companion object {
        val DOMAINS = setOf(DataDomain.LIBRARY)

        fun factory(albumId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AlbumDetailViewModel(albumId) as T
                }
            }
    }
}
