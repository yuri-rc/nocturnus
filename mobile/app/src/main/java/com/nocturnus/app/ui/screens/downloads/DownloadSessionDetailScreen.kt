package com.nocturnus.app.ui.screens.downloads

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.nocturnus.app.data.model.DownloadTrackItem
import com.nocturnus.app.ui.components.ManualLinkSheet
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun DownloadSessionDetailScreen(
    sessionId: String,
    viewModel: DownloadsViewModel,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val lifecycleOwner = LocalLifecycleOwner.current
    var manualLinkTrack by remember { mutableStateOf<DownloadTrackItem?>(null) }

    LaunchedEffect(lifecycleOwner, viewModel) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            viewModel.runPollingLoop()
        }
    }

    val session = remember(state.sessions, sessionId) {
        state.sessions.firstOrNull { it.key == sessionId }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp)
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onBack,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.CaretLeftBold),
                    contentDescription = "Voltar",
                    tint = TextPrimary,
                    modifier = Modifier.size(24.dp),
                )
            }
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = session?.title?.ifBlank { "Sessão de download" } ?: "Sessão de download",
                style = NocturnusTypography.titleLarge,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        val feedback = state.feedbackMessage
        if (!feedback.isNullOrBlank()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 8.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(SurfaceElevated)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                    .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = feedback,
                    style = NocturnusTypography.labelMedium,
                    color = TextPrimary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { viewModel.clearFeedback() },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.XBold),
                        contentDescription = "Fechar aviso",
                        tint = TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }

        if (session == null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (state.isLoading) "Carregando sessão..." else "Sessão não encontrada.",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                )
            }
        } else {
            val progress = if (session.total > 0) {
                (session.completed.toFloat() / session.total.toFloat()).coerceIn(0f, 1f)
            } else {
                0f
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(BorderSubtle),
                ) {
                    if (progress > 0f) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(progress)
                                .fillMaxHeight()
                                .clip(RoundedCornerShape(2.dp))
                                .background(BrandPink),
                        )
                    }
                }
                Text(
                    text = formatSessionCounters(session),
                    style = NocturnusTypography.labelSmall,
                    color = TextSecondary,
                )
            }

            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                items(
                    items = session.tracks,
                    key = { it.jobId },
                ) { track ->
                    DownloadTrackRow(
                        track = track,
                        isSubmitting = track.jobId in state.submittingJobIds,
                        onRetry = { viewModel.retryJob(track.jobId) },
                        onOpenManualLink = { manualLinkTrack = track },
                        onCancel = { viewModel.cancelJob(track.jobId) },
                    )
                }
            }
        }
    }

    val activeTrackForLink = manualLinkTrack
    if (activeTrackForLink != null) {
        ManualLinkSheet(
            track = activeTrackForLink,
            isSubmitting = activeTrackForLink.jobId in state.submittingJobIds,
            onDismiss = { manualLinkTrack = null },
            onSubmit = { url ->
                viewModel.retryWithLink(activeTrackForLink, url)
                manualLinkTrack = null
            },
        )
    }
}

@Composable
private fun DownloadTrackRow(
    track: DownloadTrackItem,
    isSubmitting: Boolean,
    onRetry: () -> Unit,
    onOpenManualLink: () -> Unit,
    onCancel: () -> Unit,
) {
    val cancelled = track.isCancelled()
    val statusLower = track.status.lowercase()
    val isRunning = statusLower == "running" || statusLower == "downloading" || statusLower == "processing"
    val isPending = statusLower == "pending"
    val isCompleted = statusLower == "completed"
    val isFailed = statusLower == "failed" && !cancelled

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 64.dp)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when {
            cancelled -> {
                Icon(
                    painter = painterResource(NocturnusIcons.ProhibitBold),
                    contentDescription = "Cancelada",
                    tint = TextSecondary,
                    modifier = Modifier.size(22.dp),
                )
            }

            isCompleted -> {
                Icon(
                    painter = painterResource(NocturnusIcons.CheckCircleBold),
                    contentDescription = "Concluída",
                    tint = TextPrimary,
                    modifier = Modifier.size(22.dp),
                )
            }

            isRunning -> {
                RotatingStatusIcon(
                    iconRes = NocturnusIcons.CircleNotchBold,
                    contentDescription = "Baixando",
                )
            }

            isPending -> {
                Icon(
                    painter = painterResource(NocturnusIcons.ClockBold),
                    contentDescription = "Na fila",
                    tint = TextSecondary,
                    modifier = Modifier.size(22.dp),
                )
            }

            else -> {
                Icon(
                    painter = painterResource(NocturnusIcons.WarningCircleBold),
                    contentDescription = "Falha",
                    tint = TextPrimary,
                    modifier = Modifier.size(22.dp),
                )
            }
        }

        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = track.title.ifBlank { "Faixa" },
                style = NocturnusTypography.bodyMedium,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val statusText = when {
                cancelled -> "Cancelada"
                isCompleted -> "Concluída"
                isRunning -> "Baixando..."
                isPending -> "Na fila"
                else -> track.error?.takeIf { it.isNotBlank() } ?: "Falha na ingestão"
            }
            Text(
                text = statusText,
                style = NocturnusTypography.labelSmall,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            when {
                isSubmitting -> {
                    Box(
                        modifier = Modifier.size(44.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        RotatingStatusIcon(
                            iconRes = NocturnusIcons.SpinnerBold,
                            contentDescription = "Processando",
                        )
                    }
                }

                isRunning || isPending -> {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onCancel,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.XBold),
                            contentDescription = "Cancelar",
                            tint = TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }

                isFailed || isCompleted -> {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onRetry,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ArrowCounterClockwiseBold),
                            contentDescription = "Tentar novamente",
                            tint = TextPrimary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onOpenManualLink,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.LinkBold),
                            contentDescription = "Informar link manual",
                            tint = TextPrimary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RotatingStatusIcon(
    iconRes: Int,
    contentDescription: String,
) {
    val infiniteTransition = rememberInfiniteTransition(label = "track_spinner")
    val rotation by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "track_rotation",
    )
    Icon(
        painter = painterResource(iconRes),
        contentDescription = contentDescription,
        tint = BrandPink,
        modifier = Modifier
            .size(22.dp)
            .rotate(rotation),
    )
}
