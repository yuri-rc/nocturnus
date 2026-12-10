package com.nocturnus.app.ui.screens.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class LibraryFilter(val label: String) {
    ALL("Tudo"),
    PLAYLISTS("Playlists"),
    ALBUMS("Álbuns"),
    ARTISTS("Artistas"),
    DOWNLOADED("Baixado"),
}

sealed interface LibraryEntry {
    val uniqueKey: String
    val sortName: String

    data class PlaylistEntry(val playlist: Playlist) : LibraryEntry {
        override val uniqueKey: String = "playlist_${playlist.id}"
        override val sortName: String = playlist.name
    }

    data class AlbumEntry(val album: Album) : LibraryEntry {
        override val uniqueKey: String = "album_${album.id}"
        override val sortName: String = album.title
    }

    data class ArtistEntry(val artist: Artist) : LibraryEntry {
        override val uniqueKey: String = "artist_${artist.id}"
        override val sortName: String = artist.name
    }
}

data class LibraryUiState(
    val entries: List<LibraryEntry> = emptyList(),
    val downloadedEntries: List<LibraryEntry> = emptyList(),
    val downloadedFavoritesCount: Int? = null,
    val downloadedStandaloneTracks: List<Track> = emptyList(),
    val downloadedCollectionKeys: Set<String> = emptySet(),
    val favoritesCount: Int = 0,
    val selectedFilter: LibraryFilter = LibraryFilter.ALL,
    val isOfflineMode: Boolean = false,
    val offlineSavedAlbumIds: Set<String> = emptySet(),
    val offlineFollowedArtistIds: Set<String> = emptySet(),
    val isLoading: Boolean = true,
    val error: String? = null,
) {
    val filteredEntries: List<LibraryEntry>
        get() = when (selectedFilter) {
            LibraryFilter.ALL -> if (isOfflineMode) downloadedEntries else entries
            LibraryFilter.PLAYLISTS -> (if (isOfflineMode) downloadedEntries else entries).filterIsInstance<LibraryEntry.PlaylistEntry>()
            LibraryFilter.ALBUMS -> if (isOfflineMode) {
                downloadedEntries.filterIsInstance<LibraryEntry.AlbumEntry>().filter {
                    offlineSavedAlbumIds.contains(it.album.id)
                }
            } else {
                entries.filterIsInstance<LibraryEntry.AlbumEntry>()
            }
            LibraryFilter.ARTISTS -> if (isOfflineMode) {
                downloadedEntries.filterIsInstance<LibraryEntry.ArtistEntry>().filter {
                    offlineFollowedArtistIds.contains(it.artist.id)
                }
            } else {
                entries.filterIsInstance<LibraryEntry.ArtistEntry>()
            }
            LibraryFilter.DOWNLOADED -> downloadedEntries
        }
}

class LibraryViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    companion object {
        val DOMAINS = setOf(
            DataDomain.LIBRARY,
            DataDomain.PLAYLISTS,
            DataDomain.FAVORITES,
        )
    }

    private val _uiState = MutableStateFlow(LibraryUiState())
    val uiState: StateFlow<LibraryUiState> = _uiState.asStateFlow()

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
            viewModelScope.launch {
                AppDependencies.offlineDownloadManager.downloadedTrackIds
                    .drop(1)
                    .collect {
                        load(silent = tracker.hasLoadedOnce)
                    }
            }
            viewModelScope.launch {
                AppDependencies.offlineDownloadManager.artistAssetsVersion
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

    fun load(silent: Boolean = false) {
        val currentEpoch = AppDependencies.dataInvalidationBus.currentSnapshot().globalEpoch
        if (activeLoadJob?.isActive == true) {
            if (activeEpoch == currentEpoch) return
            activeLoadJob?.cancel()
        }
        activeEpoch = currentEpoch
        val capturedSnapshot = tracker.captureBeforeFetch()

        activeLoadJob = viewModelScope.launch {
            val hasContent = _uiState.value.entries.isNotEmpty() || _uiState.value.downloadedEntries.isNotEmpty()
            if (!silent && !hasContent) {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            val offlineSnapshot = loadOfflineSnapshot()
            val isReachable = !AppDependencies.isOfflineInitialized ||
                AppDependencies.reachabilityMonitor.isServerReachable.value
            val prevOffline = _uiState.value.isOfflineMode

            if (!isReachable) {
                val nextFilter = if (!prevOffline) LibraryFilter.DOWNLOADED else _uiState.value.selectedFilter
                val uid = com.nocturnus.app.data.api.ApiClient.userId
                val savedAlbums = if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                    AppDependencies.offlineDb.getSavedAlbumIds(uid)
                } else {
                    emptySet()
                }
                val followedArtists = if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                    AppDependencies.offlineDb.getFollowedArtistIds(uid)
                } else {
                    emptySet()
                }
                _uiState.value = _uiState.value.copy(
                    entries = offlineSnapshot.entries,
                    downloadedEntries = offlineSnapshot.entries,
                    downloadedFavoritesCount = offlineSnapshot.favoritesCount,
                    downloadedStandaloneTracks = offlineSnapshot.standaloneTracks,
                    downloadedCollectionKeys = offlineSnapshot.collectionKeys,
                    favoritesCount = offlineSnapshot.favoritesCount ?: 0,
                    selectedFilter = nextFilter,
                    isOfflineMode = true,
                    offlineSavedAlbumIds = savedAlbums,
                    offlineFollowedArtistIds = followedArtists,
                    isLoading = false,
                    error = null,
                )
                tracker.markFetchCompleted(capturedSnapshot)
                return@launch
            }

            try {
                val (playlists, albums, artists, favorites) = coroutineScope {
                    val playlistsDef = async { repository.getPlaylists() }
                    val albumsDef = async { repository.getAlbums() }
                    val artistsDef = async { repository.getArtists() }
                    val favoritesDef = async { repository.getFavorites() }
                    Quadruple(
                        playlistsDef.await(),
                        albumsDef.await(),
                        artistsDef.await(),
                        favoritesDef.await(),
                    )
                }

                val stillReachable = !AppDependencies.isOfflineInitialized ||
                    AppDependencies.reachabilityMonitor.isServerReachable.value
                if (!stillReachable) {
                    val refreshedOffline = loadOfflineSnapshot()
                    val nextFilter = if (!prevOffline) LibraryFilter.DOWNLOADED else _uiState.value.selectedFilter
                    _uiState.value = _uiState.value.copy(
                        entries = refreshedOffline.entries,
                        downloadedEntries = refreshedOffline.entries,
                        downloadedFavoritesCount = refreshedOffline.favoritesCount,
                        downloadedStandaloneTracks = refreshedOffline.standaloneTracks,
                        downloadedCollectionKeys = refreshedOffline.collectionKeys,
                        favoritesCount = refreshedOffline.favoritesCount ?: 0,
                        selectedFilter = nextFilter,
                        isOfflineMode = true,
                        isLoading = false,
                        error = null,
                    )
                    return@launch
                }

                val combined = buildList {
                    playlists.forEach { add(LibraryEntry.PlaylistEntry(it)) }
                    albums.forEach { add(LibraryEntry.AlbumEntry(it)) }
                    artists.forEach { add(LibraryEntry.ArtistEntry(it)) }
                }.sortedBy { it.sortName.lowercase() }

                val nextFilter = if (prevOffline && _uiState.value.selectedFilter == LibraryFilter.DOWNLOADED) {
                    LibraryFilter.ALL
                } else {
                    _uiState.value.selectedFilter
                }

                _uiState.value = _uiState.value.copy(
                    entries = combined,
                    downloadedEntries = offlineSnapshot.entries,
                    downloadedFavoritesCount = offlineSnapshot.favoritesCount,
                    downloadedStandaloneTracks = offlineSnapshot.standaloneTracks,
                    downloadedCollectionKeys = offlineSnapshot.collectionKeys,
                    favoritesCount = favorites.size,
                    selectedFilter = nextFilter,
                    isOfflineMode = false,
                    isLoading = false,
                    error = null,
                )
                tracker.markFetchCompleted(capturedSnapshot)
            } catch (e: Exception) {
                val nextFilter = if (!prevOffline) LibraryFilter.DOWNLOADED else _uiState.value.selectedFilter
                _uiState.value = _uiState.value.copy(
                    entries = offlineSnapshot.entries,
                    downloadedEntries = offlineSnapshot.entries,
                    downloadedFavoritesCount = offlineSnapshot.favoritesCount,
                    downloadedStandaloneTracks = offlineSnapshot.standaloneTracks,
                    downloadedCollectionKeys = offlineSnapshot.collectionKeys,
                    favoritesCount = offlineSnapshot.favoritesCount ?: 0,
                    selectedFilter = nextFilter,
                    isOfflineMode = true,
                    isLoading = false,
                    error = null,
                )
            }
        }
    }

    private data class OfflineSnapshot(
        val entries: List<LibraryEntry> = emptyList(),
        val favoritesCount: Int? = null,
        val standaloneTracks: List<Track> = emptyList(),
        val collectionKeys: Set<String> = emptySet(),
    )

    private suspend fun loadOfflineSnapshot(): OfflineSnapshot = withContext(Dispatchers.IO) {
        if (!AppDependencies.isOfflineInitialized) return@withContext OfflineSnapshot()
        val userId = ApiClient.userId
        val db = AppDependencies.offlineDb
        val downloads = db.getProfileDownloads(userId)

        var favCount: Int? = null
        val collectionEntries = mutableListOf<LibraryEntry>()
        val standaloneTrackIds = mutableListOf<String>()
        val collectionKeys = mutableSetOf<String>()

        val downloadedIds = db.getDownloadedTrackIds()
        val inProgressKeys = AppDependencies.offlineDownloadManager.inProgressCollectionKeys.value

        for (dl in downloads) {
            when (dl.targetType) {
                OfflineTargetType.FAVORITES.name -> {
                    val tracks = db.getCollectionTracks(OfflineTargetType.FAVORITES.name, dl.targetId)
                    val hasDownloadedFav = tracks.any { downloadedIds.contains(it.trackId) }
                    if (hasDownloadedFav || inProgressKeys.contains("favorites")) {
                        val cachedCount = db.getFavoriteTrackIds(userId).size
                        favCount = if (cachedCount > 0) cachedCount else tracks.size
                        collectionKeys.add("favorites")
                    }
                }
                OfflineTargetType.ALBUM.name -> {
                    val col = db.getCollection(dl.targetType, dl.targetId) ?: continue
                    val albumKey = "album_${col.collectionId}"
                    if (collectionKeys.contains(albumKey)) continue
                    val trackRecords = db.getCollectionTracks(dl.targetType, dl.targetId)
                    val hasValidTrackOrInProgress = trackRecords.any { downloadedIds.contains(it.trackId) } ||
                        inProgressKeys.contains(albumKey)
                    if (!hasValidTrackOrInProgress) continue
                    val tracks = trackRecords.map { it.toTrack() }
                    val artistCover = col.artistId?.takeIf { it.isNotBlank() }
                        ?.let { AppDependencies.offlineDownloadManager.localCoverUri(artistId = it) }
                    collectionEntries.add(
                        LibraryEntry.AlbumEntry(col.toAlbum(tracks, artistCoverPath = artistCover)),
                    )
                    collectionKeys.add(albumKey)
                }
                OfflineTargetType.PLAYLIST.name -> {
                    val col = db.getCollection(dl.targetType, dl.targetId) ?: continue
                    val trackRecords = db.getCollectionTracks(dl.targetType, dl.targetId)
                    val tracks = trackRecords.map { it.toTrack() }
                    collectionEntries.add(LibraryEntry.PlaylistEntry(col.toPlaylist(tracks)))
                    collectionKeys.add("playlist_${col.collectionId}")
                }
                OfflineTargetType.ARTIST_FAVORITES.name -> {
                    val favTrackRecords = db.getCollectionTracks(dl.targetType, dl.targetId)
                    val artistFavInProgress = inProgressKeys.contains("artist_favorites_${dl.targetId}")
                    val parentAlbumIds = favTrackRecords
                        .filter { downloadedIds.contains(it.trackId) || artistFavInProgress }
                        .mapNotNull { it.albumId?.takeIf { id -> id.isNotBlank() } }
                        .distinct()
                    for (albumId in parentAlbumIds) {
                        val albumKey = "album_$albumId"
                        if (collectionKeys.contains(albumKey)) continue
                        val col = db.getCollection(OfflineTargetType.ALBUM.name, albumId) ?: continue
                        val trackRecords = db.getCollectionTracks(OfflineTargetType.ALBUM.name, albumId)
                        val hasValidTrackOrInProgress = trackRecords.any { downloadedIds.contains(it.trackId) } ||
                            inProgressKeys.contains(albumKey) ||
                            artistFavInProgress
                        if (!hasValidTrackOrInProgress) continue
                        val tracks = trackRecords.map { it.toTrack() }
                        val artistCover = col.artistId?.takeIf { it.isNotBlank() }
                            ?.let { AppDependencies.offlineDownloadManager.localCoverUri(artistId = it) }
                        collectionEntries.add(
                            LibraryEntry.AlbumEntry(col.toAlbum(tracks, artistCoverPath = artistCover)),
                        )
                        collectionKeys.add(albumKey)
                    }
                }
                OfflineTargetType.TRACK.name -> {
                    standaloneTrackIds.add(dl.targetId)
                }
            }
        }

        val standaloneTracks = if (standaloneTrackIds.isNotEmpty()) {
            db.getTracksByIds(standaloneTrackIds).map { it.toTrack() }
        } else {
            emptyList()
        }

        if (favCount == null) {
            val cachedFavIds = db.getFavoriteTrackIds(userId)
            if (cachedFavIds.isNotEmpty()) {
                val downloadedFavIds = cachedFavIds.filter { downloadedIds.contains(it) }
                if (downloadedFavIds.isNotEmpty() || inProgressKeys.contains("favorites")) {
                    favCount = cachedFavIds.size
                    collectionKeys.add("favorites")
                }
            }
        }

        repository.getOfflineArtistsForProfile(userId).forEach { artist ->
            collectionEntries.add(LibraryEntry.ArtistEntry(artist))
        }

        OfflineSnapshot(
            entries = collectionEntries.sortedBy { it.sortName.lowercase() },
            favoritesCount = favCount,
            standaloneTracks = standaloneTracks,
            collectionKeys = collectionKeys,
        )
    }

    fun toggleFilter(filter: LibraryFilter) {
        val current = _uiState.value.selectedFilter
        _uiState.value = _uiState.value.copy(
            selectedFilter = if (current == filter) LibraryFilter.ALL else filter,
        )
    }

    private data class Quadruple<A, B, C, D>(
        val first: A,
        val second: B,
        val third: C,
        val fourth: D,
    )
}
