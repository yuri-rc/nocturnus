package com.nocturnus.app.ui.screens.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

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
    val favoritesCount: Int = 0,
    val selectedFilter: LibraryFilter = LibraryFilter.ALL,
    val isLoading: Boolean = true,
    val error: String? = null,
) {
    val filteredEntries: List<LibraryEntry>
        get() = when (selectedFilter) {
            LibraryFilter.ALL -> entries
            LibraryFilter.PLAYLISTS -> entries.filterIsInstance<LibraryEntry.PlaylistEntry>()
            LibraryFilter.ALBUMS -> entries.filterIsInstance<LibraryEntry.AlbumEntry>()
            LibraryFilter.ARTISTS -> entries.filterIsInstance<LibraryEntry.ArtistEntry>()
            LibraryFilter.DOWNLOADED -> emptyList()
        }
}

class LibraryViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(LibraryUiState())
    val uiState: StateFlow<LibraryUiState> = _uiState.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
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

                val combined = buildList {
                    playlists.forEach { add(LibraryEntry.PlaylistEntry(it)) }
                    albums.forEach { add(LibraryEntry.AlbumEntry(it)) }
                    artists.forEach { add(LibraryEntry.ArtistEntry(it)) }
                }.sortedBy { it.sortName.lowercase() }

                _uiState.value = _uiState.value.copy(
                    entries = combined,
                    favoritesCount = favorites.size,
                    isLoading = false,
                    error = null,
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Erro ao carregar biblioteca",
                )
            }
        }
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
