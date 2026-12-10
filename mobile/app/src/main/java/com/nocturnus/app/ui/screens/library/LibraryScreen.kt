package com.nocturnus.app.ui.screens.library

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.player.PlaybackSource
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.components.offline.OfflineStatusIcon
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

private val filterPills = listOf(
    LibraryFilter.PLAYLISTS,
    LibraryFilter.ALBUMS,
    LibraryFilter.ARTISTS,
    LibraryFilter.DOWNLOADED,
)

@Composable
fun LibraryScreen(
    onCreatePlaylistClick: () -> Unit,
    onRetrospectivesClick: () -> Unit,
    onFavoritesClick: () -> Unit,
    onPlaylistClick: (String) -> Unit,
    onPlaylistMoreClick: (Playlist) -> Unit,
    onAlbumClick: (String) -> Unit,
    onArtistClick: (String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: LibraryViewModel = viewModel(),
) {
    ObserveScreenRevalidation(
        domains = LibraryViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val inProgressCollectionKeys by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.offlineDownloadManager.inProgressCollectionKeys.collectAsStateWithLifecycle()
    } else {
        remember { androidx.compose.runtime.mutableStateOf(emptySet()) }
    }

    val displayedEntries = state.filteredEntries
    val isDownloadedTab = state.selectedFilter == LibraryFilter.DOWNLOADED
    val showFavoritesPinned = when {
        state.isOfflineMode -> state.downloadedFavoritesCount != null &&
            (state.selectedFilter == LibraryFilter.ALL ||
                state.selectedFilter == LibraryFilter.PLAYLISTS ||
                state.selectedFilter == LibraryFilter.DOWNLOADED)
        isDownloadedTab -> state.downloadedFavoritesCount != null
        else -> state.selectedFilter == LibraryFilter.ALL || state.selectedFilter == LibraryFilter.PLAYLISTS
    }
    val isDownloadedEmpty = (isDownloadedTab || state.isOfflineMode) &&
        state.downloadedFavoritesCount == null &&
        displayedEntries.isEmpty()

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 8.dp, top = 16.dp, bottom = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Biblioteca",
                style = NocturnusTypography.headlineMedium,
                color = TextPrimary,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onRetrospectivesClick,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.ClockBold),
                        contentDescription = "Retrospectivas",
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onCreatePlaylistClick,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.PlusBold),
                        contentDescription = "Nova playlist",
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            filterPills.forEach { filter ->
                val selected = state.selectedFilter == filter
                Box(
                    modifier = Modifier
                        .height(34.dp)
                        .clip(CircleShape)
                        .background(if (selected) BrandAccentSurface else SurfaceElevated)
                        .border(
                            width = 1.dp,
                            color = if (selected) BrandPink else BorderSubtle,
                            shape = CircleShape,
                        )
                        .clickable { viewModel.toggleFilter(filter) }
                        .padding(horizontal = 14.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = filter.label,
                        style = NocturnusTypography.bodyMedium,
                        color = TextPrimary,
                        maxLines = 1,
                    )
                }
            }
        }

        when {
            state.isLoading -> {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    repeat(6) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(64.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(56.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SurfaceElevated),
                            )
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(0.55f)
                                        .height(16.dp)
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(SurfaceElevated),
                                )
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(0.35f)
                                        .height(12.dp)
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(SurfaceElevated),
                                )
                            }
                        }
                    }
                }
            }

            state.error != null -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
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

            isDownloadedEmpty -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                            contentDescription = null,
                            tint = TextSecondary,
                            modifier = Modifier.size(32.dp),
                        )
                        Text(
                            text = "Nenhuma música baixada neste dispositivo",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }

            else -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 4.dp, bottom = 24.dp),
                ) {
                    if (showFavoritesPinned) {
                        item(key = "pinned_favorites", contentType = "pinned_favorites") {
                            PinnedFavoritesRow(
                                favoritesCount = if (isDownloadedTab && !state.isOfflineMode) {
                                    state.favoritesCount
                                } else if (state.isOfflineMode) {
                                    state.downloadedFavoritesCount ?: state.favoritesCount
                                } else {
                                    state.favoritesCount
                                },
                                isDownloaded = state.downloadedCollectionKeys.contains("favorites"),
                                isDownloading = inProgressCollectionKeys.contains("favorites"),
                                onClick = onFavoritesClick,
                            )
                        }
                    }

                    if (displayedEntries.isEmpty() && !showFavoritesPinned) {
                        item(key = "empty_filter", contentType = "empty") {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 48.dp, horizontal = 24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = when (state.selectedFilter) {
                                            LibraryFilter.ALBUMS -> "Nenhum álbum salvo na sua biblioteca"
                                            LibraryFilter.ARTISTS -> "Nenhum artista seguido ainda"
                                            else -> "Sua biblioteca está vazia"
                                        },
                                        style = NocturnusTypography.titleMedium,
                                        color = TextPrimary,
                                        textAlign = TextAlign.Center,
                                    )
                                    if (state.selectedFilter == LibraryFilter.ALBUMS ||
                                        state.selectedFilter == LibraryFilter.ARTISTS
                                    ) {
                                        Text(
                                            text = if (state.selectedFilter == LibraryFilter.ALBUMS) {
                                                "Use a busca para encontrar e salvar músicas do servidor."
                                            } else {
                                                "Use a busca para encontrar e seguir artistas do servidor."
                                            },
                                            style = NocturnusTypography.bodyMedium,
                                            color = TextSecondary,
                                            textAlign = TextAlign.Center,
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        items(
                            items = displayedEntries,
                            key = { it.uniqueKey },
                            contentType = { entry ->
                                when (entry) {
                                    is LibraryEntry.PlaylistEntry -> "playlist"
                                    is LibraryEntry.AlbumEntry -> "album"
                                    is LibraryEntry.ArtistEntry -> "artist"
                                }
                            },
                        ) { entry ->
                            when (entry) {
                                is LibraryEntry.PlaylistEntry -> {
                                    val playlist = entry.playlist
                                    val countText = if (playlist.trackCount == 1) {
                                        "1 música"
                                    } else {
                                        "${playlist.trackCount} músicas"
                                    }
                                    val sharedSuffix = if (playlist.isShared) {
                                        if (playlist.userId == com.nocturnus.app.data.api.ApiClient.userId || playlist.ownerName.isNullOrBlank()) {
                                            " • Compartilhada"
                                        } else {
                                            " • Compartilhada por ${playlist.ownerName}"
                                        }
                                    } else {
                                        ""
                                    }
                                    val onRowClick = remember(playlist.id) { { onPlaylistClick(playlist.id) } }
                                    val onMore = remember(playlist) { { onPlaylistMoreClick(playlist) } }
                                    LibraryListRow(
                                        title = playlist.name,
                                        subtitle = "Playlist • $countText$sharedSuffix",
                                        coverSrc = playlist.coverPath,
                                        coverMosaic = playlist.covers,
                                        shape = NocturnusCoverShape.Square,
                                        isDownloaded = state.downloadedCollectionKeys.contains(entry.uniqueKey),
                                        isDownloading = inProgressCollectionKeys.contains(entry.uniqueKey),
                                        onClick = onRowClick,
                                        onMoreClick = onMore,
                                    )
                                }

                                is LibraryEntry.AlbumEntry -> {
                                    val album = entry.album
                                    val coverUrl = remember(album.id, album.coverPath) {
                                        ApiClient.coverUrl(album.coverPath, albumId = album.id)
                                    }
                                    val onRowClick = remember(album.id) { { onAlbumClick(album.id) } }
                                    LibraryListRow(
                                        title = album.title,
                                        subtitle = "Álbum • ${album.artist.name}",
                                        coverSrc = coverUrl,
                                        shape = NocturnusCoverShape.Square,
                                        isDownloaded = state.downloadedCollectionKeys.contains(entry.uniqueKey),
                                        isDownloading = inProgressCollectionKeys.contains(entry.uniqueKey),
                                        onClick = onRowClick,
                                    )
                                }

                                is LibraryEntry.ArtistEntry -> {
                                    val artist = entry.artist
                                    val onRowClick = remember(artist.id) { { onArtistClick(artist.id) } }
                                    LibraryListRow(
                                        title = artist.name,
                                        subtitle = "Artista",
                                        coverSrc = artist.coverPath,
                                        shape = NocturnusCoverShape.Circle,
                                        onClick = onRowClick,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PinnedFavoritesRow(
    favoritesCount: Int,
    isDownloaded: Boolean = false,
    isDownloading: Boolean = false,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 7.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(BrandAccentSurface),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painter = painterResource(NocturnusIcons.HeartFill),
                contentDescription = "Músicas curtidas",
                tint = BrandPink,
                modifier = Modifier.size(24.dp),
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "Músicas curtidas",
                style = NocturnusTypography.titleMedium,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = if (favoritesCount == 1) "Playlist • 1 música" else "Playlist • $favoritesCount músicas",
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        OfflineStatusIcon(
            isDownloaded = isDownloaded,
            isDownloading = isDownloading,
        )
    }
}

@Composable
private fun LibraryListRow(
    title: String,
    subtitle: String,
    coverSrc: String?,
    coverMosaic: List<String> = emptyList(),
    shape: NocturnusCoverShape,
    isDownloaded: Boolean = false,
    isDownloading: Boolean = false,
    onClick: () -> Unit,
    onMoreClick: (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = if (onMoreClick != null) 8.dp else 16.dp, top = 7.dp, bottom = 7.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NocturnusCardCover(
            src = coverSrc,
            covers = coverMosaic,
            contentDescription = title,
            shape = shape,
            size = 56.dp,
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = NocturnusTypography.titleMedium,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = subtitle,
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        OfflineStatusIcon(
            isDownloaded = isDownloaded,
            isDownloading = isDownloading,
        )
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
                    tint = TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}
