package com.nocturnus.app.ui.screens.radio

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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.offline.OfflineCollectionMeta
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.ContextMenuTarget
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.TrackRow
import com.nocturnus.app.ui.components.offline.OfflineDownloadButton
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.PlayButtonIconDark
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun DiscoverWeeklyScreen(
    playbackManager: PlaybackManager,
    onBack: () -> Unit,
    onOpenTrackMenu: (Track) -> Unit,
    onOpenHeaderMenu: (ContextMenuTarget.RadioTarget) -> Unit = {},
    onFeedback: (String) -> Unit,
    onPlaylistSaved: () -> Unit = {},
    refreshSignal: Int = 0,
    lastBlockedArtist: String? = null,
    onBlockedArtistConsumed: () -> Unit = {},
    modifier: Modifier = Modifier,
    viewModel: DiscoverWeeklyViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }
    val downloadedTrackIds by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.downloadedTrackIds.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(emptySet()) }
    }
    val inProgressTrackIds by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.inProgressTrackIds.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(emptySet()) }
    }
    val activeTrackId by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackId.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf<String?>(null) }
    }
    val activeTrackProgress by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackProgress.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(0f) }
    }

    LaunchedEffect(refreshSignal) {
        if (refreshSignal > 0) viewModel.refresh()
    }

    LaunchedEffect(lastBlockedArtist) {
        if (!lastBlockedArtist.isNullOrBlank()) {
            viewModel.removeTracksByBlockedArtist(lastBlockedArtist)
            onBlockedArtistConsumed()
        }
    }

    val discovery = state.discovery
    val tracks = state.tracks
    val playableTracks = remember(tracks, isServerReachable, downloadedTrackIds) {
        if (isServerReachable) tracks
        else tracks.filter { downloadedTrackIds.contains(it.id) }
    }
    val covers = remember(discovery?.covers, tracks) {
        discovery?.covers?.takeIf { it.isNotEmpty() }
            ?: tracks.mapNotNull { it.coverPath }.distinct().take(4)
    }
    val primarySrc = if (covers.size >= 4) null else covers.firstOrNull()
    val isGenerating = discovery?.status == "generating"

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
    ) {
        item(key = "top_bar") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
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
                        modifier = Modifier.size(22.dp),
                    )
                }
                if (discovery != null && tracks.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    onOpenHeaderMenu(
                                        ContextMenuTarget.RadioTarget(
                                            title = "Descobertas da Semana",
                                            subtitle = "${tracks.size} músicas",
                                            coverUrl = primarySrc ?: covers.firstOrNull(),
                                            covers = covers,
                                            tracks = tracks,
                                            canRefresh = false,
                                            canSavePlaylist = isServerReachable && !state.isSavingPlaylist && tracks.isNotEmpty(),
                                            isSavingPlaylist = state.isSavingPlaylist,
                                            onRefresh = {},
                                            onSavePlaylist = {
                                                viewModel.saveAsPlaylist(
                                                    onFeedback = onFeedback,
                                                    onSaved = onPlaylistSaved,
                                                )
                                            },
                                        ),
                                    )
                                },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.DotsThreeVerticalBold),
                            contentDescription = "Mais opções",
                            tint = TextPrimary,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }
            }
        }

        item(key = "header") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    modifier = Modifier
                        .size(200.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(
                            Brush.linearGradient(listOf(BrandPurple, BrandAccentSurface)),
                        )
                        .border(1.dp, BorderSubtle, RoundedCornerShape(16.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    if (primarySrc != null || covers.isNotEmpty()) {
                        NocturnusCardCover(
                            src = primarySrc,
                            covers = covers,
                            contentDescription = "Descobertas da Semana",
                            shape = NocturnusCoverShape.Square,
                            size = 200.dp,
                        )
                    } else {
                        Icon(
                            painter = painterResource(NocturnusIcons.BroadcastBold),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(56.dp),
                        )
                    }

                    Row(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .padding(10.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(BackgroundBase.copy(alpha = 0.88f))
                            .border(1.dp, BrandAccentSurface, RoundedCornerShape(6.dp))
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.BroadcastBold),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(12.dp),
                        )
                        Text(
                            text = "SEMANAL",
                            style = NocturnusTypography.labelSmall,
                            color = TextPrimary,
                        )
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "DESCOBERTAS DA SEMANA",
                    style = NocturnusTypography.labelSmall,
                    color = BrandPink,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Descobertas da Semana",
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                    textAlign = TextAlign.Center,
                )
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "Baseada no que você ouviu recentemente • Atualiza toda segunda",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                    textAlign = TextAlign.Center,
                )

                if (discovery != null && (tracks.isNotEmpty() || isGenerating)) {
                    Spacer(modifier = Modifier.height(18.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        // Botão circular Play (BrandPink -> BrandPurple)
                        Box(
                            modifier = Modifier
                                .size(52.dp)
                                .clip(CircleShape)
                                .background(
                                    Brush.verticalGradient(listOf(BrandPink, BrandPurple)),
                                )
                                .clickable(enabled = playableTracks.isNotEmpty()) {
                                    val first = playableTracks.firstOrNull() ?: return@clickable
                                    playbackManager.playTrack(
                                        track = first,
                                        contextQueue = playableTracks,
                                        startIndex = 0,
                                        source = PlaybackSource(
                                            type = "radio",
                                            id = "discover-weekly",
                                        ),
                                    )
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.PlayFill),
                                contentDescription = "Reproduzir",
                                tint = PlayButtonIconDark,
                                modifier = Modifier.size(24.dp),
                            )
                        }

                        // Shuffle
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, CircleShape)
                                .clickable(enabled = playableTracks.isNotEmpty()) {
                                    playbackManager.playShuffle(
                                        tracks = playableTracks,
                                        source = PlaybackSource(
                                            type = "radio",
                                            id = "discover-weekly",
                                        ),
                                    )
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.ShuffleBold),
                                contentDescription = "Aleatório",
                                tint = TextPrimary,
                                modifier = Modifier.size(20.dp),
                            )
                        }

                        // Salvar como playlist (somente online)
                        if (isServerReachable) {
                            Row(
                                modifier = Modifier
                                    .height(44.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SurfaceElevated)
                                    .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                                    .clickable(
                                        enabled = !state.isSavingPlaylist && tracks.isNotEmpty(),
                                    ) {
                                        viewModel.saveAsPlaylist(
                                            onFeedback = onFeedback,
                                            onSaved = onPlaylistSaved,
                                        )
                                    }
                                    .padding(horizontal = 14.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    painter = painterResource(NocturnusIcons.PlaylistBold),
                                    contentDescription = null,
                                    tint = TextPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = if (state.isSavingPlaylist) "Salvando..." else "Salvar como playlist",
                                    style = NocturnusTypography.bodyMedium,
                                    color = TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }

                        // Download offline reutilizando SPEC-12B (OfflineTargetType.RADIO)
                        OfflineDownloadButton(
                            targetType = OfflineTargetType.RADIO,
                            targetId = "discover-weekly",
                            title = "Descobertas da Semana",
                            tracks = tracks,
                            collectionMeta = OfflineCollectionMeta(
                                title = "Descobertas da Semana",
                                subtitle = "Sua seleção semanal",
                                remoteCoverUrl = covers.firstOrNull(),
                            ),
                        )
                    }
                }
            }
        }

        if (isGenerating && discovery != null) {
            item(key = "generating_progress") {
                val target = discovery.targetCount.coerceAtLeast(1)
                val fraction = ((discovery.readyCount + discovery.failedCount).toFloat() / target.toFloat())
                    .coerceIn(0.05f, 1f)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "Preparando novidades • ${discovery.readyCount}/${discovery.targetCount} prontas",
                        style = NocturnusTypography.bodyMedium,
                        color = TextPrimary,
                    )
                    LinearProgressIndicator(
                        progress = { fraction },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(3.dp)
                            .clip(RoundedCornerShape(999.dp)),
                        color = BrandPink,
                        trackColor = BorderSubtle,
                    )
                }
            }
        }

        item(key = "divider") {
            Spacer(modifier = Modifier.height(8.dp))
            HorizontalDivider(
                thickness = 1.dp,
                color = BorderSubtle,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            Spacer(modifier = Modifier.height(8.dp))
        }

        if (state.isLoading) {
            item(key = "loading") {
                Text(
                    text = "Carregando seleção semanal...",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 24.dp),
                )
            }
        } else if (tracks.isEmpty()) {
            item(key = "empty") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 40.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.BroadcastBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(36.dp),
                    )
                    Text(
                        text = if (isGenerating) {
                            "Preparando as primeiras faixas da semana..."
                        } else if (!isServerReachable) {
                            "Nenhuma faixa baixada para ouvir offline."
                        } else {
                            "Sua primeira Descobertas da Semana será preparada automaticamente na próxima segunda-feira."
                        },
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else {
            itemsIndexed(
                items = tracks,
                key = { idx, t -> "${t.id}-$idx" },
            ) { index, track ->
                val isDownloaded = downloadedTrackIds.contains(track.id)
                val isDownloading = inProgressTrackIds.contains(track.id)
                val progress = if (activeTrackId == track.id) activeTrackProgress else null
                val rowEnabled = isServerReachable || isDownloaded

                TrackRow(
                    track = track,
                    index = index,
                    isActive = currentTrack?.id == track.id,
                    isPlaying = isPlaying,
                    isLiked = likedTrackIds.contains(track.id),
                    showCover = true,
                    isDownloaded = isDownloaded,
                    isDownloading = isDownloading,
                    downloadProgress = progress,
                    enabled = rowEnabled,
                    onClick = {
                        if (!rowEnabled) return@TrackRow
                        val startIdx = playableTracks.indexOfFirst { it.id == track.id }
                            .coerceAtLeast(0)
                        playbackManager.playTrack(
                            track = track,
                            contextQueue = playableTracks,
                            startIndex = startIdx,
                            source = PlaybackSource(
                                type = "radio",
                                id = "discover-weekly",
                            ),
                        )
                    },
                    onLikeClick = { playbackManager.toggleLike(track) },
                    onMoreClick = { onOpenTrackMenu(track) },
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }
        }
    }
}
