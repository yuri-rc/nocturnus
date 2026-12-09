package com.nocturnus.app.ui.screens.downloads

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nocturnus.app.data.model.DownloadSession
import com.nocturnus.app.data.model.DownloadTrackItem
import com.nocturnus.app.data.model.DownloadWorkerStatus
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class DownloadsUiState(
    val workerStatus: DownloadWorkerStatus = DownloadWorkerStatus(),
    val sessions: List<DownloadSession> = emptyList(),
    val isLoading: Boolean = true,
    val error: String? = null,
    val submittingJobIds: Set<String> = emptySet(),
    val feedbackMessage: String? = null,
)

class DownloadsViewModel : ViewModel() {
    private val repository = AppDependencies.repository

    private val _uiState = MutableStateFlow(DownloadsUiState())
    val uiState: StateFlow<DownloadsUiState> = _uiState.asStateFlow()
    private var lastCompletedSnapshot: Map<String, Int>? = null

    suspend fun runPollingLoop() {
        refresh(silent = _uiState.value.sessions.isNotEmpty())
        while (true) {
            delay(3000L)
            refresh(silent = true)
        }
    }

    fun refresh(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _uiState.update {
                    it.copy(
                        isLoading = it.sessions.isEmpty(),
                        error = null,
                    )
                }
            }

            val (sessionsResult, workerStatus) = coroutineScope {
                val sessionsDeferred = async { repository.getDownloadSessionsResult() }
                val workerDeferred = async { repository.getDownloadWorkerStatus() }
                sessionsDeferred.await() to workerDeferred.await()
            }

            sessionsResult.onSuccess { sessions ->
                val currentCompleted = sessions.associate { it.key to it.completed }
                val prev = lastCompletedSnapshot
                if (prev != null && currentCompleted.any { (key, count) -> count > (prev[key] ?: 0) }) {
                    AppDependencies.dataInvalidationBus.invalidate(
                        DataDomain.LIBRARY,
                        DataDomain.HOME,
                        DataDomain.RELEASES,
                    )
                }
                lastCompletedSnapshot = currentCompleted

                _uiState.update {
                    it.copy(
                        workerStatus = workerStatus,
                        sessions = sessions,
                        isLoading = false,
                        error = null,
                    )
                }
            }.onFailure {
                _uiState.update { state ->
                    state.copy(
                        workerStatus = workerStatus,
                        isLoading = false,
                        error = if (state.sessions.isEmpty()) {
                            "Não foi possível carregar os downloads."
                        } else {
                            state.error
                        },
                    )
                }
            }
        }
    }

    fun retryJob(jobId: String) {
        if (jobId.isBlank() || jobId in _uiState.value.submittingJobIds) return
        viewModelScope.launch {
            _uiState.update { it.copy(submittingJobIds = it.submittingJobIds + jobId) }
            val ok = repository.retryJob(jobId)
            _uiState.update {
                it.copy(
                    submittingJobIds = it.submittingJobIds - jobId,
                    feedbackMessage = if (ok) {
                        "Faixa re-enfileirada para download."
                    } else {
                        "Não foi possível re-enfileirar a faixa."
                    },
                )
            }
            refresh(silent = true)
        }
    }

    fun retryWithLink(track: DownloadTrackItem, sourceUrl: String) {
        val jobId = track.jobId
        val cleanUrl = sourceUrl.trim()
        if (jobId.isBlank() || cleanUrl.isBlank() || jobId in _uiState.value.submittingJobIds) return
        viewModelScope.launch {
            _uiState.update { it.copy(submittingJobIds = it.submittingJobIds + jobId) }
            val ok = repository.retryWithLink(
                jobId = jobId,
                query = track.query,
                sourceUrl = cleanUrl,
            )
            _uiState.update {
                it.copy(
                    submittingJobIds = it.submittingJobIds - jobId,
                    feedbackMessage = if (ok) {
                        "Link enviado e faixa re-enfileirada."
                    } else {
                        "Não foi possível enviar o link."
                    },
                )
            }
            refresh(silent = true)
        }
    }

    fun cancelJob(jobId: String) {
        if (jobId.isBlank() || jobId in _uiState.value.submittingJobIds) return
        viewModelScope.launch {
            _uiState.update { it.copy(submittingJobIds = it.submittingJobIds + jobId) }
            val ok = repository.cancelJob(jobId)
            _uiState.update {
                it.copy(
                    submittingJobIds = it.submittingJobIds - jobId,
                    feedbackMessage = if (ok) {
                        "Download cancelado."
                    } else {
                        "Não foi possível cancelar o download."
                    },
                )
            }
            refresh(silent = true)
        }
    }

    fun clearFeedback() {
        _uiState.update { it.copy(feedbackMessage = null) }
    }
}

internal fun DownloadTrackItem.isCancelled(): Boolean =
    status.equals("cancelled", ignoreCase = true) ||
        (status.equals("failed", ignoreCase = true) && error.equals("Cancelled by user", ignoreCase = true))

internal fun formatSessionCounters(session: DownloadSession): String {
    val parts = mutableListOf("${session.completed}/${session.total} concluídas")
    if (session.running > 0) parts.add("${session.running} em andamento")
    if (session.pending > 0) parts.add("${session.pending} na fila")
    if (session.failed > 0) {
        parts.add(if (session.failed == 1) "1 falha" else "${session.failed} falhas")
    }
    return parts.joinToString(" • ")
}
