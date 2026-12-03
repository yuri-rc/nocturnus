package com.nocturnus.app.ui.screens.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.HomeActivityItem
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class HomeUiState(
    val recentlyPlayed: List<HomeActivityItem> = emptyList(),
    val frequentlyPlayed: List<HomeActivityItem> = emptyList(),
    val recentAlbums: List<HomeActivityItem> = emptyList(),
    val discoverArtists: List<HomeActivityItem> = emptyList(),
    val sharedPlaylists: List<HomeActivityItem> = emptyList(),
    val retrospectiveHighlight: RetrospectiveHighlight? = null,
    val isLoading: Boolean = true
)

class HomeViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository
) : ViewModel() {

    private val _uiState = MutableStateFlow(HomeUiState())
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    init {
        loadHome()
    }

    fun refresh() {
        loadHome()
    }

    private fun loadHome() {
        viewModelScope.launch {
            if (_uiState.value.recentlyPlayed.isEmpty() &&
                _uiState.value.frequentlyPlayed.isEmpty() &&
                _uiState.value.recentAlbums.isEmpty()
            ) {
                _uiState.value = _uiState.value.copy(isLoading = true)
            }
            val recentDeferred = async { repository.getRecentlyPlayed() }
            val frequentDeferred = async { repository.getFrequentlyPlayed() }
            val discoverDeferred = async { repository.getHomeDiscover() }
            val retroDeferred = async { repository.getAvailableRetrospectives() }

            val recent = recentDeferred.await()
            val frequent = frequentDeferred.await()
            val (recentAlbums, artists, sharedPlaylists) = discoverDeferred.await()
            val retro = retroDeferred.await()

            _uiState.value = HomeUiState(
                recentlyPlayed = recent,
                frequentlyPlayed = frequent,
                recentAlbums = recentAlbums,
                discoverArtists = artists,
                sharedPlaylists = sharedPlaylists,
                retrospectiveHighlight = retro.highlight,
                isLoading = false
            )
        }
    }
}
