package com.nocturnus.app.ui.screens.favorites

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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.components.TrackFilterInput
import com.nocturnus.app.ui.components.TrackRow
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

@Composable
fun FavoritesScreen(
    playbackManager: PlaybackManager,
    onBack: () -> Unit,
    onOpenHeaderMenu: (List<Track>) -> Unit,
    onOpenTrackMenu: (Track) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: FavoritesViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val shuffleEnabled by playbackManager.shuffleEnabled.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

    var previousLikedIds by remember { mutableStateOf<Set<String>?>(null) }
    LaunchedEffect(likedTrackIds) {
        val prev = previousLikedIds
        if (prev != null && prev != likedTrackIds) {
            val removed = prev - likedTrackIds
            removed.forEach { viewModel.removeTrackLocally(it) }
            val added = likedTrackIds - prev
            if (added.isNotEmpty()) {
                viewModel.load()
            }
        }
        previousLikedIds = likedTrackIds
    }

    val filteredTracks = state.filteredTracks
    val source = remember { PlaybackSource("favorites", "favorites") }

    if (state.isLoading) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            FavoritesTopBar(onBack = onBack, onMoreClick = null)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    modifier = Modifier
                        .size(180.dp)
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

    if (state.error != null) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            FavoritesTopBar(onBack = onBack, onMoreClick = null)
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
                        text = state.error ?: "Erro de rede",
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

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        item(key = "top_bar") {
            FavoritesTopBar(
                onBack = onBack,
                onMoreClick = if (filteredTracks.isNotEmpty()) {
                    { onOpenHeaderMenu(filteredTracks) }
                } else {
                    null
                },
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
                    Box(
                        modifier = Modifier
                            .size(180.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(BrandAccentSurface),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.HeartFill),
                            contentDescription = "Músicas favoritas",
                            tint = BrandPink,
                            modifier = Modifier.size(64.dp),
                        )
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "PLAYLIST",
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Músicas curtidas",
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                )
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = if (filteredTracks.size == 1) "1 música" else "${filteredTracks.size} músicas",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                )

                Spacer(modifier = Modifier.height(16.dp))

                val canPlay = filteredTracks.isNotEmpty()
                val isPlayingFromFavorites = isPlaying && filteredTracks.any { it.id == currentTrack?.id }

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
                                    if (isPlayingFromFavorites) {
                                        playbackManager.togglePlayPause(forcePause = true)
                                    } else {
                                        playbackManager.playTrack(
                                            track = filteredTracks.first(),
                                            contextQueue = filteredTracks,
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
                                if (isPlayingFromFavorites) NocturnusIcons.PauseFill else NocturnusIcons.PlayFill,
                            ),
                            contentDescription = if (isPlayingFromFavorites) "Pausar" else "Reproduzir favoritas",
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
                                onClick = { playbackManager.playShuffle(filteredTracks, source) },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ShuffleBold),
                            contentDescription = "Ordem aleatória",
                            tint = if (shuffleEnabled) BrandPink else TextSecondary,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

                if (state.tracks.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(12.dp))
                    TrackFilterInput(
                        query = state.filterQuery,
                        onQueryChange = viewModel::onFilterChange,
                        placeholder = "Filtrar favoritas...",
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                }
            }
        }

        if (state.tracks.isEmpty()) {
            item(key = "empty") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 48.dp, horizontal = 24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Nenhuma música favorita ainda",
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
                key = { _, t -> t.id },
                contentType = { _, _ -> "track" },
            ) { index, track ->
                val isActive = currentTrack?.id == track.id
                val onRowClick = remember(track.id, index, filteredTracks) {
                    {
                        playbackManager.playTrack(
                            track = track,
                            contextQueue = filteredTracks,
                            startIndex = index,
                            source = source,
                        )
                    }
                }
                val onLike = remember(track.id) {
                    {
                        playbackManager.toggleLike(track)
                        viewModel.removeTrackLocally(track.id)
                    }
                }
                val onMore = remember(track.id) { { onOpenTrackMenu(track) } }
                TrackRow(
                    track = track,
                    index = index,
                    isActive = isActive,
                    isPlaying = isActive && isPlaying,
                    isLiked = likedTrackIds.contains(track.id),
                    showCover = true,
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
private fun FavoritesTopBar(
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
                    painter = painterResource(NocturnusIcons.DotsThreeBold),
                    contentDescription = "Mais opções",
                    tint = TextPrimary,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}
