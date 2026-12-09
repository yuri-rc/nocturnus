package com.nocturnus.app.ui.screens.search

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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCard
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.TrackRow
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun SearchScreen(
    playbackManager: PlaybackManager,
    onAlbumClick: (String) -> Unit,
    onArtistClick: (String) -> Unit,
    onExternalArtistClick: (String) -> Unit = {},
    onExternalAlbumClick: (String) -> Unit = {},
    onTrackMoreClick: ((com.nocturnus.app.data.model.Track) -> Unit)? = null,
    onOpenDownloads: () -> Unit = {},
    modifier: Modifier = Modifier,
    viewModel: SearchViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val focusManager = LocalFocusManager.current
    var isFocused by remember { mutableStateOf(false) }

    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }

    var wasOffline by remember { mutableStateOf(!isServerReachable) }
    LaunchedEffect(isServerReachable) {
        if (!isServerReachable && state.externalEnabled) {
            viewModel.setExternalEnabled(false)
        }
        if (wasOffline && isServerReachable && state.query.isNotBlank()) {
            viewModel.submitSearch()
        }
        wasOffline = !isServerReachable
    }

    val hasLocalResults = state.localAlbums.isNotEmpty() ||
        state.localTracks.isNotEmpty() ||
        state.localArtists.isNotEmpty()
    val hasExternalResults = state.externalArtists.isNotEmpty() ||
        state.externalAlbums.isNotEmpty() ||
        state.externalTracks.isNotEmpty()
    val hasAnyResults = if (state.externalEnabled) hasExternalResults else hasLocalResults

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 16.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Buscar",
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                )
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onOpenDownloads,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                        contentDescription = "Downloads",
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(SurfaceElevated)
                    .border(
                        width = 1.dp,
                        color = if (isFocused) BrandPink else BorderSubtle,
                        shape = RoundedCornerShape(8.dp),
                    ),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.MagnifyingGlassBold),
                    contentDescription = null,
                    tint = TextSecondary,
                    modifier = Modifier
                        .padding(start = 12.dp, end = 10.dp)
                        .size(20.dp),
                )

                Box(
                    modifier = Modifier
                        .weight(1f)
                        .padding(end = if (state.query.isNotEmpty()) 4.dp else 12.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (state.query.isEmpty()) {
                        Text(
                            text = "Pesquisar música/álbum/artista",
                            style = NocturnusTypography.bodyLarge,
                            color = TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    BasicTextField(
                        value = state.query,
                        onValueChange = viewModel::onQueryChange,
                        singleLine = true,
                        textStyle = NocturnusTypography.bodyLarge.copy(color = TextPrimary),
                        cursorBrush = SolidColor(BrandPink),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(
                            onSearch = {
                                viewModel.submitSearch()
                                focusManager.clearFocus()
                            },
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .onFocusChanged { isFocused = it.isFocused },
                    )
                }

                if (state.query.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { viewModel.onQueryChange("") },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.XBold),
                            contentDescription = "Limpar busca",
                            tint = TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 44.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Conteúdo externo",
                        style = NocturnusTypography.bodyMedium,
                        color = if (isServerReachable) TextPrimary else TextSecondary,
                    )
                    if (!isServerReachable) {
                        Text(
                            text = "Indisponível no modo offline",
                            style = NocturnusTypography.labelSmall,
                            color = TextSecondary,
                        )
                    }
                }
                Switch(
                    checked = state.externalEnabled && isServerReachable,
                    onCheckedChange = { enabled ->
                        if (isServerReachable) viewModel.setExternalEnabled(enabled)
                    },
                    enabled = isServerReachable,
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = BrandPink,
                        checkedTrackColor = BrandAccentSurface,
                        checkedBorderColor = BrandPink,
                        uncheckedThumbColor = TextSecondary,
                        uncheckedTrackColor = SurfaceElevated,
                        uncheckedBorderColor = BorderSubtle,
                        disabledUncheckedThumbColor = TextSecondary.copy(alpha = 0.5f),
                        disabledUncheckedTrackColor = SurfaceElevated.copy(alpha = 0.5f),
                        disabledUncheckedBorderColor = BorderSubtle.copy(alpha = 0.5f),
                    ),
                )
            }

            Spacer(modifier = Modifier.height(8.dp))
        }

        HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

        when {
            state.query.isBlank() -> {
                SearchInitialState(modifier = Modifier.weight(1f).fillMaxWidth())
            }

            state.isLoading -> {
                SearchLoadingState(modifier = Modifier.weight(1f).fillMaxWidth())
            }

            state.error != null -> {
                SearchErrorState(
                    onRetry = viewModel::submitSearch,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                )
            }

            !hasAnyResults -> {
                SearchEmptyState(
                    query = state.query.trim(),
                    externalEnabled = state.externalEnabled,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                )
            }

            state.externalEnabled -> {
                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp),
                ) {
                    var renderedSections = 0
                    for (section in state.externalSectionOrder) {
                        when (section) {
                            SearchSectionKey.ARTISTS -> {
                                if (state.externalArtists.isNotEmpty()) {
                                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                                    renderedSections++
                                    item(key = "header_ext_artists", contentType = "header") {
                                        SectionHeader(
                                            title = "Artistas",
                                            modifier = Modifier.padding(
                                                start = 16.dp,
                                                end = 16.dp,
                                                top = topPad,
                                                bottom = 8.dp,
                                            ),
                                        )
                                    }
                                    item(key = "row_ext_artists", contentType = "cards_row") {
                                        LazyRow(
                                            contentPadding = PaddingValues(horizontal = 16.dp),
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            items(
                                                items = state.externalArtists,
                                                key = { artist -> "ext_artist_${artist.externalId ?: artist.name}" },
                                                contentType = { "artist_card" },
                                            ) { artist ->
                                                val extId = artist.externalId?.takeIf { it.isNotBlank() }
                                                val onClick = remember(extId) {
                                                    extId?.let { id -> { onExternalArtistClick(id) } }
                                                }
                                                NocturnusCard(
                                                    title = artist.name,
                                                    subtitle = "Artista",
                                                    src = artist.image,
                                                    shape = NocturnusCoverShape.Circle,
                                                    coverSize = 128.dp,
                                                    alignCenter = true,
                                                    onClick = onClick,
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            SearchSectionKey.ALBUMS -> {
                                if (state.externalAlbums.isNotEmpty()) {
                                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                                    renderedSections++
                                    item(key = "header_ext_albums", contentType = "header") {
                                        SectionHeader(
                                            title = "Álbuns",
                                            modifier = Modifier.padding(
                                                start = 16.dp,
                                                end = 16.dp,
                                                top = topPad,
                                                bottom = 8.dp,
                                            ),
                                        )
                                    }
                                    items(
                                        items = state.externalAlbums,
                                        key = { album -> "ext_${viewModel.externalItemKey(album)}" },
                                        contentType = { "ext_row" },
                                    ) { album ->
                                        val downloadState = viewModel.resolveDownloadState(album, state)
                                        val extId = (album.externalId ?: album.spotifyId)?.takeIf { it.isNotBlank() }
                                        val onRowClick = remember(extId) {
                                            extId?.let { id -> { onExternalAlbumClick(id) } }
                                        }
                                        val onActionClick = remember(album) {
                                            { viewModel.triggerExternalDownload(album) }
                                        }
                                        ExternalSearchRow(
                                            title = album.title,
                                            subtitle = "Álbum • ${album.artist}",
                                            coverUrl = album.cover,
                                            downloadState = downloadState,
                                            canOpenLocalAlbum = false,
                                            onRowClick = onRowClick,
                                            onActionClick = onActionClick,
                                        )
                                    }
                                }
                            }

                            SearchSectionKey.TRACKS -> {
                                if (state.externalTracks.isNotEmpty()) {
                                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                                    renderedSections++
                                    item(key = "header_ext_tracks", contentType = "header") {
                                        SectionHeader(
                                            title = "Músicas",
                                            modifier = Modifier.padding(
                                                start = 16.dp,
                                                end = 16.dp,
                                                top = topPad,
                                                bottom = 8.dp,
                                            ),
                                        )
                                    }
                                    items(
                                        items = state.externalTracks,
                                        key = { track -> "ext_${viewModel.externalItemKey(track)}" },
                                        contentType = { "ext_row" },
                                    ) { track ->
                                        val downloadState = viewModel.resolveDownloadState(track, state)
                                        val onActionClick = remember(track) {
                                            { viewModel.triggerExternalDownload(track) }
                                        }
                                        ExternalSearchRow(
                                            title = track.title,
                                            subtitle = "Música • ${track.artist}",
                                            coverUrl = track.cover,
                                            downloadState = downloadState,
                                            canOpenLocalAlbum = false,
                                            onRowClick = null,
                                            onActionClick = onActionClick,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            else -> {
                LocalSearchResultsList(
                    localAlbums = state.localAlbums,
                    localTracks = state.localTracks,
                    localArtists = state.localArtists,
                    sectionOrder = state.localSectionOrder,
                    playbackManager = playbackManager,
                    onAlbumClick = onAlbumClick,
                    onArtistClick = onArtistClick,
                    onTrackClick = { item -> viewModel.playLocalTrack(item, playbackManager) },
                    onTrackMoreClick = onTrackMoreClick,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun LocalSearchResultsList(
    localAlbums: List<com.nocturnus.app.data.model.SearchItem.AlbumItem>,
    localTracks: List<LocalSearchTrack>,
    localArtists: List<com.nocturnus.app.data.model.SearchItem.ArtistItem>,
    sectionOrder: List<SearchSectionKey>,
    playbackManager: PlaybackManager,
    onAlbumClick: (String) -> Unit,
    onArtistClick: (String) -> Unit,
    onTrackClick: (com.nocturnus.app.data.model.SearchItem.TrackItem) -> Unit,
    onTrackMoreClick: ((com.nocturnus.app.data.model.Track) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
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
    val activeTrackId = currentTrack?.id

    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp),
    ) {
        var renderedSections = 0
        for (section in sectionOrder) {
            when (section) {
                SearchSectionKey.ALBUMS -> if (localAlbums.isNotEmpty()) {
                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                    renderedSections++
                    item(key = "header_albums", contentType = "header") {
                        SectionHeader(
                            title = "Álbuns",
                            modifier = Modifier.padding(
                                start = 16.dp,
                                end = 16.dp,
                                top = topPad,
                                bottom = 8.dp,
                            ),
                        )
                    }
                    item(key = "row_albums", contentType = "cards_row") {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(
                                items = localAlbums,
                                key = { album -> "album_${album.id ?: "${album.artist}_${album.title}"}" },
                                contentType = { "album_card" },
                            ) { album ->
                                val albumId = album.id?.takeIf { it.isNotBlank() }
                                val onClick = remember(albumId) {
                                    albumId?.let { id -> { onAlbumClick(id) } }
                                }
                                NocturnusCard(
                                    title = album.title,
                                    subtitle = album.artist,
                                    src = album.cover,
                                    shape = NocturnusCoverShape.Square,
                                    coverSize = 140.dp,
                                    onClick = onClick,
                                )
                            }
                        }
                    }
                }

                SearchSectionKey.TRACKS -> if (localTracks.isNotEmpty()) {
                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                    renderedSections++
                    item(key = "header_tracks", contentType = "header") {
                        SectionHeader(
                            title = "Músicas",
                            modifier = Modifier.padding(
                                start = 16.dp,
                                end = 16.dp,
                                top = topPad,
                                bottom = 8.dp,
                            ),
                        )
                    }
                    itemsIndexed(
                        items = localTracks,
                        key = { index, row -> "local_track_${row.track.id.ifBlank { index.toString() }}_${row.track.title}" },
                        contentType = { _, _ -> "local_track" },
                    ) { index, row ->
                        val track = row.track
                        val isActive = activeTrackId == track.id && track.id.isNotBlank()
                        val isLiked = likedTrackIds.contains(track.id)
                        val onRowClick = remember(row.item) { { onTrackClick(row.item) } }
                        val onLikeClick = remember(track.id) {
                            {
                                if (track.id.isNotBlank()) {
                                    playbackManager.toggleLike(track)
                                }
                            }
                        }
                        TrackRow(
                            track = track,
                            index = index,
                            isActive = isActive,
                            isPlaying = if (isActive) isPlaying else false,
                            isLiked = isLiked,
                            onClick = onRowClick,
                            onLikeClick = onLikeClick,
                            showCover = true,
                            isDownloaded = downloadedTrackIds.contains(track.id),
                            isDownloading = inProgressTrackIds.contains(track.id),
                            downloadProgress = if (activeDownloadTrackId == track.id) activeDownloadProgress else null,
                            onMoreClick = if (onTrackMoreClick != null && track.id.isNotBlank()) {
                                { onTrackMoreClick(track) }
                            } else {
                                null
                            },
                            modifier = Modifier.padding(horizontal = 4.dp),
                        )
                    }
                }

                SearchSectionKey.ARTISTS -> if (localArtists.isNotEmpty()) {
                    val topPad = if (renderedSections > 0) 20.dp else 8.dp
                    renderedSections++
                    item(key = "header_artists", contentType = "header") {
                        SectionHeader(
                            title = "Artistas",
                            modifier = Modifier.padding(
                                start = 16.dp,
                                end = 16.dp,
                                top = topPad,
                                bottom = 8.dp,
                            ),
                        )
                    }
                    item(key = "row_artists", contentType = "cards_row") {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(
                                items = localArtists,
                                key = { artist -> "artist_${artist.id ?: artist.name}" },
                                contentType = { "artist_card" },
                            ) { artist ->
                                val artistId = artist.id?.takeIf { it.isNotBlank() }
                                val onClick = remember(artistId) {
                                    artistId?.let { id -> { onArtistClick(id) } }
                                }
                                NocturnusCard(
                                    title = artist.name,
                                    subtitle = "Artista",
                                    src = artist.image,
                                    shape = NocturnusCoverShape.Circle,
                                    coverSize = 128.dp,
                                    alignCenter = true,
                                    onClick = onClick,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
) {
    Text(
        text = title,
        style = NocturnusTypography.titleLarge,
        color = TextPrimary,
        modifier = modifier,
    )
}

@Composable
private fun ExternalSearchRow(
    title: String,
    subtitle: String,
    coverUrl: String?,
    downloadState: DownloadItemState,
    canOpenLocalAlbum: Boolean,
    onRowClick: (() -> Unit)?,
    onActionClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .let { base ->
                if (onRowClick != null) {
                    base.clickable(onClick = onRowClick)
                } else {
                    base
                }
            }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NocturnusCardCover(
            src = coverUrl,
            contentDescription = title,
            shape = NocturnusCoverShape.Square,
            size = 48.dp,
        )

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Medium,
                fontSize = 15.sp,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Normal,
                fontSize = 13.sp,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        val canClickAction = downloadState == DownloadItemState.IDLE ||
            downloadState == DownloadItemState.ERROR ||
            canOpenLocalAlbum
        Box(
            modifier = Modifier
                .size(44.dp)
                .let { base ->
                    if (canClickAction) {
                        base.clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onActionClick,
                        )
                    } else {
                        base
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            when (downloadState) {
                DownloadItemState.IDLE -> {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                            contentDescription = "Baixar no servidor",
                            tint = TextPrimary,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }

                DownloadItemState.SUBMITTING -> {
                    RotatingIconButton(
                        iconRes = NocturnusIcons.CircleNotchBold,
                        contentDescription = "Adicionando à fila",
                    )
                }

                DownloadItemState.DOWNLOADING -> {
                    RotatingIconButton(
                        iconRes = NocturnusIcons.SpinnerBold,
                        contentDescription = "Baixando no servidor",
                    )
                }

                DownloadItemState.QUEUED -> {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(BrandAccentSurface),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ClockBold),
                            contentDescription = "Na fila de download",
                            tint = BrandPink,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }

                DownloadItemState.DOWNLOADED -> {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(BrandAccentSurface),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.CheckBold),
                            contentDescription = if (canOpenLocalAlbum) "Já na biblioteca — Abrir álbum" else "Já na biblioteca",
                            tint = BrandPink,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }

                DownloadItemState.ERROR -> {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.WarningCircleBold),
                            contentDescription = "Erro ao enfileirar, tocar para tentar novamente",
                            tint = TextSecondary,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RotatingIconButton(
    iconRes: Int,
    contentDescription: String,
) {
    val transition = rememberInfiniteTransition(label = "download_spin")
    val rotation by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "download_rotation",
    )
    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(CircleShape)
            .background(SurfaceElevated)
            .border(1.dp, BorderSubtle, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = contentDescription,
            tint = BrandPink,
            modifier = Modifier
                .size(20.dp)
                .graphicsLayer { rotationZ = rotation },
        )
    }
}

@Composable
private fun SearchInitialState(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(
            painter = painterResource(NocturnusIcons.MagnifyingGlassBold),
            contentDescription = null,
            tint = TextSecondary,
            modifier = Modifier.size(40.dp),
        )
        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = "Busque por músicas, álbuns ou artistas",
            style = NocturnusTypography.bodyMedium,
            color = TextSecondary,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun SearchLoadingState(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        repeat(5) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(SurfaceElevated),
            )
        }
    }
}

@Composable
private fun SearchEmptyState(
    query: String,
    externalEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = "Nenhum resultado encontrado para \"$query\"",
            style = NocturnusTypography.bodyMedium,
            color = TextPrimary,
            textAlign = TextAlign.Center,
        )
        if (!externalEnabled) {
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Ative \"Conteúdo externo\" acima para buscar fora da biblioteca.",
                style = NocturnusTypography.labelMedium,
                color = TextSecondary,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun SearchErrorState(
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(
            painter = painterResource(NocturnusIcons.WarningCircleBold),
            contentDescription = null,
            tint = TextSecondary,
            modifier = Modifier.size(32.dp),
        )
        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = "Não foi possível realizar a busca.",
            style = NocturnusTypography.bodyMedium,
            color = TextSecondary,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.height(16.dp))
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(SurfaceElevated)
                .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                .clickable(onClick = onRetry)
                .padding(horizontal = 20.dp, vertical = 10.dp),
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
