package com.nocturnus.app.ui.screens.album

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
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.TrackFilterInput
import com.nocturnus.app.ui.components.TrackRow
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import java.util.Locale

@Composable
fun AlbumDetailScreen(
    albumId: String,
    playbackManager: PlaybackManager,
    onBack: () -> Unit,
    onArtistClick: (String) -> Unit = {},
    onOpenAlbumMenu: ((Album, List<Track>) -> Unit)? = null,
    onOpenTrackMenu: ((Track) -> Unit)? = null,
    modifier: Modifier = Modifier,
    viewModel: AlbumDetailViewModel = viewModel(
        key = "album_$albumId",
        factory = AlbumDetailViewModel.factory(albumId),
    ),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

    val album = state.album
    val tracks = state.tracks
    val filteredTracks = state.filteredTracks

    if (state.isLoading) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            AlbumBackBar(onBack = onBack)
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(28.dp),
                    color = BrandPink,
                    strokeWidth = 2.5.dp,
                )
            }
        }
        return
    }

    if (album == null || tracks.isEmpty()) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            AlbumBackBar(onBack = onBack)
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "Álbum não encontrado",
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 14.sp,
                        color = TextSecondary,
                    ),
                )
            }
        }
        return
    }

    val source = remember(album.id) { PlaybackSource("album", album.id) }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        item(key = "back_bar") {
            AlbumBackBar(
                onBack = onBack,
                onMoreClick = if (onOpenAlbumMenu != null) {
                    { onOpenAlbumMenu(album, tracks) }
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
                    NocturnusCardCover(
                        src = ApiClient.coverUrl(album.coverPath, albumId = album.id),
                        contentDescription = album.title,
                        shape = NocturnusCoverShape.Square,
                        size = 220.dp,
                        modifier = Modifier.clip(RoundedCornerShape(16.dp)),
                    )
                }

                Spacer(Modifier.height(16.dp))

                Text(
                    text = "ÁLBUM",
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 12.sp,
                        letterSpacing = 1.sp,
                        color = TextSecondary,
                    ),
                )

                Spacer(Modifier.height(4.dp))

                Text(
                    text = album.title,
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Bold,
                        fontSize = 28.sp,
                        lineHeight = 32.sp,
                        color = TextPrimary,
                    ),
                )

                Spacer(Modifier.height(10.dp))

                Row(
                    modifier = if (album.artist.id.isNotBlank()) {
                        Modifier.clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onArtistClick(album.artist.id) },
                        )
                    } else {
                        Modifier
                    },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val artistCover = album.artist.coverPath
                    if (!artistCover.isNullOrBlank()) {
                        AsyncImage(
                            model = ApiClient.coverUrl(artistCover),
                            contentDescription = album.artist.name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(32.dp)
                                .clip(CircleShape),
                        )
                    } else {
                        Box(
                            modifier = Modifier
                                .size(32.dp)
                                .clip(CircleShape)
                                .background(SurfaceElevated),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.UserRegular),
                                contentDescription = null,
                                tint = TextSecondary,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }

                    Text(
                        text = album.artist.name,
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 15.sp,
                            color = TextPrimary,
                        ),
                    )
                }

                Spacer(Modifier.height(8.dp))

                val totalDuration = remember(tracks) { formatTotalDuration(tracks) }
                val metaText = if ((album.year ?: 0) > 0) {
                    "${album.year} • ${tracks.size} músicas • $totalDuration"
                } else {
                    "${tracks.size} músicas • $totalDuration"
                }

                Text(
                    text = metaText,
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Normal,
                        fontSize = 13.sp,
                        color = TextSecondary,
                    ),
                )

                Spacer(Modifier.height(16.dp))

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(Brush.verticalGradient(listOf(BrandPink, BrandPurple)))
                            .clickable(
                                enabled = tracks.isNotEmpty(),
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    playbackManager.playTrack(
                                        track = tracks.first(),
                                        contextQueue = tracks,
                                        startIndex = 0,
                                        source = source,
                                    )
                                },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.PlayFill),
                            contentDescription = "Reproduzir álbum",
                            tint = TextPrimary,
                            modifier = Modifier.size(24.dp),
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, CircleShape)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { playbackManager.playShuffle(tracks, source) },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ShuffleBold),
                            contentDescription = "Ordem aleatória",
                            tint = TextPrimary,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                Spacer(Modifier.height(12.dp))
                if (tracks.isNotEmpty()) {
                    TrackFilterInput(
                        query = state.filterQuery,
                        onQueryChange = viewModel::onFilterChange,
                        placeholder = "Filtrar músicas",
                    )
                    Spacer(Modifier.height(8.dp))
                }
            }
        }

        if (filteredTracks.isEmpty() && state.filterQuery.isNotBlank()) {
            item(key = "filter_empty") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 36.dp, horizontal = 24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Nenhuma música encontrada para \"${state.filterQuery.trim()}\"",
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 14.sp,
                            color = TextSecondary,
                        ),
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
                val onLike = remember(track.id) { { playbackManager.toggleLike(track) } }
                val onMore = remember(track.id, onOpenTrackMenu) {
                    if (onOpenTrackMenu != null) ({ onOpenTrackMenu(track) }) else null
                }
                TrackRow(
                    track = track,
                    index = index,
                    isActive = isActive,
                    isPlaying = isActive && isPlaying,
                    isLiked = likedTrackIds.contains(track.id),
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
private fun AlbumBackBar(
    onBack: () -> Unit,
    onMoreClick: (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(CircleShape)
                .background(SurfaceElevated)
                .border(1.dp, BorderSubtle, CircleShape)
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
                modifier = Modifier.size(20.dp),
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

private fun formatTotalDuration(tracks: List<Track>): String {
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
