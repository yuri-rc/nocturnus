package com.nocturnus.app.ui.screens.release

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
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.ReleaseTrack
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.delay
import java.util.Locale

@Composable
fun ReleaseDetailScreen(
    releaseId: String,
    onBack: () -> Unit,
    onArtistClick: (String) -> Unit,
    onOpenDownloads: () -> Unit,
    onOpenAlbum: (String) -> Unit,
    onMarkedSeen: () -> Unit,
    onDismissed: () -> Unit,
    onFeedback: (String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ReleaseDetailViewModel = viewModel(
        key = "release_$releaseId",
        factory = ReleaseDetailViewModel.factory(releaseId),
    ),
) {
    ObserveScreenRevalidation(
        domains = ReleaseDetailViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val release = state.release

    LaunchedEffect(release?.id, release?.isSeen) {
        if (release != null && !release.isSeen) {
            viewModel.markSeenIfNeeded(onMarkedSeen)
        }
    }

    LaunchedEffect(state.shouldPoll) {
        if (!state.shouldPoll) return@LaunchedEffect
        while (true) {
            delay(5000L)
            viewModel.load(silent = true)
        }
    }

    if (state.isLoading) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            ReleaseBackBar(onBack = onBack)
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

    if (release == null || state.error != null) {
        Column(
            modifier = modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .statusBarsPadding(),
        ) {
            ReleaseBackBar(onBack = onBack)
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = state.error ?: "Lançamento não encontrado",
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

    val tracks = release.tracks
    val typeLabel = when (release.releaseType) {
        "ep" -> "EP"
        "single" -> "SINGLE"
        else -> "ÁLBUM"
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        item(key = "back_bar") {
            ReleaseBackBar(onBack = onBack)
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
                        src = release.coverUrl,
                        contentDescription = release.title,
                        shape = NocturnusCoverShape.Square,
                        size = 220.dp,
                        modifier = Modifier.clip(RoundedCornerShape(16.dp)),
                    )
                }

                Spacer(Modifier.height(16.dp))

                Text(
                    text = "LANÇAMENTO • $typeLabel",
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 12.sp,
                        letterSpacing = 1.sp,
                        color = BrandPink,
                    ),
                )

                Spacer(Modifier.height(4.dp))

                Text(
                    text = release.title,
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
                    modifier = if (release.artistId.isNotBlank()) {
                        Modifier.clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onArtistClick(release.artistId) },
                        )
                    } else {
                        Modifier
                    },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val artistCover = release.artistCover
                    if (!artistCover.isNullOrBlank()) {
                        AsyncImage(
                            model = ApiClient.coverUrl(artistCover),
                            contentDescription = release.artistName,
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
                        text = release.artistName,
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
                val dateLabel = remember(release.releaseDate) {
                    formatDateBr(release.releaseDate)
                }
                val trackWord = if (tracks.size == 1) "música" else "músicas"

                Text(
                    text = "$dateLabel • ${tracks.size} $trackWord • $totalDuration",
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
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    when {
                        release.status == "downloaded" && !release.downloadedAlbumId.isNullOrBlank() -> {
                            ActionChipButton(
                                label = "Abrir álbum",
                                iconRes = NocturnusIcons.CheckCircleBold,
                                primary = true,
                                enabled = true,
                                onClick = { onOpenAlbum(release.downloadedAlbumId) },
                            )
                        }
                        release.status == "downloading" -> {
                            ActionChipButton(
                                label = "Na fila do servidor",
                                iconRes = NocturnusIcons.ClockBold,
                                primary = true,
                                enabled = true,
                                onClick = onOpenDownloads,
                            )
                        }
                        else -> {
                            ActionChipButton(
                                label = if (state.isSubmittingAlbum) "Enfileirando..." else "Baixar no servidor",
                                iconRes = NocturnusIcons.DownloadSimpleBold,
                                primary = true,
                                enabled = !state.isSubmittingAlbum,
                                onClick = { viewModel.downloadAlbum(onFeedback) },
                            )
                        }
                    }

                    if (release.status != "downloaded") {
                        ActionChipButton(
                            label = "Dispensar",
                            iconRes = NocturnusIcons.XBold,
                            primary = false,
                            enabled = !state.isDismissing,
                            onClick = {
                                viewModel.dismiss(
                                    onSuccess = {
                                        onFeedback("Lançamento dispensado")
                                        onDismissed()
                                    },
                                    onFeedback = onFeedback,
                                )
                            },
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))
                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                Spacer(Modifier.height(8.dp))
            }
        }

        itemsIndexed(
            items = tracks,
            key = { _, t -> t.id },
        ) { index, track ->
            val isBusy = state.submittingTrackIds.contains(track.id) ||
                track.downloadStatus == "pending" ||
                track.downloadStatus == "running"
            val isDone = track.downloadStatus == "completed"

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = (track.trackNumber.takeIf { it > 0 } ?: (index + 1)).toString(),
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Normal,
                        fontSize = 14.sp,
                        color = TextSecondary,
                    ),
                    modifier = Modifier
                        .width(28.dp)
                        .alpha(0.5f),
                )

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .alpha(0.5f),
                ) {
                    Text(
                        text = track.title,
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 15.sp,
                            color = TextPrimary,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = track.artistName,
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Normal,
                            fontSize = 13.sp,
                            color = TextSecondary,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Spacer(Modifier.width(8.dp))

                Text(
                    text = track.formattedDuration,
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 13.sp,
                        color = TextSecondary,
                    ),
                    modifier = Modifier.alpha(0.5f),
                )

                Spacer(Modifier.width(12.dp))

                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, CircleShape)
                        .clickable(
                            enabled = !isBusy && !isDone,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = {
                                viewModel.downloadTrack(
                                    trackId = track.id,
                                    trackTitle = track.title,
                                    onFeedback = onFeedback,
                                )
                            },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    val iconRes = when {
                        isDone -> NocturnusIcons.CheckCircleBold
                        isBusy -> NocturnusIcons.ClockBold
                        track.downloadStatus == "failed" -> NocturnusIcons.WarningCircleBold
                        else -> NocturnusIcons.DownloadSimpleBold
                    }
                    val iconTint = when {
                        isDone -> BrandPink
                        isBusy || track.downloadStatus == "failed" -> TextSecondary
                        else -> TextPrimary
                    }
                    Icon(
                        painter = painterResource(iconRes),
                        contentDescription = "Baixar faixa no servidor",
                        tint = iconTint,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun ActionChipButton(
    label: String,
    iconRes: Int,
    primary: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .height(42.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(if (primary) BrandAccentSurface else SurfaceElevated)
            .border(
                width = 1.dp,
                color = if (primary) BrandPink else BorderSubtle,
                shape = RoundedCornerShape(999.dp),
            )
            .clickable(
                enabled = enabled,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = null,
            tint = TextPrimary,
            modifier = Modifier.size(18.dp),
        )
        Text(
            text = label,
            style = TextStyle(
                fontFamily = OutfitFontFamily,
                fontWeight = if (primary) FontWeight.SemiBold else FontWeight.Medium,
                fontSize = 14.sp,
                color = TextPrimary,
            ),
        )
    }
}

@Composable
private fun ReleaseBackBar(onBack: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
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
    }
}

private fun formatDateBr(iso: String): String {
    val parts = iso.split("-")
    return if (parts.size == 3) "${parts[2]}/${parts[1]}/${parts[0]}" else iso
}

private fun formatTotalDuration(tracks: List<ReleaseTrack>): String {
    val totalSeconds = tracks.sumOf { it.duration.toLong() }.coerceAtLeast(0L)
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60
    return if (hours > 0) {
        String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
    } else {
        String.format(Locale.US, "%d:%02d", minutes, seconds)
    }
}
