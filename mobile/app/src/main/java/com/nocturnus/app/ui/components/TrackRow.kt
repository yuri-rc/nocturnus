package com.nocturnus.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.ui.components.offline.OfflineStatusIcon
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun TrackRow(
    track: Track,
    index: Int,
    isActive: Boolean,
    isPlaying: Boolean,
    isLiked: Boolean,
    onClick: () -> Unit,
    onLikeClick: () -> Unit,
    showCover: Boolean = false,
    isDownloaded: Boolean = false,
    isDownloading: Boolean = false,
    downloadProgress: Float? = null,
    enabled: Boolean = true,
    serverDownloadStatus: String? = null,
    isSubmittingServerDownload: Boolean = false,
    onServerDownloadClick: (() -> Unit)? = null,
    onMoreClick: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val mutedModifier = if (enabled) Modifier else Modifier.alpha(0.5f)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (isActive) BrandPink.copy(alpha = 0.08f) else Color.Transparent)
            .clickable(
                enabled = enabled,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (showCover) {
            NocturnusCardCover(
                src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
                contentDescription = track.title,
                shape = NocturnusCoverShape.Square,
                size = 44.dp,
                modifier = mutedModifier,
            )
        } else {
            Box(
                modifier = mutedModifier.width(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (isActive) {
                    Icon(
                        painter = painterResource(
                            if (isPlaying) NocturnusIcons.PlayFill else NocturnusIcons.PauseFill,
                        ),
                        contentDescription = null,
                        tint = BrandPink,
                        modifier = Modifier.size(16.dp),
                    )
                } else {
                    Text(
                        text = "${track.trackNumber ?: (index + 1)}",
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Normal,
                            fontSize = 14.sp,
                            color = TextSecondary,
                            fontFeatureSettings = "tnum",
                        ),
                    )
                }
            }
        }

        Column(
            modifier = mutedModifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = track.title,
                style = TextStyle(
                    fontFamily = OutfitFontFamily,
                    fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Medium,
                    fontSize = 15.sp,
                    color = if (isActive) BrandPink else TextPrimary,
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = track.displayArtist.replace("/", ", "),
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

        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OfflineStatusIcon(
                isDownloaded = isDownloaded,
                isDownloading = isDownloading,
                progress = downloadProgress,
            )
            Text(
                text = track.formattedDuration,
                modifier = mutedModifier,
                style = TextStyle(
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Medium,
                    fontSize = 14.sp,
                    color = TextPrimary,
                    fontFeatureSettings = "tnum",
                ),
            )

            val canInteractTrack = track.id.isNotBlank() && !track.id.startsWith("ext:")
            if (!enabled && onServerDownloadClick != null) {
                val isBusy = isSubmittingServerDownload ||
                    serverDownloadStatus == "queued" ||
                    serverDownloadStatus == "downloading"
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(SurfaceElevated.copy(alpha = 0.8f))
                        .clickable(
                            enabled = !isBusy,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onServerDownloadClick,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(
                            when {
                                isSubmittingServerDownload || serverDownloadStatus == "downloading" ->
                                    NocturnusIcons.SpinnerBold
                                serverDownloadStatus == "queued" ->
                                    NocturnusIcons.ClockBold
                                else -> NocturnusIcons.CloudArrowDownBold
                            },
                        ),
                        contentDescription = "Baixar no servidor",
                        tint = if (isBusy) BrandPink else TextPrimary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
            if (canInteractTrack && (enabled || onMoreClick != null)) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(SurfaceElevated.copy(alpha = 0.5f))
                        .clickable(
                            enabled = canInteractTrack,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onLikeClick,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(
                            if (isLiked) NocturnusIcons.HeartFill else NocturnusIcons.HeartBold,
                        ),
                        contentDescription = if (isLiked) "Descurtir" else "Curtir",
                        tint = if (isLiked) BrandPink else TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }

                if (onMoreClick != null) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .clickable(
                                enabled = canInteractTrack,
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
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }
        }
    }
}
