package com.nocturnus.app.ui.screens.playlists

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
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.data.offline.OfflineCollectionMeta
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.components.TrackFilterInput
import com.nocturnus.app.ui.components.TrackRow
import com.nocturnus.app.ui.components.offline.OfflineDownloadButton
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import java.util.Locale

@Composable
fun PlaylistDetailScreen(
    playlistId: String,
    playbackManager: PlaybackManager,
    filterTrigger: Int = 0,
    onFilterConsumed: () -> Unit = {},
    onBack: () -> Unit,
    onOpenHeaderMenu: (Playlist, List<Track>) -> Unit,
    onOpenTrackMenu: (Track, String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: PlaylistDetailViewModel = viewModel(
        key = "playlist_$playlistId",
        factory = PlaylistDetailViewModel.factory(playlistId),
    ),
) {
    ObserveScreenRevalidation(
        domains = PlaylistDetailViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val shuffleEnabled by playbackManager.shuffleEnabled.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()
    val downloadedTrackIds by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.downloadedTrackIds.collectAsStateWithLifecycle()
    } else {
        remember { androidx.compose.runtime.mutableStateOf(emptySet()) }
    }
    val inProgressTrackIds by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.inProgressTrackIds.collectAsStateWithLifecycle()
    } else {
        remember { androidx.compose.runtime.mutableStateOf(emptySet()) }
    }
    val activeDownloadTrackId by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackId.collectAsStateWithLifecycle()
    } else {
        remember { androidx.compose.runtime.mutableStateOf<String?>(null) }
    }
    val activeDownloadProgress by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.activeTrackProgress.collectAsStateWithLifecycle()
    } else {
        remember { androidx.compose.runtime.mutableStateOf(0f) }
    }
    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }
    var isFilterVisible by remember { mutableStateOf(false) }
    var wasOffline by remember { mutableStateOf(!isServerReachable) }
    val listState = rememberLazyListState()
    val density = LocalDensity.current
    val imeBottomPx = WindowInsets.ime.getBottom(density)
    val navBottomPx = WindowInsets.navigationBars.getBottom(density)
    val extraImeDp = with(density) { (imeBottomPx - navBottomPx).coerceAtLeast(0).toDp() }

    LaunchedEffect(filterTrigger) {
        if (filterTrigger > 0) {
            isFilterVisible = true
            onFilterConsumed()
        }
    }

    LaunchedEffect(isFilterVisible, imeBottomPx) {
        if (isFilterVisible) {
            listState.animateScrollToItem(1)
        }
    }

    LaunchedEffect(isServerReachable) {
        if (wasOffline && isServerReachable) {
            viewModel.load(silent = true)
        }
        wasOffline = !isServerReachable
    }

    val playlist = state.playlist
    val tracks = state.tracks
    val filteredTracks = state.filteredTracks

    if (state.isLoading) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            PlaylistTopBar(onBack = onBack, onMoreClick = null)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    modifier = Modifier
                        .size(220.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SurfaceElevated),
                )
                Spacer(modifier = Modifier.height(16.dp))
                repeat(5) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(56.dp)
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(SurfaceElevated),
                    )
                }
            }
        }
        return
    }

    if (playlist == null || state.error != null) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            PlaylistTopBar(onBack = onBack, onMoreClick = null)
            Box(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.WarningCircleBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(32.dp),
                    )
                    Text(
                        text = state.error ?: "Playlist não encontrada",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                    Box(
                        modifier = Modifier
                            .height(44.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                            .clickable(onClick = viewModel::load)
                            .padding(horizontal = 16.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = "Tentar novamente",
                            style = NocturnusTypography.bodyMedium,
                            color = TextPrimary,
                        )
                    }
                }
            }
        }
        return
    }

    val source = remember(playlist.id) { PlaybackSource("playlist", playlist.id) }
    val totalDuration = remember(tracks) { formatPlaylistDuration(tracks) }

    LazyColumn(
        state = listState,
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 24.dp + extraImeDp),
    ) {
        item(key = "top_bar") {
            PlaylistTopBar(
                onBack = onBack,
                onMoreClick = { onOpenHeaderMenu(playlist, tracks.filter { it.isPlayable }) },
            )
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
                    NocturnusCardCover(
                        src = playlist.coverPath,
                        covers = playlist.covers,
                        contentDescription = playlist.name,
                        shape = NocturnusCoverShape.Square,
                        size = 220.dp,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)),
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "PLAYLIST",
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = playlist.name,
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                )
                if (!playlist.description.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = playlist.description,
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                val sharedSuffix = if (playlist.isShared) {
                    if (playlist.userId == com.nocturnus.app.data.api.ApiClient.userId || playlist.ownerName.isNullOrBlank()) {
                        " • Compartilhada"
                    } else {
                        " • Compartilhada por ${playlist.ownerName}"
                    }
                } else {
                    ""
                }
                Text(
                    text = if (tracks.size == 1) {
                        "1 música • $totalDuration$sharedSuffix"
                    } else {
                        "${tracks.size} músicas • $totalDuration$sharedSuffix"
                    },
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                )

                Spacer(modifier = Modifier.height(16.dp))

                val playableFilteredTracks = if (isServerReachable) {
                    filteredTracks.filter { it.isPlayable }
                } else {
                    filteredTracks.filter { it.isPlayable && downloadedTrackIds.contains(it.id) }
                }
                val canPlay = playableFilteredTracks.isNotEmpty()
                val isPlayingFromPlaylist = isPlaying && playableFilteredTracks.any { it.id == currentTrack?.id }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .alpha(if (canPlay) 1f else 0.45f)
                            .clip(CircleShape)
                            .background(Brush.verticalGradient(listOf(BrandPink, BrandPurple)))
                            .clickable(
                                enabled = canPlay,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    if (isPlayingFromPlaylist) {
                                        playbackManager.togglePlayPause(forcePause = true)
                                    } else {
                                        playbackManager.playTrack(
                                            track = playableFilteredTracks.first(),
                                            contextQueue = playableFilteredTracks,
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
                                if (isPlayingFromPlaylist) NocturnusIcons.PauseFill else NocturnusIcons.PlayFill,
                            ),
                            contentDescription = if (isPlayingFromPlaylist) "Pausar" else "Reproduzir playlist",
                            tint = TextPrimary,
                            modifier = Modifier.size(24.dp),
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .alpha(if (canPlay) 1f else 0.45f)
                            .clip(CircleShape)
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, CircleShape)
                            .clickable(
                                enabled = canPlay,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { playbackManager.playShuffle(playableFilteredTracks, source) },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ShuffleBold),
                            contentDescription = "Ordem aleatória",
                            tint = if (shuffleEnabled) BrandPink else TextPrimary,
                            modifier = Modifier.size(24.dp),
                        )
                    }

                    OfflineDownloadButton(
                        targetType = OfflineTargetType.PLAYLIST,
                        targetId = playlist.id,
                        title = playlist.name,
                        tracks = tracks.filter { it.isPlayable },
                        collectionMeta = OfflineCollectionMeta(
                            title = playlist.name,
                            subtitle = "${tracks.size} músicas",
                            description = playlist.description,
                            ownerUserId = playlist.userId,
                            isShared = playlist.isShared,
                            remoteCoverUrl = ApiClient.coverUrl(playlist.coverPath),
                        ),
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                Spacer(modifier = Modifier.height(8.dp))
            }
        }

        if (tracks.isNotEmpty() && isFilterVisible) {
            item(key = "filter_input") {
                TrackFilterInput(
                    query = state.filterQuery,
                    onQueryChange = viewModel::onFilterChange,
                    placeholder = "Filtrar músicas",
                    autoFocus = true,
                    onClose = {
                        isFilterVisible = false
                        viewModel.onFilterChange("")
                    },
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
        }

        if (tracks.isEmpty()) {
            item(key = "empty") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 48.dp, horizontal = 24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Nenhuma música nesta playlist",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else if (filteredTracks.isEmpty()) {
            item(key = "filter_empty") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 36.dp, horizontal = 24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Nenhuma música encontrada para \"${state.filterQuery.trim()}\"",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else {
            itemsIndexed(
                items = filteredTracks,
                key = { index, t -> "${t.id}_$index" },
                contentType = { _, _ -> "track" },
            ) { index, track ->
                val isActive = currentTrack?.id == track.id
                val isTrackDownloaded = downloadedTrackIds.contains(track.id)
                val isRowEnabled = track.isPlayable && (isServerReachable || isTrackDownloaded)
                val playableQueue = if (isServerReachable) {
                    filteredTracks
                } else {
                    filteredTracks.filter { downloadedTrackIds.contains(it.id) }
                }
                val onRowClick = remember(track.id, playableQueue, isRowEnabled) {
                    {
                        if (isRowEnabled) {
                            val queueIndex = playableQueue.indexOfFirst { it.id == track.id }.coerceAtLeast(0)
                            playbackManager.playTrack(
                                track = track,
                                contextQueue = playableQueue,
                                startIndex = queueIndex,
                                source = source,
                            )
                        }
                    }
                }
                val onLike = remember(track.id) { { playbackManager.toggleLike(track) } }
                val onMore = remember(track.id, playlist.id) { { onOpenTrackMenu(track, playlist.id) } }
                TrackRow(
                    track = track,
                    index = index,
                    isActive = isActive,
                    isPlaying = isActive && isPlaying,
                    isLiked = likedTrackIds.contains(track.id),
                    showCover = true,
                    isDownloaded = isTrackDownloaded,
                    isDownloading = inProgressTrackIds.contains(track.id),
                    downloadProgress = if (activeDownloadTrackId == track.id) activeDownloadProgress else null,
                    enabled = isRowEnabled,
                    onClick = onRowClick,
                    onLikeClick = onLike,
                    onMoreClick = onMore,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun PlaylistTopBar(
    onBack: () -> Unit,
    onMoreClick: (() -> Unit)?,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(56.dp)
            .padding(horizontal = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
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

        if (onMoreClick != null) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onMoreClick,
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

private fun formatPlaylistDuration(tracks: List<Track>): String {
    val totalSeconds = tracks.sumOf { (it.duration ?: 0.0).toLong() }.coerceAtLeast(0L)
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60
    return if (hours > 0) {
        String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
    } else {
        String.format(Locale.US, "%d:%02d", minutes, seconds)
    }
}
