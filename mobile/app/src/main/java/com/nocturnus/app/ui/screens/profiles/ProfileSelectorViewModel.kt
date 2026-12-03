package com.nocturnus.app.ui.screens.profiles

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.UserProfile
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class ProfileSelectorUiState(
    val profiles: List<UserProfile> = emptyList(),
    val isLoading: Boolean = true,
    val hasError: Boolean = false,
    val isCreating: Boolean = false,
    val createError: String? = null,
)

class ProfileSelectorViewModel(
    private val repository: NocturnusRepository = AppDependencies.repository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(ProfileSelectorUiState())
    val uiState: StateFlow<ProfileSelectorUiState> = _uiState.asStateFlow()

    init {
        loadProfiles()
    }

    fun loadProfiles() {
        viewModelScope.launch {
            if (_uiState.value.profiles.isEmpty()) {
                _uiState.value = _uiState.value.copy(isLoading = true, hasError = false)
            }
            repository.getUsers()
                .onSuccess { list ->
                    _uiState.value = _uiState.value.copy(
                        profiles = list,
                        isLoading = false,
                        hasError = false,
                    )
                }
                .onFailure {
                    if (_uiState.value.profiles.isEmpty()) {
                        _uiState.value = _uiState.value.copy(
                            isLoading = false,
                            hasError = true,
                        )
                    } else {
                        _uiState.value = _uiState.value.copy(isLoading = false)
                    }
                }
        }
    }

    fun createProfile(name: String, onSuccess: (UserProfile) -> Unit) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) {
            _uiState.value = _uiState.value.copy(createError = "Informe um nome para o perfil.")
            return
        }
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isCreating = true, createError = null)
            repository.createUser(trimmed)
                .onSuccess { created ->
                    _uiState.value = _uiState.value.copy(
                        profiles = _uiState.value.profiles + created,
                        isCreating = false,
                        createError = null,
                    )
                    onSuccess(created)
                }
                .onFailure {
                    _uiState.value = _uiState.value.copy(
                        isCreating = false,
                        createError = "Não foi possível criar o perfil.",
                    )
                }
        }
    }

    fun deleteProfile(profile: UserProfile, onDeleted: () -> Unit = {}) {
        viewModelScope.launch {
            val ok = repository.deleteUser(profile.id)
            if (ok) {
                _uiState.value = _uiState.value.copy(
                    profiles = _uiState.value.profiles.filterNot { it.id == profile.id },
                )
                onDeleted()
            }
        }
    }

    fun clearCreateError() {
        if (_uiState.value.createError != null) {
            _uiState.value = _uiState.value.copy(createError = null)
        }
    }
}
