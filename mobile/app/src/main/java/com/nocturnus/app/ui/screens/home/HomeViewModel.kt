package com.nocturnus.app.ui.screens.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.HomeActivityItem
import com.nocturnus.app.data.model.ReleaseItem
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Dispatchers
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
    val retrospectiveHighlight: RetrospectiveHighlight? = null,
    val offlineDownloadedItems: List<HomeActivityItem> = emptyList(),
    val hasOfflineRetrospectiveAvailable: Boolean = false,
    val isLoading: Boolean = true
)

class HomeViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository
) : ViewModel() {

    private val _uiState = MutableStateFlow(HomeUiState())
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    init {
        loadHome()
        if (AppDependencies.isOfflineInitialized) {
            viewModelScope.launch {
                AppDependencies.reachabilityMonitor.isServerReachable
                    .drop(1)
                    .collect {
                        loadHome()
                    }
            }
        }
    }

    fun refresh() {
        loadHome()
    }

    fun markAllReleasesSeen() {
        _uiState.value = _uiState.value.copy(releases = emptyList())
        viewModelScope.launch {
            repository.markAllReleasesSeen()
        }
    }

    private fun loadHome() {
        viewModelScope.launch {
            if (_uiState.value.recentlyPlayed.isEmpty() &&
                _uiState.value.frequentlyPlayed.isEmpty() &&
                _uiState.value.recentAlbums.isEmpty() &&
                _uiState.value.offlineDownloadedItems.isEmpty()
            ) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }

            val isOnline = !AppDependencies.isOfflineInitialized ||
                AppDependencies.reachabilityMonitor.isServerReachable.value

            if (!isOnline && AppDependencies.isOfflineInitialized) {
                val (offlineItems, hasRetro) = withContext(Dispatchers.IO) {
                    val userId = ApiClient.userId
                    val db = AppDependencies.offlineDb
                    val retroAvail = db.getRetrospectiveState(userId)?.hasAvailable == true
                    val downloads = db.getProfileDownloads(userId)
                    val items = downloads.mapNotNull { dl ->
                        when (dl.targetType) {
                            OfflineTargetType.ALBUM.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId) ?: return@mapNotNull null
                                HomeActivityItem(
                                    id = col.collectionId,
                                    type = "album",
                                    title = col.title,
                                    subtitle = col.artistName ?: col.subtitle ?: "Álbum",
                                    coverPath = col.resolvedCover(),
                                    artistId = col.artistId,
                                    artistName = col.artistName,
                                )
                            }
                            OfflineTargetType.PLAYLIST.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId) ?: return@mapNotNull null
                                HomeActivityItem(
                                    id = col.collectionId,
                                    type = "playlist",
                                    title = col.title,
                                    subtitle = col.subtitle ?: "Playlist",
                                    coverPath = col.resolvedCover(),
                                )
                            }
                            OfflineTargetType.FAVORITES.name -> {
                                val col = db.getCollection(dl.targetType, dl.targetId)
                                HomeActivityItem(
                                    id = "favorites",
                                    type = "favorites",
                                    title = "Músicas curtidas",
                                    subtitle = col?.subtitle ?: "Favoritas",
                                )
                            }
                            else -> null
                        }
                    }
                    items to retroAvail
                }

                _uiState.value = HomeUiState(
                    offlineDownloadedItems = offlineItems,
                    hasOfflineRetrospectiveAvailable = hasRetro,
                    isLoading = false,
                )
                return@launch
            }

            val recentDeferred = async { repository.getRecentlyPlayed() }
            val frequentDeferred = async { repository.getFrequentlyPlayed() }
            val discoverDeferred = async { repository.getHomeDiscover() }
            val retroDeferred = async { repository.getAvailableRetrospectives() }
            val releasesDeferred = async { repository.getReleases(scope = "home") }

            val recent = recentDeferred.await()
            val frequent = frequentDeferred.await()
            val (recentAlbums, artists, sharedPlaylists) = discoverDeferred.await()
            val retro = retroDeferred.await()
            val releases = releasesDeferred.await()

            _uiState.value = HomeUiState(
                recentlyPlayed = recent,
                frequentlyPlayed = frequent,
                recentAlbums = recentAlbums,
                discoverArtists = artists,
                sharedPlaylists = sharedPlaylists,
                releases = releases,
                retrospectiveHighlight = retro.highlight,
                isLoading = false
            )
        }
    }
}
