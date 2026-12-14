package com.nocturnus.app.ui.screens.artists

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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCard
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun ArtistDetailScreen(
    artistId: String,
    onBack: () -> Unit,
    onAlbumClick: (String) -> Unit,
    likedTrackIds: Set<String> = emptySet(),
    onArtistFavoritesClick: (String) -> Unit = {},
    onArtistRadioClick: (String) -> Unit = {},
    onReleaseClick: (String) -> Unit = {},
    onShowFeedback: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier,
    viewModel: ArtistDetailViewModel = viewModel(
        key = "artist_$artistId",
        factory = ArtistDetailViewModel.factory(artistId),
    ),
) {
    ObserveScreenRevalidation(
        domains = ArtistDetailViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val artist = state.artist

    LaunchedEffect(likedTrackIds) {
        viewModel.syncGlobalLikedIds(likedTrackIds)
    }

    if (state.isLoading) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            ArtistTopBar(onBack = onBack)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    modifier = Modifier
                        .size(180.dp)
                        .clip(CircleShape)
                        .background(SurfaceElevated),
                )
                Spacer(modifier = Modifier.height(16.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.5f)
                        .height(28.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SurfaceElevated),
                )
            }
        }
        return
    }

    if (artist == null || state.error != null) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            ArtistTopBar(onBack = onBack)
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
                        text = state.error ?: "Artista não encontrado",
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

    val albums = artist.albums.orEmpty()
    val effectiveLikedCount = remember(state.likedTrackIds, likedTrackIds) {
        state.likedTrackIds.count { it in likedTrackIds }
    }
    val releases = state.releases
    val fullAlbums = remember(albums) {
        albums.filter { it.albumType == null || it.albumType == "album" }
    }
    val singlesAndEps = remember(albums) {
        albums.filter { it.albumType == "single" || it.albumType == "ep" }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    PullToRefreshBox(
        isRefreshing = state.isRefreshingCatalog,
        onRefresh = { viewModel.load(silent = true, forceRefresh = true) },
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
    ) {
    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item(key = "top_bar", span = { GridItemSpan(2) }) {
            val isServerReachable by if (AppDependencies.isOfflineInitialized) {
                AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
            } else {
                remember { mutableStateOf(true) }
            }
            ArtistTopBar(
                onBack = onBack,
                horizontalPadding = 0.dp,
                showActions = isServerReachable,
                showSyncReleases = artist.isLocal,
                showRefreshCatalog = artist.externalId != null,
                isSyncingReleases = state.isSyncingReleases,
                onSyncReleases = {
                    viewModel.syncReleases { msg -> onShowFeedback?.invoke(msg) }
                },
                onRefreshCatalog = {
                    viewModel.load(silent = true, forceRefresh = true)
                },
            )
        }

        item(key = "header", span = { GridItemSpan(2) }) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(180.dp)
                            .clickable(
                                enabled = !state.isTogglingFollow,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    viewModel.toggleFollowArtist(
                                        onError = { msg -> onShowFeedback?.invoke(msg) },
                                    )
                                },
                            ),
                    ) {
                        Box(
                            modifier = Modifier
                                .matchParentSize()
                                .clip(CircleShape)
                                .border(
                                    width = 2.dp,
                                    color = if (artist.isFollowed) BrandPink else TextPrimary,
                                    shape = CircleShape,
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            NocturnusCardCover(
                                src = artist.coverPath,
                                contentDescription = if (artist.isFollowed) "Deixar de seguir ${artist.name}" else "Seguir ${artist.name}",
                                shape = NocturnusCoverShape.Circle,
                                size = 180.dp,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .padding(end = 9.dp, bottom = 9.dp)
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(if (artist.isFollowed) BrandAccentSurface else BackgroundBase)
                                .border(
                                    width = 2.dp,
                                    color = if (artist.isFollowed) BrandPink else TextPrimary,
                                    shape = CircleShape,
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(
                                    if (artist.isFollowed) NocturnusIcons.CheckBold else NocturnusIcons.PlusBold,
                                ),
                                contentDescription = if (artist.isFollowed) "Seguindo" else "Seguir",
                                tint = if (artist.isFollowed) BrandPink else TextPrimary,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "ARTISTA",
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = artist.name,
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                )
                Spacer(modifier = Modifier.height(6.dp))
                val fullAlbumsCount = remember(albums) {
                    albums.count { it.albumType == null || it.albumType == "album" }
                }
                val singlesEpsCount = remember(albums) {
                    albums.count { it.albumType == "single" || it.albumType == "ep" }
                }
                val countText = remember(fullAlbumsCount, singlesEpsCount) {
                    buildList {
                        if (fullAlbumsCount > 0) {
                            add(if (fullAlbumsCount == 1) "1 álbum" else "$fullAlbumsCount álbuns")
                        }
                        if (singlesEpsCount > 0) {
                            add(if (singlesEpsCount == 1) "1 single/EP" else "$singlesEpsCount singles e EPs")
                        }
                    }.joinToString(" • ").ifEmpty { "0 álbuns" }
                }
                Text(
                    text = countText,
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                )

                Spacer(modifier = Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
            }
        }

        if (releases.isNotEmpty()) {
            item(key = "releases_title", span = { GridItemSpan(2) }) {
                Text(
                    text = "Lançamentos",
                    style = NocturnusTypography.titleLarge,
                    color = TextPrimary,
                )
            }
            items(
                items = releases,
                key = { "release_${it.id}" },
                contentType = { "release_card" },
            ) { rel ->
                val typeLabel = when (rel.releaseType) {
                    "ep" -> "EP"
                    "single" -> "Single"
                    else -> "Álbum"
                }
                Box {
                    NocturnusCard(
                        title = rel.title,
                        subtitle = typeLabel,
                        src = rel.coverUrl,
                        shape = NocturnusCoverShape.Square,
                        onClick = { onReleaseClick(rel.id) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Box(
                        modifier = Modifier
                            .padding(start = 16.dp, top = 16.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(BrandAccentSurface)
                            .border(1.dp, BrandPink, RoundedCornerShape(6.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = if (rel.isSeen) "LANÇAMENTO" else "NOVO",
                            style = NocturnusTypography.labelSmall,
                            color = TextPrimary,
                        )
                    }
                }
            }
        }

        if (effectiveLikedCount > 0) {
            item(key = "liked_songs_banner", span = { GridItemSpan(2) }) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 64.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onArtistFavoritesClick(artistId) },
                        )
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(modifier = Modifier.size(48.dp)) {
                        NocturnusCardCover(
                            src = artist.coverPath,
                            contentDescription = artist.name,
                            shape = NocturnusCoverShape.Circle,
                            size = 48.dp,
                        )
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .size(20.dp)
                                .clip(CircleShape)
                                .background(BrandAccentSurface)
                                .border(2.dp, SurfaceElevated, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.HeartFill),
                                contentDescription = null,
                                tint = BrandPink,
                                modifier = Modifier.size(11.dp),
                            )
                        }
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = "Músicas curtidas",
                            style = NocturnusTypography.titleMedium,
                            color = TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val word = if (effectiveLikedCount == 1) "música" else "músicas"
                        Text(
                            text = "Você curtiu $effectiveLikedCount $word de ${artist.name}",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    Icon(
                        painter = painterResource(NocturnusIcons.CaretRightBold),
                        contentDescription = null,
                        tint = TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }

        if (artist.isLocal) {
        item(key = "radio_title", span = { GridItemSpan(2) }) {
            Text(
                text = "Rádio",
                style = NocturnusTypography.titleLarge,
                color = TextPrimary,
            )
        }
        item(
            key = "artist_radio_card",
            contentType = { "radio_card" },
        ) {
            val radio = state.radio
            val radioSubtitle = when {
                radio == null || radio.status == "idle" -> "Toque para gerar"
                radio.status == "generating" -> "Gerando • ${radio.readyCount}/${radio.targetCount}"
                radio.featuredArtists.size >= 2 -> "Com ${radio.featuredArtists[0]}, ${radio.featuredArtists[1]} e mais"
                radio.featuredArtists.size == 1 -> "Com ${radio.featuredArtists[0]} e mais"
                else -> "${radio.readyCount} ${if (radio.readyCount == 1) "música" else "músicas"}"
            }
            Box {
                NocturnusCard(
                    title = "Rádio de ${artist.name}",
                    subtitle = radioSubtitle,
                    src = artist.coverPath,
                    shape = NocturnusCoverShape.Square,
                    onClick = { onArtistRadioClick(artistId) },
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier
                        .padding(start = 16.dp, top = 16.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(BrandAccentSurface)
                        .border(1.dp, BrandPink, RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.BroadcastBold),
                        contentDescription = null,
                        tint = BrandPink,
                        modifier = Modifier.size(10.dp),
                    )
                    Text(
                        text = "RÁDIO",
                        style = NocturnusTypography.labelSmall,
                        color = TextPrimary,
                    )
                }
            }
        }
        }

        if (albums.isEmpty()) {
            item(key = "albums_title", span = { GridItemSpan(2) }) {
                Text(
                    text = "Álbuns",
                    style = NocturnusTypography.titleLarge,
                    color = TextPrimary,
                )
            }
            item(key = "empty_albums", span = { GridItemSpan(2) }) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 32.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Nenhum álbum encontrado para este artista",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else {
            if (fullAlbums.isNotEmpty()) {
                item(key = "albums_title", span = { GridItemSpan(2) }) {
                    Text(
                        text = "Álbuns",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                }
                item(key = "albums_carousel", span = { GridItemSpan(2) }) {
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(
                            items = fullAlbums,
                            key = { it.id },
                            contentType = { "album_card" },
                        ) { album ->
                            val isRemote = album.availability == "remote"
                            val targetId = album.localAlbumId ?: album.externalId ?: album.id
                            val coverUrl = remember(album.id, album.coverPath) {
                                album.coverPath?.takeIf { it.isNotBlank() }?.let { ApiClient.coverUrl(it) }
                                    ?: if (!album.id.startsWith("td:") && !album.id.startsWith("dz:")) {
                                        ApiClient.coverUrl(albumId = album.id)
                                    } else {
                                        null
                                    }
                            }
                            val onClick = remember(targetId) { { onAlbumClick(targetId) } }
                            NocturnusCard(
                                title = album.title,
                                subtitle = album.year?.takeIf { it > 0 }?.toString() ?: "Álbum",
                                src = coverUrl,
                                shape = NocturnusCoverShape.Square,
                                coverSize = 148.dp,
                                isDimmed = isRemote,
                                dimmedAlpha = 0.42f,
                                onClick = onClick,
                            )
                        }
                    }
                }
            }

            if (singlesAndEps.isNotEmpty()) {
                item(key = "singles_eps_title", span = { GridItemSpan(2) }) {
                    Text(
                        text = "Singles e EPs",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                }
                item(key = "singles_eps_carousel", span = { GridItemSpan(2) }) {
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(
                            items = singlesAndEps,
                            key = { it.id },
                            contentType = { "album_card" },
                        ) { album ->
                            val isRemote = album.availability == "remote"
                            val targetId = album.localAlbumId ?: album.externalId ?: album.id
                            val coverUrl = remember(album.id, album.coverPath) {
                                album.coverPath?.takeIf { it.isNotBlank() }?.let { ApiClient.coverUrl(it) }
                                    ?: if (!album.id.startsWith("td:") && !album.id.startsWith("dz:")) {
                                        ApiClient.coverUrl(albumId = album.id)
                                    } else {
                                        null
                                    }
                            }
                            val onClick = remember(targetId) { { onAlbumClick(targetId) } }
                            NocturnusCard(
                                title = album.title,
                                subtitle = album.year?.takeIf { it > 0 }?.toString()
                                    ?: if (album.albumType == "ep") "EP" else "Single",
                                src = coverUrl,
                                shape = NocturnusCoverShape.Square,
                                coverSize = 148.dp,
                                isDimmed = isRemote,
                                dimmedAlpha = 0.42f,
                                onClick = onClick,
                            )
                        }
                    }
                }
            }

            if (artist.hasMore) {
                item(key = "load_more", span = { GridItemSpan(2) }) {
                    LaunchedEffect(artist.nextCursor) {
                        viewModel.loadMoreAlbums()
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (state.isLoadingMore) {
                            Text(
                                text = "Carregando mais...",
                                style = NocturnusTypography.labelMedium,
                                color = TextSecondary,
                            )
                        }
                    }
                }
            }
        }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ArtistTopBar(
    onBack: () -> Unit,
    horizontalPadding: androidx.compose.ui.unit.Dp = 8.dp,
    showActions: Boolean = false,
    showSyncReleases: Boolean = true,
    showRefreshCatalog: Boolean = false,
    isSyncingReleases: Boolean = false,
    onSyncReleases: (() -> Unit)? = null,
    onRefreshCatalog: (() -> Unit)? = null,
) {
    var sheetExpanded by remember { mutableStateOf(false) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(56.dp)
            .padding(horizontal = horizontalPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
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
        if (showActions && ((showSyncReleases && onSyncReleases != null) || (showRefreshCatalog && onRefreshCatalog != null))) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { sheetExpanded = true },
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

    if (sheetExpanded) {
        ModalBottomSheet(
            onDismissRequest = { sheetExpanded = false },
            sheetState = sheetState,
            containerColor = SurfaceElevated,
            contentColor = TextPrimary,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 24.dp),
            ) {
                if (showSyncReleases && onSyncReleases != null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 52.dp)
                            .clickable(enabled = !isSyncingReleases) {
                                sheetExpanded = false
                                onSyncReleases()
                            }
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.BroadcastBold),
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(modifier = Modifier.width(16.dp))
                        Text(
                            text = if (isSyncingReleases) "Verificando lançamentos..." else "Verificar lançamentos",
                            style = NocturnusTypography.bodyLarge,
                            color = TextPrimary,
                        )
                    }
                }
                if (showRefreshCatalog && onRefreshCatalog != null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 52.dp)
                            .clickable {
                                sheetExpanded = false
                                onRefreshCatalog()
                            }
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ArrowCounterClockwiseBold),
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(modifier = Modifier.width(16.dp))
                        Text(
                            text = "Atualizar catálogo",
                            style = NocturnusTypography.bodyLarge,
                            color = TextPrimary,
                        )
                    }
                }
            }
        }
    }
}
