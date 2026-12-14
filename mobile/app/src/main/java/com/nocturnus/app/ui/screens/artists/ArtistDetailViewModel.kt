package com.nocturnus.app.ui.screens.artists

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.ArtistRadio
import com.nocturnus.app.data.model.ReleaseItem
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

enum class ArtistDiscographyFilter {
    ALL,
    ALBUMS,
    SINGLES_EPS,
}

data class ArtistDetailUiState(
    val artist: Artist? = null,
    val likedTrackIds: List<String> = emptyList(),
    val releases: List<ReleaseItem> = emptyList(),
    val radio: ArtistRadio? = null,
    val filter: ArtistDiscographyFilter = ArtistDiscographyFilter.ALL,
    val isLoading: Boolean = true,
    val isRefreshingCatalog: Boolean = false,
    val isLoadingMore: Boolean = false,
    val isTogglingFollow: Boolean = false,
    val isSyncingReleases: Boolean = false,
    val error: String? = null,
) {
    val likedTracksCount: Int
        get() = likedTrackIds.size
}

private data class Quadruple<A, B, C, D>(
    val first: A,
    val second: B,
    val third: C,
    val fourth: D,
)

class ArtistDetailViewModel(
    private val artistId: String,
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ArtistDetailUiState())
    val uiState: StateFlow<ArtistDetailUiState> = _uiState.asStateFlow()
    private var lastObservedGlobalLikedIds: Set<String>? = null

    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 45_000L,
        bus = AppDependencies.dataInvalidationBus,
    )
    private var activeLoadJob: Job? = null
    private var activeEpoch: Long = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch

    init {
        load(silent = false)
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect {
                        load(silent = tracker.hasLoadedOnce)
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

    fun setFilter(filter: ArtistDiscographyFilter) {
        _uiState.value = _uiState.value.copy(filter = filter)
    }

    fun toggleFollowArtist(
        onSuccess: (() -> Unit)? = null,
        onError: (String) -> Unit = {},
    ) {
        val current = _uiState.value.artist ?: return
        if (_uiState.value.isTogglingFollow) return
        val nextFollowed = !current.isFollowed
        _uiState.value = _uiState.value.copy(
            artist = current.copy(isFollowed = nextFollowed),
            isTogglingFollow = true,
        )
        viewModelScope.launch {
            if (nextFollowed) {
                val resolvedId = repository.followArtistResolvingId(
                    artistId = current.id,
                    name = current.name,
                    image = current.coverPath,
                )
                if (resolvedId != null) {
                    _uiState.value = _uiState.value.copy(
                        artist = current.copy(
                            id = resolvedId,
                            isFollowed = true,
                            isLocal = true,
                        ),
                        isTogglingFollow = false,
                    )
                    onSuccess?.invoke()
                } else {
                    _uiState.value = _uiState.value.copy(
                        artist = current,
                        isTogglingFollow = false,
                    )
                    onError("Não foi possível atualizar a biblioteca")
                }
            } else {
                val ok = repository.unfollowArtist(current.id)
                if (ok) {
                    _uiState.value = _uiState.value.copy(isTogglingFollow = false)
                    onSuccess?.invoke()
                } else {
                    _uiState.value = _uiState.value.copy(
                        artist = current,
                        isTogglingFollow = false,
                    )
                    onError("Não foi possível atualizar a biblioteca")
                }
            }
        }
    }

    fun syncReleases(onResult: (String) -> Unit) {
        if (_uiState.value.isSyncingReleases) return
        _uiState.value = _uiState.value.copy(isSyncingReleases = true)
        viewModelScope.launch {
            repository.syncArtistReleases(artistId)
                .onSuccess { res ->
                    _uiState.value = _uiState.value.copy(isSyncingReleases = false)
                    load(silent = true)
                    val msg = if (res.insertedReleases > 0) {
                        "${res.insertedReleases} novo(s) lançamento(s) encontrado(s)."
                    } else {
                        "Nenhum lançamento novo encontrado."
                    }
                    onResult(msg)
                }
                .onFailure { err ->
                    _uiState.value = _uiState.value.copy(isSyncingReleases = false)
                    onResult(err.message ?: "Não foi possível verificar lançamentos agora.")
                }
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
            val hasContent = _uiState.value.artist != null
            if (forceRefresh) {
                _uiState.value = _uiState.value.copy(isRefreshingCatalog = true, error = null)
            } else if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            try {
                val artist = repository.getArtist(artistId, refresh = forceRefresh)
                val isLocal = artist?.isLocal ?: (!artistId.startsWith("td:") && !artistId.startsWith("dz:"))
                val (likedTracks, releases, radio) = if (isLocal) {
                    coroutineScope {
                        val favoritesDeferred = async { repository.getArtistFavorites(artistId) }
                        val releasesDeferred = async {
                            repository.getReleases(scope = "all", artistId = artistId)
                        }
                        val radioDeferred = async {
                            runCatching { repository.getArtistRadio(artistId).radio }.getOrNull()
                        }
                        Triple(
                            favoritesDeferred.await().second,
                            releasesDeferred.await(),
                            radioDeferred.await(),
                        )
                    }
                } else {
                    Triple(emptyList(), emptyList(), null)
                }
                _uiState.value = _uiState.value.copy(
                    artist = artist,
                    likedTrackIds = likedTracks.map { it.id },
                    releases = releases,
                    radio = radio,
                    isLoading = false,
                    isRefreshingCatalog = false,
                    error = if (artist == null) "Artista não encontrado" else null,
                )
                tracker.markFetchCompleted(capturedSnapshot)
            } catch (e: Exception) {
                if (!silent || !hasContent) {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        isRefreshingCatalog = false,
                        error = e.message ?: "Erro ao carregar artista",
                    )
                } else {
                    _uiState.value = _uiState.value.copy(isRefreshingCatalog = false)
                }
            }
        }
    }

    fun loadMoreAlbums() {
        val currentArtist = _uiState.value.artist ?: return
        val cursor = currentArtist.nextCursor?.takeIf { it.isNotBlank() } ?: return
        if (!currentArtist.hasMore || _uiState.value.isLoadingMore) return

        _uiState.value = _uiState.value.copy(isLoadingMore = true)
        viewModelScope.launch {
            try {
                val page = repository.getArtistAlbumsPage(currentArtist.id, cursor = cursor)
                val existing = currentArtist.albums.orEmpty()
                val existingIds = existing.map { it.id }.toSet()
                val appended = page.albums.filter { it.id !in existingIds }
                _uiState.value = _uiState.value.copy(
                    artist = currentArtist.copy(
                        albums = existing + appended,
                        nextCursor = page.nextCursor,
                        hasMore = page.hasMore,
                    ),
                    isLoadingMore = false,
                )
            } catch (_: Exception) {
                _uiState.value = _uiState.value.copy(isLoadingMore = false)
            }
        }
    }

    fun syncGlobalLikedIds(globalLikedIds: Set<String>) {
        val prev = lastObservedGlobalLikedIds
        lastObservedGlobalLikedIds = globalLikedIds
        if (prev != null) {
            if ((prev - globalLikedIds).isNotEmpty()) {
                _uiState.value = _uiState.value.copy(
                    likedTrackIds = _uiState.value.likedTrackIds.filter { it in globalLikedIds },
                )
            }
            if ((globalLikedIds - prev).isNotEmpty()) {
                refreshLikedTracks()
            }
        }
    }

    fun refreshLikedTracks() {
        viewModelScope.launch {
            try {
                val (_, likedTracks) = repository.getArtistFavorites(artistId)
                _uiState.value = _uiState.value.copy(
                    likedTrackIds = likedTracks.map { it.id },
                )
            } catch (_: Exception) {
                // ignore background refresh error
            }
        }
    }

    companion object {
        val DOMAINS = setOf(
            DataDomain.LIBRARY,
            DataDomain.FAVORITES,
            DataDomain.RADIO,
            DataDomain.RELEASES,
        )

        fun factory(artistId: String): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return ArtistDetailViewModel(artistId) as T
                }
            }
    }
}
