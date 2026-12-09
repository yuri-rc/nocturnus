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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.nocturnus.app.data.model.ExternalAlbumTrack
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
fun ExternalAlbumScreen(
    externalId: String,
    onBack: () -> Unit,
    onArtistClick: (String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ExternalAlbumViewModel = viewModel(),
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
                ExternalAlbumBackBar(onBack = onBack)
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(28.dp),
                        color = BrandPink,
                        strokeWidth = 2.5.dp,
                    )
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
                ExternalAlbumBackBar(onBack = onBack)
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = state.error ?: "Álbum não encontrado no catálogo externo.",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }
        }

        else -> {
            val detail = state.detail!!
            val album = detail.album
            val tracks = detail.tracks
            val albumStatus = if (state.albumQueued) "queued" else album.downloadStatus
            val typeLabel = when (album.albumType) {
                "ep" -> "EP"
                "single" -> "SINGLE"
                else -> "ÁLBUM"
            }
            val totalDuration = remember(tracks) { formatTotalDuration(tracks) }
            val metaText = if ((album.year ?: 0) > 0) {
                "${album.year} • ${tracks.size} ${if (tracks.size == 1) "música" else "músicas"} • $totalDuration"
            } else {
                "${tracks.size} ${if (tracks.size == 1) "música" else "músicas"} • $totalDuration"
            }

            LazyColumn(
                modifier = modifier
                    .fillMaxSize()
                    .background(BackgroundBase)
                    .statusBarsPadding(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                item(key = "back_bar") {
                    ExternalAlbumBackBar(onBack = onBack)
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
                                src = album.image,
                                contentDescription = album.title,
                                shape = NocturnusCoverShape.Square,
                                size = 220.dp,
                                modifier = Modifier.clip(RoundedCornerShape(16.dp)),
                            )
                        }

                        Spacer(Modifier.height(16.dp))

                        Text(
                            text = typeLabel,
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
                            modifier = if (!album.artistExternalId.isNullOrBlank()) {
                                Modifier.clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = { onArtistClick(album.artistExternalId) },
                                )
                            } else {
                                Modifier
                            },
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (!album.artistImage.isNullOrBlank()) {
                                AsyncImage(
                                    model = album.artistImage,
                                    contentDescription = album.artist,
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
                                text = album.artist,
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 15.sp,
                                    color = TextPrimary,
                                ),
                            )
                        }

                        Spacer(Modifier.height(8.dp))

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

                        val canDownloadAlbum = !state.submittingAlbum &&
                            albumStatus != "queued" &&
                            albumStatus != "downloading" &&
                            albumStatus != "downloaded"
                        val isDownloaded = albumStatus == "downloaded"

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .height(44.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(BrandAccentSurface)
                                    .border(1.dp, BrandPink, RoundedCornerShape(999.dp))
                                    .padding(horizontal = 20.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = "CATÁLOGO EXTERNO",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    letterSpacing = 0.8.sp,
                                    color = TextPrimary,
                                )
                            }

                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(CircleShape)
                                    .background(if (isDownloaded) BrandAccentSurface else SurfaceElevated)
                                    .border(
                                        width = 1.dp,
                                        color = if (isDownloaded) BrandPink else BorderSubtle,
                                        shape = CircleShape,
                                    )
                                    .clickable(enabled = canDownloadAlbum) {
                                        viewModel.downloadAlbum()
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                when {
                                    state.submittingAlbum -> CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        color = BrandPink,
                                        strokeWidth = 2.dp,
                                    )
                                    albumStatus == "downloading" -> Icon(
                                        painter = painterResource(NocturnusIcons.SpinnerBold),
                                        contentDescription = "Baixando no servidor",
                                        tint = BrandPink,
                                        modifier = Modifier.size(20.dp),
                                    )
                                    albumStatus == "queued" -> Icon(
                                        painter = painterResource(NocturnusIcons.ClockBold),
                                        contentDescription = "Na fila do servidor",
                                        tint = TextSecondary,
                                        modifier = Modifier.size(20.dp),
                                    )
                                    isDownloaded -> Icon(
                                        painter = painterResource(NocturnusIcons.CheckBold),
                                        contentDescription = "Baixado no servidor",
                                        tint = BrandPink,
                                        modifier = Modifier.size(20.dp),
                                    )
                                    else -> Icon(
                                        painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                                        contentDescription = "Baixar álbum no servidor",
                                        tint = TextPrimary,
                                        modifier = Modifier.size(20.dp),
                                    )
                                }
                            }
                        }

                        Spacer(Modifier.height(16.dp))
                        HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                        Spacer(Modifier.height(8.dp))
                    }
                }

                itemsIndexed(
                    items = tracks,
                    key = { index, t -> "${t.externalId}_$index" },
                ) { index, track ->
                    val isSubmitting = track.externalId in state.submittingTrackIds
                    val trackStatus = if (track.externalId in state.queuedTrackIds) "queued" else track.downloadStatus
                    ExternalTrackRow(
                        index = index,
                        track = track,
                        isSubmitting = isSubmitting,
                        status = trackStatus,
                        onDownloadClick = { viewModel.downloadTrack(track) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ExternalAlbumBackBar(onBack: () -> Unit) {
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
private fun ExternalTrackRow(
    index: Int,
    track: ExternalAlbumTrack,
    isSubmitting: Boolean,
    status: String?,
    onDownloadClick: () -> Unit,
) {
    val canClickDownload = !isSubmitting && status != "queued" && status != "downloading" && status != "downloaded"

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = (track.trackNumber ?: (index + 1)).toString(),
            fontFamily = OutfitFontFamily,
            fontSize = 14.sp,
            color = TextSecondary,
            modifier = Modifier
                .width(28.dp)
                .alpha(0.5f),
        )

        Column(
            modifier = Modifier
                .weight(1f)
                .alpha(0.5f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = track.title,
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Medium,
                fontSize = 15.sp,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = track.artist,
                fontFamily = OutfitFontFamily,
                fontSize = 13.sp,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Text(
            text = formatDuration(track.duration),
            fontFamily = OutfitFontFamily,
            fontSize = 13.sp,
            color = TextSecondary,
            modifier = Modifier
                .padding(horizontal = 8.dp)
                .alpha(0.5f),
        )

        Box(
            modifier = Modifier
                .size(40.dp)
                .clickable(
                    enabled = canClickDownload,
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDownloadClick,
                ),
            contentAlignment = Alignment.Center,
        ) {
            when {
                isSubmitting -> CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = BrandPink,
                    strokeWidth = 2.dp,
                )
                status == "downloading" -> Icon(
                    painter = painterResource(NocturnusIcons.SpinnerBold),
                    contentDescription = "Baixando no servidor",
                    tint = BrandPink,
                    modifier = Modifier.size(20.dp),
                )
                status == "queued" -> Icon(
                    painter = painterResource(NocturnusIcons.ClockBold),
                    contentDescription = "Na fila do servidor",
                    tint = TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
                status == "downloaded" -> Icon(
                    painter = painterResource(NocturnusIcons.CheckBold),
                    contentDescription = "Baixada no servidor",
                    tint = BrandPink,
                    modifier = Modifier.size(20.dp),
                )
                else -> Icon(
                    painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                    contentDescription = "Baixar faixa no servidor",
                    tint = TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

private fun formatTotalDuration(tracks: List<ExternalAlbumTrack>): String {
    val totalSeconds = tracks.sumOf { (it.duration ?: 0.0).toInt() }
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60
    return if (hours > 0) {
        String.format("%d:%02d:%02d", hours, minutes, seconds)
    } else {
        String.format("%d:%02d", minutes, seconds)
    }
}

private fun formatDuration(seconds: Double?): String {
    val sec = (seconds ?: 0.0).toInt()
    if (sec <= 0) return "0:00"
    val m = sec / 60
    val s = sec % 60
    return String.format("%d:%02d", m, s)
}
