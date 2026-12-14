package com.nocturnus.app.ui.screens.external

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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.model.ExternalArtistAlbum
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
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
fun ExternalArtistScreen(
    externalId: String,
    onBack: () -> Unit,
    onAlbumClick: (String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ExternalArtistViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(externalId) {
        viewModel.load(externalId)
    }

    when {
        state.isLoading -> {
            Column(
                modifier = modifier
                    .fillMaxSize()
                    .background(BackgroundBase)
                    .statusBarsPadding(),
            ) {
                ExternalArtistTopBar(onBack = onBack)
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = BrandPink, strokeWidth = 2.dp)
                }
            }
        }

        state.error != null || state.detail == null -> {
            Column(
                modifier = modifier
                    .fillMaxSize()
                    .background(BackgroundBase)
                    .statusBarsPadding(),
            ) {
                ExternalArtistTopBar(onBack = onBack)
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = state.error ?: "Artista não encontrado no catálogo externo.",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }
        }

        else -> {
            val detail = state.detail!!
            val listState = rememberLazyListState()
            val filteredAlbums = remember(detail.albums, state.filter) {
                when (state.filter) {
                    ExternalArtistFilter.ALL -> detail.albums
                    ExternalArtistFilter.ALBUMS -> detail.albums.filter { it.albumType == "album" }
                    ExternalArtistFilter.SINGLES_EPS -> detail.albums.filter {
                        it.albumType == "single" || it.albumType == "ep"
                    }
                }
            }

            val shouldLoadMore by remember {
                derivedStateOf {
                    val info = listState.layoutInfo
                    val lastVisible = info.visibleItemsInfo.lastOrNull()?.index ?: 0
                    info.totalItemsCount > 0 && lastVisible >= info.totalItemsCount - 3
                }
            }

            LaunchedEffect(shouldLoadMore, state.hasMore, state.isLoadingMore) {
                if (shouldLoadMore && state.hasMore && !state.isLoadingMore) {
                    viewModel.loadNextPage()
                }
            }

            LazyColumn(
                state = listState,
                modifier = modifier
                    .fillMaxSize()
                    .background(BackgroundBase)
                    .statusBarsPadding(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                item(key = "top_bar") {
                    ExternalArtistTopBar(onBack = onBack)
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
                                src = detail.artist.image,
                                contentDescription = detail.artist.name,
                                shape = NocturnusCoverShape.Circle,
                                size = 180.dp,
                            )
                        }

                        Spacer(modifier = Modifier.height(16.dp))

                        Text(
                            text = "CATÁLOGO EXTERNO",
                            style = NocturnusTypography.labelMedium,
                            color = TextSecondary,
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = detail.artist.name,
                            style = NocturnusTypography.headlineMedium,
                            color = TextPrimary,
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = if (detail.albums.size == 1) "1 álbum" else "${detail.albums.size} álbuns",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                        )

                        Spacer(modifier = Modifier.height(16.dp))
                        HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                        Spacer(modifier = Modifier.height(16.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            FilterPill(
                                label = "Todos",
                                selected = state.filter == ExternalArtistFilter.ALL,
                                onClick = { viewModel.setFilter(ExternalArtistFilter.ALL) },
                            )
                            FilterPill(
                                label = "Álbuns",
                                selected = state.filter == ExternalArtistFilter.ALBUMS,
                                onClick = { viewModel.setFilter(ExternalArtistFilter.ALBUMS) },
                            )
                            FilterPill(
                                label = "Singles e EPs",
                                selected = state.filter == ExternalArtistFilter.SINGLES_EPS,
                                onClick = { viewModel.setFilter(ExternalArtistFilter.SINGLES_EPS) },
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                    }
                }

                if (filteredAlbums.isEmpty()) {
                    item(key = "empty_filter") {
                        Text(
                            text = "Nenhum lançamento encontrado neste filtro.",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 24.dp),
                        )
                    }
                } else {
                    items(
                        items = filteredAlbums,
                        key = { it.externalId },
                    ) { album ->
                        val isSubmitting = album.externalId in state.submittingIds
                        val status = if (album.externalId in state.queuedIds) "queued" else album.downloadStatus
                        ExternalArtistAlbumRow(
                            album = album,
                            isSubmitting = isSubmitting,
                            status = status,
                            onRowClick = { onAlbumClick(album.externalId) },
                            onDownloadClick = { viewModel.downloadAlbum(album) },
                        )
                    }
                }

                if (state.isLoadingMore) {
                    item(key = "loading_more") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 16.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            CircularProgressIndicator(
                                color = BrandPink,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(22.dp),
                            )
                        }
                    }
                } else if (state.hasMore) {
                    item(key = "load_more_btn") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Box(
                                modifier = Modifier
                                    .height(36.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(SurfaceElevated)
                                    .border(1.dp, BorderSubtle, RoundedCornerShape(999.dp))
                                    .clickable { viewModel.loadNextPage() }
                                    .padding(horizontal = 20.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = "Carregar mais",
                                    style = NocturnusTypography.labelMedium,
                                    color = TextPrimary,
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
private fun ExternalArtistTopBar(onBack: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 8.dp),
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
            contentAlignment = Alignment.CenterStart,
        ) {
            Icon(
                painter = painterResource(NocturnusIcons.CaretLeftBold),
                contentDescription = "Voltar",
                tint = TextPrimary,
                modifier = Modifier.size(24.dp),
            )
        }
    }
}

@Composable
private fun FilterPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(if (selected) BrandAccentSurface else SurfaceElevated)
            .border(
                width = 1.dp,
                color = if (selected) BrandPink else BorderSubtle,
                shape = RoundedCornerShape(999.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    ) {
        Text(
            text = label,
            fontFamily = OutfitFontFamily,
            fontWeight = FontWeight.SemiBold,
            fontSize = 13.sp,
            color = TextPrimary,
        )
    }
}

@Composable
private fun ExternalArtistAlbumRow(
    album: ExternalArtistAlbum,
    isSubmitting: Boolean,
    status: String?,
    onRowClick: () -> Unit,
    onDownloadClick: () -> Unit,
) {
    val typeLabel = when (album.albumType) {
        "ep" -> "EP"
        "single" -> "Single"
        else -> "Álbum"
    }
    val subtitle = if (album.year != null) "$typeLabel • ${album.year}" else typeLabel
    val canClickDownload = !isSubmitting && status != "queued" && status != "downloading" && status != "downloaded"

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onRowClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NocturnusCardCover(
            src = album.image,
            contentDescription = album.title,
            shape = NocturnusCoverShape.Square,
            size = 52.dp,
        )

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = album.title,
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

        Box(
            modifier = Modifier
                .size(44.dp)
                .clickable(
                    enabled = canClickDownload,
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDownloadClick,
                ),
            contentAlignment = Alignment.Center,
        ) {
            when {
                isSubmitting || status == "downloading" -> CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = BrandPink,
                    strokeWidth = 2.dp,
                )
                status == "queued" -> Icon(
                    painter = painterResource(NocturnusIcons.ClockBold),
                    contentDescription = "Na fila do servidor",
                    tint = TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
                status == "downloaded" -> Icon(
                    painter = painterResource(NocturnusIcons.CheckBold),
                    contentDescription = "Baixado no servidor",
                    tint = BrandPink,
                    modifier = Modifier.size(20.dp),
                )
                else -> Icon(
                    painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                    contentDescription = "Baixar no servidor",
                    tint = TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}
