package com.nocturnus.app.ui.screens.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.HomeActivityItem
import com.nocturnus.app.data.model.ReleaseItem
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.data.model.WeeklyDiscovery
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class HomeUiState(
    val recentlyPlayed: List<HomeActivityItem> = emptyList(),
    val frequentlyPlayed: List<HomeActivityItem> = emptyList(),
    val recentAlbums: List<HomeActivityItem> = emptyList(),
    val discoverArtists: List<HomeActivityItem> = emptyList(),
    val sharedPlaylists: List<HomeActivityItem> = emptyList(),
    val releases: List<ReleaseItem> = emptyList(),
    val discoverWeekly: WeeklyDiscovery? = null,
    val retrospectiveHighlight: RetrospectiveHighlight? = null,
    val offlineDownloadedItems: List<HomeActivityItem> = emptyList(),
    val hasOfflineRetrospectiveAvailable: Boolean = false,
    val isLoading: Boolean = true
)

class HomeViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository
) : ViewModel() {

    companion object {
        val DOMAINS = setOf(
            DataDomain.HOME,
            DataDomain.RELEASES,
            DataDomain.DISCOVER_WEEKLY,
            DataDomain.RETROSPECTIVES,
            DataDomain.PLAYLISTS,
            DataDomain.LIBRARY,
        )
    }

    private val _uiState = MutableStateFlow(HomeUiState())
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    private val tracker = RefreshTracker(
        domains = DOMAINS,
        staleTimeMs = 45_000L,
        bus = AppDependencies.dataInvalidationBus,
    )
    private var activeLoadJob: Job? = null
    private var activeEpoch: Long = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch

    init {
        loadHome(silent = false)
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect {
                        loadHome(silent = tracker.hasLoadedOnce)
                    }
            }
        }
    }

    fun refresh() {
        loadHome(silent = tracker.hasLoadedOnce)
    }

    fun revalidateIfNeeded() {
        val isOnline = !AppDependencies.isOfflineInitialized ||
            AppDependencies.reachabilityMonitor.isServerReachable.value
        if (tracker.hasEpochChanged()) {
            loadHome(silent = false)
            return
        }
        if (tracker.shouldRevalidate(isOnline)) {
            loadHome(silent = tracker.hasLoadedOnce)
        }
    }

    fun markAllReleasesSeen() {
        _uiState.value = _uiState.value.copy(releases = emptyList())
        viewModelScope.launch {
            repository.markAllReleasesSeen()
        }
    }

    private fun hasAnyContent(): Boolean {
        val s = _uiState.value
        return s.recentlyPlayed.isNotEmpty() ||
            s.frequentlyPlayed.isNotEmpty() ||
            s.recentAlbums.isNotEmpty() ||
            s.discoverArtists.isNotEmpty() ||
            s.sharedPlaylists.isNotEmpty() ||
            s.releases.isNotEmpty() ||
            s.discoverWeekly != null ||
            s.retrospectiveHighlight != null ||
            s.offlineDownloadedItems.isNotEmpty()
    }

    private fun loadHome(silent: Boolean = false) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            if (!silent && !hasAnyContent()) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }

            val isOnline = !AppDependencies.isOfflineInitialized ||
                AppDependencies.reachabilityMonitor.isServerReachable.value

            if (!isOnline && AppDependencies.isOfflineInitialized) {
                val (offlineItems, hasRetro, offlineWeekly) = withContext(Dispatchers.IO) {
                    val userId = ApiClient.userId
                    val db = AppDependencies.offlineDb
                    val dm = AppDependencies.offlineDownloadManager
                    val downloadedIds = db.getDownloadedTrackIds()
                    val retroAvail = db.getRetrospectiveState(userId)?.hasAvailable == true
                    val downloads = db.getProfileDownloads(userId)
                    val itemsByKey = linkedMapOf<String, HomeActivityItem>()
                    fun addUnique(item: HomeActivityItem) {
                        itemsByKey.putIfAbsent("${item.type}:${item.id}", item)
                    }

                    for (dl in downloads) {
                        when (dl.targetType) {
                            OfflineTargetType.ALBUM.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId) ?: continue
                                addUnique(
                                    HomeActivityItem(
                                        id = col.collectionId,
                                        type = "album",
                                        title = col.title,
                                        subtitle = col.artistName ?: col.subtitle ?: "Álbum",
                                        coverPath = col.resolvedCover(),
                                        artistId = col.artistId,
                                        artistName = col.artistName,
                                    )
                                )
                            }
                            OfflineTargetType.PLAYLIST.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId) ?: continue
                                addUnique(
                                    HomeActivityItem(
                                        id = col.collectionId,
                                        type = "playlist",
                                        title = col.title,
                                        subtitle = col.subtitle ?: "Playlist",
                                        coverPath = col.resolvedCover(),
                                    )
                                )
                            }
                            OfflineTargetType.FAVORITES.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId)
                                addUnique(
                                    HomeActivityItem(
                                        id = "favorites",
                                        type = "favorites",
                                        title = "Músicas curtidas",
                                        subtitle = col?.subtitle ?: "Favoritas",
                                    )
                                )
                            }
                            OfflineTargetType.ARTIST_FAVORITES.name -> {
                                val favTrackRecords = db.getCollectionTracks(dl.targetType, dl.targetId)
                                    .filter { downloadedIds.contains(it.trackId) }
                                if (favTrackRecords.isEmpty()) continue
                                val col = db.getCollection(dl.targetType, dl.targetId)
                                val artistRec = db.getArtist(dl.targetId)
                                val artistName = artistRec?.name?.takeIf { it.isNotBlank() }
                                    ?: col?.artistName?.takeIf { it.isNotBlank() }
                                    ?: favTrackRecords.firstOrNull()?.artistName?.takeIf { it.isNotBlank() }
                                    ?: "Artista"
                                val artistCover = dm.localCoverUri(artistId = dl.targetId)
                                    ?: artistRec?.resolvedCover()
                                    ?: col?.resolvedCover()
                                addUnique(
                                    HomeActivityItem(
                                        id = dl.targetId,
                                        type = "artist",
                                        title = artistName,
                                        subtitle = "Artista",
                                        coverPath = artistCover,
                                    )
                                )
                                favTrackRecords
                                    .mapNotNull { it.albumId?.takeIf { id -> id.isNotBlank() } }
                                    .distinct()
                                    .forEach { albumId ->
                                        val albumCol = db.getCollection(OfflineTargetType.ALBUM.name, albumId) ?: return@forEach
                                        addUnique(
                                            HomeActivityItem(
                                                id = albumCol.collectionId,
                                                type = "album",
                                                title = albumCol.title,
                                                subtitle = albumCol.artistName ?: albumCol.subtitle ?: "Álbum",
                                                coverPath = albumCol.resolvedCover(),
                                                artistId = albumCol.artistId,
                                                artistName = albumCol.artistName,
                                            )
                                        )
                                    }
                            }
                            else -> Unit
                        }
                    }
                    val offlineWeekly = repository.getOfflineDiscoverWeekly().discovery
                    Triple(itemsByKey.values.toList(), retroAvail, offlineWeekly)
                }

                _uiState.value = HomeUiState(
                    discoverWeekly = offlineWeekly,
                    offlineDownloadedItems = offlineItems,
                    hasOfflineRetrospectiveAvailable = hasRetro,
                    isLoading = false,
                )
                tracker.markFetchCompleted(capturedSnapshot)
                return@launch
            }

            val recentDeferred = async { repository.getRecentlyPlayed() }
            val frequentDeferred = async { repository.getFrequentlyPlayed() }
            val discoverDeferred = async { repository.getHomeDiscover() }
            val retroDeferred = async { repository.getAvailableRetrospectives() }
            val releasesDeferred = async { repository.getReleases(scope = "home") }
            val weeklyDeferred = async { repository.getDiscoverWeekly() }

            val recent = recentDeferred.await()
            val frequent = frequentDeferred.await()
            val (recentAlbums, artists, sharedPlaylists) = discoverDeferred.await()
            val retro = retroDeferred.await()
            val releases = releasesDeferred.await()
            val weekly = weeklyDeferred.await().discovery?.takeIf {
                it.readyCount > 0 || it.status == "generating"
            }

            _uiState.value = HomeUiState(
                recentlyPlayed = recent,
                frequentlyPlayed = frequent,
                recentAlbums = recentAlbums,
                discoverArtists = artists,
                sharedPlaylists = sharedPlaylists,
                releases = releases,
                discoverWeekly = weekly,
                retrospectiveHighlight = retro.highlight,
                isLoading = false
            )
            tracker.markFetchCompleted(capturedSnapshot)
        }
    }
}
