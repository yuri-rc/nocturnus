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
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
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
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.delay

@Composable
fun ArtistRadioScreen(
    artistId: String,
    playbackManager: PlaybackManager,
    onBack: () -> Unit,
    onOpenTrackMenu: (track: Track, seedArtistName: String) -> Unit,
    onShowMessage: (String) -> Unit,
    blockedArtistRemovedSignal: Pair<Int, String> = 0 to "",
    modifier: Modifier = Modifier,
    viewModel: ArtistRadioViewModel = viewModel(
        key = "artist_radio_$artistId",
        factory = ArtistRadioViewModel.factory(artistId),
    ),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val shuffleEnabled by playbackManager.shuffleEnabled.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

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
    val activeDownloadTrackId by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackId.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf<String?>(null) }
    }
    val activeDownloadProgress by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackProgress.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(0f) }
    }
    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }

    val radio = state.radio
    val isGenerating = radio?.status == "generating"
    val isReady = radio?.status == "ready"
    val isEmptyState = !state.isLoading && (radio == null || radio.status == "idle")

    // Polling a cada 3000ms enquanto status == "generating"
    LaunchedEffect(radio?.status, isServerReachable) {
        if (radio?.status != "generating" || !isServerReachable) return@LaunchedEffect
        while (true) {
            delay(3000L)
            viewModel.load(silent = true)
        }
    }

    LaunchedEffect(blockedArtistRemovedSignal.first) {
        if (blockedArtistRemovedSignal.first > 0 && blockedArtistRemovedSignal.second.isNotBlank()) {
            viewModel.removeBlockedArtistLocally(blockedArtistRemovedSignal.second)
        }
    }

    val seedName = state.artist?.name ?: radio?.artistName ?: "Artista"
    val seedCover = state.artist?.coverPath ?: radio?.artistCover
    val source = remember(artistId) { PlaybackSource("radio", artistId) }

    val featuredSubtitle = remember(radio, state.tracks.size) {
        val featured = radio?.featuredArtists.orEmpty()
        when {
            featured.size >= 2 -> "Com ${featured[0]}, ${featured[1]} e mais"
            featured.size == 1 -> "Com ${featured[0]} e mais"
            state.tracks.isNotEmpty() -> "${state.tracks.size} ${if (state.tracks.size == 1) "música" else "músicas"}"
            else -> "Mix de descoberta baseado neste artista"
        }
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        item(key = "top_bar") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .padding(horizontal = 8.dp),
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
            }
        }

        item(key = "header") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
            ) {
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(modifier = Modifier.size(200.dp)) {
                        NocturnusCardCover(
                            src = seedCover,
                            contentDescription = seedName,
                            shape = NocturnusCoverShape.Square,
                            size = 200.dp,
                        )
                        Row(
                            modifier = Modifier
                                .align(Alignment.BottomStart)
                                .padding(10.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(BackgroundBase.copy(alpha = 0.88f))
                                .border(1.dp, BrandAccentSurface, RoundedCornerShape(6.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.BroadcastBold),
                                contentDescription = null,
                                tint = BrandPink,
                                modifier = Modifier.size(12.dp),
                            )
                            Text(
                                text = "RÁDIO",
                                style = NocturnusTypography.labelSmall,
                                color = TextPrimary,
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "RÁDIO DO ARTISTA",
                    style = NocturnusTypography.labelSmall,
                    color = BrandPink,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Rádio de $seedName",
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = featuredSubtitle,
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )

                if (radio != null && (isReady || isGenerating)) {
                    Spacer(modifier = Modifier.height(16.dp))
                    val canPlay = state.tracks.isNotEmpty()
                    val isPlayingRadio = isPlaying && state.tracks.any { it.id == currentTrack?.id }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .alpha(if (canPlay) 1f else 0.45f)
                                .clip(CircleShape)
                                .background(
                                    Brush.verticalGradient(listOf(BrandPink, BrandPurple)),
                                )
                                .clickable(
                                    enabled = canPlay,
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = {
                                        if (isPlayingRadio) {
                                            playbackManager.togglePlayPause(forcePause = true)
                                        } else {
                                            playbackManager.playTrack(
                                                track = state.tracks.first(),
                                                contextQueue = state.tracks,
                                                startIndex = 0,
                                                source = source,
                                            )
                                        }
                                    },
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(
                                    if (isPlayingRadio) NocturnusIcons.PauseFill else NocturnusIcons.PlayFill,
                                ),
                                contentDescription = if (isPlayingRadio) "Pausar" else "Reproduzir",
                                tint = TextPrimary,
                                modifier = Modifier.size(22.dp),
                            )
                        }

                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .alpha(if (canPlay) 1f else 0.45f)
                                .clip(CircleShape)
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, CircleShape)
                                .clickable(
                                    enabled = canPlay,
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = { playbackManager.playShuffle(state.tracks, source) },
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.ShuffleBold),
                                contentDescription = "Ordem aleatória",
                                tint = if (shuffleEnabled) BrandPink else TextPrimary,
                                modifier = Modifier.size(20.dp),
                            )
                        }

                        if (isReady && state.tracks.isNotEmpty()) {
                            OfflineDownloadButton(
                                targetType = OfflineTargetType.RADIO,
                                targetId = radio.id,
                                title = "Rádio de $seedName",
                                tracks = state.tracks,
                                collectionMeta = OfflineCollectionMeta(
                                    title = "Rádio de $seedName",
                                    subtitle = featuredSubtitle,
                                    artistId = artistId,
                                    artistName = seedName,
                                    artistCoverUrl = seedCover,
                                    remoteCoverUrl = seedCover,
                                ),
                            )
                        }

                        val canRefresh = !isGenerating && !state.isSubmitting && isServerReachable
                        val canSave = isReady && isServerReachable && !state.isSavingPlaylist && state.tracks.isNotEmpty()
                        var radioMenuExpanded by remember { mutableStateOf(false) }
                        Box {
                            Box(
                                modifier = Modifier
                                    .size(42.dp)
                                    .clip(CircleShape)
                                    .background(SurfaceElevated)
                                    .border(1.dp, BorderSubtle, CircleShape)
                                    .clickable(
                                        interactionSource = remember { MutableInteractionSource() },
                                        indication = null,
                                        onClick = { radioMenuExpanded = true },
                                    ),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    painter = painterResource(NocturnusIcons.DotsThreeVerticalBold),
                                    contentDescription = "Mais opções",
                                    tint = TextPrimary,
                                    modifier = Modifier.size(20.dp),
                                )
                            }

                            DropdownMenu(
                                expanded = radioMenuExpanded,
                                onDismissRequest = { radioMenuExpanded = false },
                                containerColor = SurfaceElevated,
                            ) {
                                DropdownMenuItem(
                                    text = {
                                        Text(
                                            text = "Atualizar rádio",
                                            style = NocturnusTypography.bodyMedium,
                                            color = if (canRefresh) TextPrimary else TextSecondary,
                                        )
                                    },
                                    leadingIcon = {
                                        Icon(
                                            painter = painterResource(NocturnusIcons.ArrowCounterClockwiseBold),
                                            contentDescription = null,
                                            tint = if (canRefresh) TextPrimary else TextSecondary,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    },
                                    enabled = canRefresh,
                                    onClick = {
                                        radioMenuExpanded = false
                                        viewModel.generateRadio(onShowMessage)
                                    },
                                )
                                if (isReady && isServerReachable) {
                                    DropdownMenuItem(
                                        text = {
                                            Text(
                                                text = if (state.isSavingPlaylist) "Salvando..." else "Salvar como playlist",
                                                style = NocturnusTypography.bodyMedium,
                                                color = if (canSave) TextPrimary else TextSecondary,
                                            )
                                        },
                                        leadingIcon = {
                                            Icon(
                                                painter = painterResource(NocturnusIcons.PlaylistBold),
                                                contentDescription = null,
                                                tint = if (canSave) TextPrimary else TextSecondary,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        },
                                        enabled = canSave,
                                        onClick = {
                                            radioMenuExpanded = false
                                            viewModel.saveAsPlaylist(onShowMessage)
                                        },
                                    )
                                }
                            }
                        }
                    }
                }

                if (isGenerating && radio != null) {
                    Spacer(modifier = Modifier.height(16.dp))
                    val target = radio.targetCount.coerceAtLeast(1)
                    val progress = ((radio.readyCount + radio.failedCount).toFloat() / target.toFloat())
                        .coerceIn(0.04f, 1f)
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.BroadcastBold),
                                contentDescription = null,
                                tint = BrandPink,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = "Gerando rádio • ${radio.readyCount} de ${radio.targetCount} faixas prontas",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                            )
                        }
                        LinearProgressIndicator(
                            progress = { progress },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(3.dp)
                                .clip(RoundedCornerShape(999.dp)),
                            color = BrandPink,
                            trackColor = BorderSubtle,
                        )
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                Spacer(modifier = Modifier.height(8.dp))
            }
        }

        if (state.isLoading) {
            item(key = "loading") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 48.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Carregando rádio...",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }
        } else if (isEmptyState) {
            item(key = "empty") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 48.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.BroadcastBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(40.dp),
                    )
                    Text(
                        text = "Esta rádio ainda não foi gerada",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(BrandAccentSurface)
                            .border(1.dp, BrandPink, RoundedCornerShape(8.dp))
                            .alpha(if (isServerReachable && !state.isSubmitting) 1f else 0.5f)
                            .clickable(
                                enabled = isServerReachable && !state.isSubmitting,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { viewModel.generateRadio(onShowMessage) },
                            )
                            .padding(horizontal = 24.dp, vertical = 12.dp),
                    ) {
                        Text(
                            text = when {
                                !isServerReachable -> "Indisponível offline"
                                state.isSubmitting -> "Iniciando..."
                                else -> "Gerar rádio"
                            },
                            style = NocturnusTypography.titleMedium,
                            color = TextPrimary,
                        )
                    }
                }
            }
        } else if (state.tracks.isEmpty()) {
            item(key = "no_tracks") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 48.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.BroadcastBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(40.dp),
                    )
                    Text(
                        text = if (isGenerating) {
                            "Preparando as primeiras faixas da rádio..."
                        } else {
                            "Nenhuma faixa disponível nesta rádio."
                        },
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else {
            itemsIndexed(
                items = state.tracks,
                key = { idx, track -> "${track.id}_$idx" },
            ) { idx, track ->
                val isCurrent = currentTrack?.id == track.id
                val isLiked = likedTrackIds.contains(track.id)
                val isDownloaded = downloadedTrackIds.contains(track.id)
                val isTrackDownloading = inProgressTrackIds.contains(track.id)
                val trackProgress = if (activeDownloadTrackId == track.id) activeDownloadProgress else null

                TrackRow(
                    track = track,
                    index = idx,
                    isActive = isCurrent,
                    isPlaying = isCurrent && isPlaying,
                    isLiked = isLiked,
                    isDownloaded = isDownloaded,
                    isDownloading = isTrackDownloading,
                    downloadProgress = trackProgress,
                    showCover = true,
                    onClick = {
                        playbackManager.playTrack(
                            track = track,
                            contextQueue = state.tracks,
                            startIndex = idx,
                            source = source,
                        )
                    },
                    onLikeClick = { playbackManager.toggleLike(track) },
                    onMoreClick = { onOpenTrackMenu(track, seedName) },
                )
            }
        }
    }
}
