package com.nocturnus.app.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Artist
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

sealed interface ContextMenuTarget {
    data class TrackTarget(
        val track: Track,
        val playlistId: String? = null,
        val radioSeedArtistName: String? = null,
        val canBlockArtist: Boolean = false,
    ) : ContextMenuTarget

    data class AlbumTarget(
        val album: Album,
        val tracks: List<Track>,
    ) : ContextMenuTarget

    data class PlaylistTarget(
        val playlist: Playlist,
        val tracks: List<Track> = emptyList(),
    ) : ContextMenuTarget

    data class FavoritesTarget(
        val tracks: List<Track>,
    ) : ContextMenuTarget

    data class ArtistFavoritesTarget(
        val artist: Artist,
        val tracks: List<Track>,
    ) : ContextMenuTarget

    data class RadioTarget(
        val title: String,
        val subtitle: String,
        val coverUrl: String?,
        val covers: List<String> = emptyList(),
        val tracks: List<Track>,
        val canRefresh: Boolean,
        val canSavePlaylist: Boolean,
        val isSavingPlaylist: Boolean,
        val onRefresh: () -> Unit,
        val onSavePlaylist: () -> Unit,
    ) : ContextMenuTarget
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ContextMenuSheet(
    target: ContextMenuTarget,
    isTrackLiked: Boolean,
    activeUserId: String? = null,
    isServerReachable: Boolean = true,
    isOfflineDownloaded: Boolean = false,
    onDismiss: () -> Unit,
    onAddToPlaylist: (List<Track>) -> Unit,
    onToggleLike: (Track) -> Unit,
    onPlayNext: (List<Track>) -> Unit,
    onAddToQueue: (List<Track>) -> Unit,
    onFilterTracks: (() -> Unit)? = null,
    onToggleOfflineDownload: ((ContextMenuTarget) -> Unit)? = null,
    onToggleSaveAlbum: ((Album) -> Unit)? = null,
    onDownloadMissingServer: ((Album) -> Unit)? = null,
    onRefreshAlbumCatalog: ((Album) -> Unit)? = null,
    onRemoveFromPlaylist: (playlistId: String, trackId: String) -> Unit,
    onRequestDeleteAlbum: (Album) -> Unit,
    onRequestDeletePlaylist: (Playlist) -> Unit,
    onTogglePlaylistSharing: (Playlist) -> Unit = {},
    onBlockArtist: ((String) -> Unit)? = null,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = SurfaceElevated,
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(vertical = 10.dp)
                    .width(36.dp)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(BorderSubtle),
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(bottom = 16.dp),
        ) {
            ContextMenuHeader(target = target)
            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
            Spacer(modifier = Modifier.height(6.dp))

            when (target) {
                is ContextMenuTarget.TrackTarget -> {
                    val canInteract = target.track.id.isNotBlank() && !target.track.id.startsWith("ext:")
                    val isPlayable = target.track.isPlayable
                    if (canInteract) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.PlusBold,
                            label = "Adicionar à playlist",
                            onClick = {
                                onDismiss()
                                onAddToPlaylist(listOf(target.track))
                            },
                        )
                        ContextMenuItemRow(
                            iconRes = if (isTrackLiked) NocturnusIcons.HeartFill else NocturnusIcons.HeartBold,
                            label = if (isTrackLiked) {
                                "Remover das músicas favoritas"
                            } else {
                                "Adicionar às músicas favoritas"
                            },
                            onClick = {
                                onToggleLike(target.track)
                                onDismiss()
                            },
                        )
                    }
                    if (isPlayable) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.SkipForwardFill,
                            label = "Reproduzir a seguir",
                            onClick = {
                                onPlayNext(listOf(target.track))
                                onDismiss()
                            },
                        )
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.QueueBold,
                            label = "Adicionar à fila",
                            onClick = {
                                onAddToQueue(listOf(target.track))
                                onDismiss()
                            },
                        )
                        if (onToggleOfflineDownload != null) {
                            ContextMenuItemRow(
                                iconRes = if (isOfflineDownloaded) NocturnusIcons.CheckCircleBold else NocturnusIcons.DownloadSimpleBold,
                                label = if (isOfflineDownloaded) "Remover download" else "Baixar no dispositivo",
                                onClick = {
                                    onDismiss()
                                    onToggleOfflineDownload(target)
                                },
                            )
                        }
                    }
                    val playlistId = target.playlistId
                    if (canInteract && !playlistId.isNullOrBlank()) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.TrashBold,
                            label = "Remover desta playlist",
                            onClick = {
                                onRemoveFromPlaylist(playlistId, target.track.id)
                                onDismiss()
                            },
                        )
                    }
                    val seedArtistName = target.radioSeedArtistName
                    val trackArtistName = target.track.displayArtist
                    val showBlockArtist = onBlockArtist != null &&
                        trackArtistName.isNotBlank() &&
                        (target.canBlockArtist || (
                            !seedArtistName.isNullOrBlank() &&
                                !trackArtistName.equals(seedArtistName, ignoreCase = true)
                            ))
                    if (showBlockArtist) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.ProhibitBold,
                            label = "Não recomendar este artista",
                            onClick = {
                                onBlockArtist!!(trackArtistName)
                                onDismiss()
                            },
                        )
                    }
                }

                is ContextMenuTarget.AlbumTarget -> {
                    val hasLocal = !target.album.localAlbumId.isNullOrBlank() ||
                        (!target.album.id.startsWith("td:") && !target.album.id.startsWith("dz:"))
                    val isPartialAlbum = target.album.availability == "partial"
                    val localTracks = target.tracks.filter { it.id.isNotBlank() && !it.id.startsWith("ext:") }
                    val playableTracks = target.tracks.filter { it.isPlayable }

                    if (isServerReachable && isPartialAlbum && onDownloadMissingServer != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.CloudArrowDownBold,
                            label = "Baixar músicas restantes no servidor",
                            onClick = {
                                onDismiss()
                                onDownloadMissingServer(target.album)
                            },
                        )
                    }
                    if (hasLocal && onToggleSaveAlbum != null) {
                        ContextMenuItemRow(
                            iconRes = if (target.album.isSaved) NocturnusIcons.CheckCircleBold else NocturnusIcons.PlusBold,
                            label = if (target.album.isSaved) "Remover da biblioteca" else "Salvar na biblioteca",
                            onClick = {
                                onDismiss()
                                onToggleSaveAlbum(target.album)
                            },
                        )
                    }
                    if (localTracks.isNotEmpty()) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.PlusBold,
                            label = "Adicionar à playlist",
                            onClick = {
                                onDismiss()
                                onAddToPlaylist(localTracks)
                            },
                        )
                    }
                    if (playableTracks.isNotEmpty()) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.SkipForwardFill,
                            label = "Reproduzir a seguir",
                            onClick = {
                                onPlayNext(playableTracks)
                                onDismiss()
                            },
                        )
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.QueueBold,
                            label = "Adicionar à fila",
                            onClick = {
                                onAddToQueue(playableTracks)
                                onDismiss()
                            },
                        )
                    }
                    if (onFilterTracks != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.MagnifyingGlassBold,
                            label = "Filtrar músicas",
                            onClick = {
                                onDismiss()
                                onFilterTracks()
                            },
                        )
                    }
                    if (hasLocal && playableTracks.isNotEmpty() && onToggleOfflineDownload != null) {
                        ContextMenuItemRow(
                            iconRes = if (isOfflineDownloaded) NocturnusIcons.CheckCircleBold else NocturnusIcons.DownloadSimpleBold,
                            label = if (isOfflineDownloaded) "Remover download" else "Baixar no dispositivo",
                            onClick = {
                                onDismiss()
                                onToggleOfflineDownload(target)
                            },
                        )
                    }
                    if (isServerReachable && target.album.externalId != null && onRefreshAlbumCatalog != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.ArrowCounterClockwiseBold,
                            label = "Atualizar catálogo",
                            onClick = {
                                onDismiss()
                                onRefreshAlbumCatalog(target.album)
                            },
                        )
                    }
                    if (isServerReachable && hasLocal) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.TrashBold,
                            label = "Remover do servidor",
                            onClick = {
                                onDismiss()
                                onRequestDeleteAlbum(target.album)
                            },
                        )
                    }
                }

                is ContextMenuTarget.FavoritesTarget -> {
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.SkipForwardFill,
                        label = "Reproduzir a seguir",
                        onClick = {
                            onPlayNext(target.tracks)
                            onDismiss()
                        },
                    )
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.QueueBold,
                        label = "Adicionar à fila",
                        onClick = {
                            onAddToQueue(target.tracks)
                            onDismiss()
                        },
                    )
                    if (onFilterTracks != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.MagnifyingGlassBold,
                            label = "Filtrar músicas",
                            onClick = {
                                onDismiss()
                                onFilterTracks()
                            },
                        )
                    }
                    if (onToggleOfflineDownload != null) {
                        ContextMenuItemRow(
                            iconRes = if (isOfflineDownloaded) NocturnusIcons.CheckCircleBold else NocturnusIcons.DownloadSimpleBold,
                            label = if (isOfflineDownloaded) "Remover download" else "Baixar no dispositivo",
                            onClick = {
                                onDismiss()
                                onToggleOfflineDownload(target)
                            },
                        )
                    }
                }

                is ContextMenuTarget.ArtistFavoritesTarget -> {
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.SkipForwardFill,
                        label = "Reproduzir a seguir",
                        onClick = {
                            onPlayNext(target.tracks)
                            onDismiss()
                        },
                    )
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.QueueBold,
                        label = "Adicionar à fila",
                        onClick = {
                            onAddToQueue(target.tracks)
                            onDismiss()
                        },
                    )
                    if (onFilterTracks != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.MagnifyingGlassBold,
                            label = "Filtrar músicas",
                            onClick = {
                                onDismiss()
                                onFilterTracks()
                            },
                        )
                    }
                    if (onToggleOfflineDownload != null) {
                        ContextMenuItemRow(
                            iconRes = if (isOfflineDownloaded) NocturnusIcons.CheckCircleBold else NocturnusIcons.DownloadSimpleBold,
                            label = if (isOfflineDownloaded) "Remover download" else "Baixar no dispositivo",
                            onClick = {
                                onDismiss()
                                onToggleOfflineDownload(target)
                            },
                        )
                    }
                }

                is ContextMenuTarget.RadioTarget -> {
                    if (target.tracks.isNotEmpty()) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.SkipForwardFill,
                            label = "Reproduzir a seguir",
                            onClick = {
                                onPlayNext(target.tracks)
                                onDismiss()
                            },
                        )
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.QueueBold,
                            label = "Adicionar à fila",
                            onClick = {
                                onAddToQueue(target.tracks)
                                onDismiss()
                            },
                        )
                    }
                    if (target.canRefresh) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.ArrowCounterClockwiseBold,
                            label = "Atualizar rádio",
                            onClick = {
                                onDismiss()
                                target.onRefresh()
                            },
                        )
                    }
                    if (target.canSavePlaylist) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.PlaylistBold,
                            label = if (target.isSavingPlaylist) "Salvando..." else "Salvar como playlist",
                            onClick = {
                                onDismiss()
                                target.onSavePlaylist()
                            },
                        )
                    }
                }

                is ContextMenuTarget.PlaylistTarget -> {
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.SkipForwardFill,
                        label = "Reproduzir a seguir",
                        onClick = {
                            onPlayNext(target.tracks)
                            onDismiss()
                        },
                    )
                    ContextMenuItemRow(
                        iconRes = NocturnusIcons.QueueBold,
                        label = "Adicionar à fila",
                        onClick = {
                            onAddToQueue(target.tracks)
                            onDismiss()
                        },
                    )
                    if (onFilterTracks != null) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.MagnifyingGlassBold,
                            label = "Filtrar músicas",
                            onClick = {
                                onDismiss()
                                onFilterTracks()
                            },
                        )
                    }
                    if (onToggleOfflineDownload != null) {
                        ContextMenuItemRow(
                            iconRes = if (isOfflineDownloaded) NocturnusIcons.CheckCircleBold else NocturnusIcons.DownloadSimpleBold,
                            label = if (isOfflineDownloaded) "Remover download" else "Baixar no dispositivo",
                            onClick = {
                                onDismiss()
                                onToggleOfflineDownload(target)
                            },
                        )
                    }
                    val isOwner = activeUserId != null && target.playlist.userId == activeUserId
                    if (isOwner && isServerReachable) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.UserRegular,
                            label = if (target.playlist.isShared) {
                                "Tornar privada"
                            } else {
                                "Compartilhar com todos"
                            },
                            onClick = {
                                onDismiss()
                                onTogglePlaylistSharing(target.playlist)
                            },
                        )
                    }
                    val canDeletePlaylist = isOwner && (isServerReachable || target.playlist.id.startsWith("local_"))
                    if (canDeletePlaylist) {
                        ContextMenuItemRow(
                            iconRes = NocturnusIcons.TrashBold,
                            label = "Excluir playlist",
                            onClick = {
                                onDismiss()
                                onRequestDeletePlaylist(target.playlist)
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ContextMenuHeader(target: ContextMenuTarget) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when (target) {
            is ContextMenuTarget.TrackTarget -> {
                val track = target.track
                NocturnusCardCover(
                    src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
                    contentDescription = track.title,
                    shape = NocturnusCoverShape.Square,
                    size = 48.dp,
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track.title,
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = track.displayArtist.replace("/", ", "),
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            is ContextMenuTarget.AlbumTarget -> {
                val album = target.album
                NocturnusCardCover(
                    src = ApiClient.coverUrl(album.coverPath, albumId = album.id),
                    contentDescription = album.title,
                    shape = NocturnusCoverShape.Square,
                    size = 48.dp,
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = album.title,
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = album.artist.name,
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            is ContextMenuTarget.PlaylistTarget -> {
                val playlist = target.playlist
                NocturnusCardCover(
                    src = playlist.coverPath,
                    covers = playlist.covers,
                    contentDescription = playlist.name,
                    shape = NocturnusCoverShape.Square,
                    size = 48.dp,
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = playlist.name,
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val count = if (target.tracks.isNotEmpty()) target.tracks.size else playlist.trackCount
                    Text(
                        text = if (count == 1) "1 música" else "$count músicas",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            is ContextMenuTarget.FavoritesTarget -> {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(BrandAccentSurface),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.HeartFill),
                        contentDescription = null,
                        tint = BrandPink,
                        modifier = Modifier.size(22.dp),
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
                    val count = target.tracks.size
                    Text(
                        text = if (count == 1) "1 música" else "$count músicas",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            is ContextMenuTarget.ArtistFavoritesTarget -> {
                if (!target.artist.coverPath.isNullOrBlank()) {
                    NocturnusCardCover(
                        src = target.artist.coverPath,
                        contentDescription = target.artist.name,
                        shape = NocturnusCoverShape.Circle,
                        size = 48.dp,
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(BrandAccentSurface),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.HeartFill),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Curtidas de ${target.artist.name}",
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val count = target.tracks.size
                    Text(
                        text = if (count == 1) "1 música" else "$count músicas",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            is ContextMenuTarget.RadioTarget -> {
                NocturnusCardCover(
                    src = if (target.covers.size >= 4) null else target.coverUrl,
                    covers = target.covers,
                    contentDescription = target.title,
                    shape = NocturnusCoverShape.Square,
                    size = 48.dp,
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = target.title,
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = target.subtitle,
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
private fun ContextMenuItemRow(
    @DrawableRes iconRes: Int,
    label: String,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(52.dp)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = null,
            tint = TextPrimary,
            modifier = Modifier.size(20.dp),
        )
        Text(
            text = label,
            style = NocturnusTypography.bodyLarge,
            color = TextPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun ConfirmDeleteDialog(
    title: String,
    message: String,
    confirmLabel: String = "Excluir",
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = SurfaceElevated,
        title = {
            Text(
                text = title,
                style = NocturnusTypography.titleLarge,
                color = TextPrimary,
            )
        },
        text = {
            Text(
                text = message,
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
            )
        },
        dismissButton = {
            Box(
                modifier = Modifier
                    .height(44.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(BorderSubtle)
                    .clickable(onClick = onDismiss)
                    .padding(horizontal = 16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "Cancelar",
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                )
            }
        },
        confirmButton = {
            Box(
                modifier = Modifier
                    .height(44.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(BrandAccentSurface)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                    .clickable(onClick = onConfirm)
                    .padding(horizontal = 16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = confirmLabel,
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                )
            }
        },
    )
}
