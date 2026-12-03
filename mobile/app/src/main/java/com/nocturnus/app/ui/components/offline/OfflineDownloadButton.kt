package com.nocturnus.app.ui.components.offline

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.offline.OfflineCollectionMeta
import com.nocturnus.app.data.offline.OfflineTargetState
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.ConfirmDeleteDialog
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary

@Composable
fun OfflineDownloadButton(
    targetType: OfflineTargetType,
    targetId: String,
    title: String,
    tracks: List<Track>,
    collectionMeta: OfflineCollectionMeta? = null,
    modifier: Modifier = Modifier,
) {
    if (!AppDependencies.isOfflineInitialized) return

    val userId = ApiClient.userId
    val downloadManager = AppDependencies.offlineDownloadManager
    val reachabilityMonitor = AppDependencies.reachabilityMonitor

    val targetState by remember(userId, targetType, targetId) {
        downloadManager.observeTargetState(userId, targetType, targetId)
    }.collectAsStateWithLifecycle(initialValue = OfflineTargetState.NotDownloaded)

    var showMobileDataDialog by remember { mutableStateOf(false) }
    var showRemoveDialog by remember { mutableStateOf(false) }
    var showCancelDialog by remember { mutableStateOf(false) }

    val startDownload: () -> Unit = {
        val meta = collectionMeta ?: OfflineCollectionMeta(title = title)
        downloadManager.downloadCollection(
            userId = userId,
            targetType = targetType,
            targetId = targetId,
            collectionMeta = meta,
            tracks = tracks,
        )
    }

    val isDownloaded = targetState is OfflineTargetState.Downloaded
    val isInProgress = targetState is OfflineTargetState.Queued || targetState is OfflineTargetState.Downloading

    Box(
        modifier = modifier
            .size(44.dp)
            .clip(CircleShape)
            .background(if (isDownloaded) BrandAccentSurface else SurfaceElevated)
            .border(
                width = 1.dp,
                color = if (isDownloaded) BrandPink else BorderSubtle,
                shape = CircleShape,
            )
            .clickable {
                when (targetState) {
                    is OfflineTargetState.Downloaded -> showRemoveDialog = true
                    is OfflineTargetState.Queued,
                    is OfflineTargetState.Downloading -> showCancelDialog = true
                    else -> {
                        if (tracks.isEmpty()) {
                            AppDependencies.emitOfflineFeedback("Nenhuma música disponível para baixar")
                        } else if (!reachabilityMonitor.isServerReachable.value) {
                            AppDependencies.emitOfflineFeedback("Conecte-se ao servidor para baixar")
                        } else if (reachabilityMonitor.isOnMeteredCellular.value) {
                            showMobileDataDialog = true
                        } else {
                            startDownload()
                        }
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        when (val st = targetState) {
            is OfflineTargetState.Downloaded -> {
                Icon(
                    painter = painterResource(NocturnusIcons.CheckCircleBold),
                    contentDescription = "Baixado",
                    tint = BrandPink,
                    modifier = Modifier.size(20.dp),
                )
            }
            is OfflineTargetState.Queued -> {
                CircularProgressIndicator(
                    modifier = Modifier.size(22.dp),
                    strokeWidth = 2.dp,
                    color = BrandPink,
                    trackColor = BorderSubtle,
                )
            }
            is OfflineTargetState.Downloading -> {
                val fraction = if (st.total > 0) {
                    ((st.completed.toFloat() + st.currentProgress.coerceIn(0f, 1f)) / st.total.toFloat()).coerceIn(0.05f, 1f)
                } else {
                    0.1f
                }
                CircularProgressIndicator(
                    progress = { fraction },
                    modifier = Modifier.size(22.dp),
                    strokeWidth = 2.dp,
                    color = BrandPink,
                    trackColor = BorderSubtle,
                )
            }
            else -> {
                Icon(
                    painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                    contentDescription = "Baixar",
                    tint = TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }

    if (showMobileDataDialog) {
        MobileDataDownloadDialog(
            onDismiss = { showMobileDataDialog = false },
            onConfirm = {
                showMobileDataDialog = false
                startDownload()
            },
        )
    }

    if (showRemoveDialog) {
        ConfirmDeleteDialog(
            title = "Remover download?",
            message = "As músicas serão removidas apenas deste dispositivo.",
            confirmLabel = "Remover",
            onDismiss = { showRemoveDialog = false },
            onConfirm = {
                showRemoveDialog = false
                downloadManager.removeDownload(userId, targetType, targetId)
            },
        )
    }

    if (showCancelDialog) {
        ConfirmDeleteDialog(
            title = "Cancelar download?",
            message = "O download em andamento será interrompido.",
            confirmLabel = "Cancelar download",
            onDismiss = { showCancelDialog = false },
            onConfirm = {
                showCancelDialog = false
                downloadManager.removeDownload(userId, targetType, targetId)
            },
        )
    }
}
