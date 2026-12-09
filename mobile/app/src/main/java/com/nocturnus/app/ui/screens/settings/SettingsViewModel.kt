package com.nocturnus.app.ui.screens.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.BlockedArtist
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val blockedArtists: List<BlockedArtist> = emptyList(),
    val isLoading: Boolean = true,
    val unblockingNorm: String? = null,
)

class SettingsViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(SettingsUiState())
    val uiState: StateFlow<SettingsUiState> = _uiState.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true)
            val list = repository.getBlockedArtists()
            _uiState.value = SettingsUiState(
                blockedArtists = list,
                isLoading = false,
                unblockingNorm = null,
            )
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
