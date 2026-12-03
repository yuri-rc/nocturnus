package com.nocturnus.app.ui.player

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.Player
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.NocturnusPlayButton
import com.nocturnus.app.ui.components.NocturnusProgressBar
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.ProgressTrackDisabled
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import java.util.Locale

@Composable
fun FullPlayerOverlay(
    visible: Boolean,
    playbackManager: PlaybackManager,
    isDeviceModalOpen: Boolean,
    onDismiss: () -> Unit,
    onOpenDevices: () -> Unit,
    isLyricsOpen: Boolean = false,
    isQueueOpen: Boolean = false,
    onOpenLyrics: (() -> Unit)? = null,
    onOpenQueue: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val playbackPositionMs by playbackManager.playbackPosition.collectAsStateWithLifecycle()
    val durationMs by playbackManager.duration.collectAsStateWithLifecycle()
    val isLiked by playbackManager.isLiked.collectAsStateWithLifecycle()
    val shuffleEnabled by playbackManager.shuffleEnabled.collectAsStateWithLifecycle()
    val repeatMode by playbackManager.repeatMode.collectAsStateWithLifecycle()
    val canPrev by playbackManager.canPrev.collectAsStateWithLifecycle()
    val canNext by playbackManager.canNext.collectAsStateWithLifecycle()

    AnimatedVisibility(
        visible = visible && currentTrack != null,
        enter = slideInVertically { it },
        exit = slideOutVertically { it },
        modifier = modifier,
    ) {
        val track = currentTrack ?: return@AnimatedVisibility
        val effectiveDurationMs = if (durationMs > 0L) durationMs else ((track.duration ?: 0.0) * 1000.0).toLong()
        val progress = if (effectiveDurationMs > 0L) {
            (playbackPositionMs.toFloat() / effectiveDurationMs.toFloat()).coerceIn(0f, 1f)
        } else {
            0f
        }

        BackHandler(enabled = visible) {
            onDismiss()
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(BackgroundBase)
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = {},
                )
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onDismiss,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.CaretDownBold),
                        contentDescription = "Recolher player",
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }

                Text(
                    text = track.displayAlbum.ifBlank { "Reproduzindo agora" },
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 13.sp,
                        color = TextSecondary,
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )

                Spacer(Modifier.size(36.dp))
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                NocturnusCardCover(
                    src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
                    contentDescription = track.title,
                    shape = NocturnusCoverShape.Square,
                    modifier = Modifier
                        .fillMaxWidth()
                        .widthIn(max = 320.dp)
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(16.dp)),
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track.title,
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 22.sp,
                            color = TextPrimary,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = track.displayArtist.replace("/", ", "),
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 15.sp,
                            color = TextSecondary,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { playbackManager.toggleLike(track) },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(
                            if (isLiked) NocturnusIcons.HeartFill else NocturnusIcons.HeartBold,
                        ),
                        contentDescription = if (isLiked) "Descurtir" else "Curtir",
                        tint = if (isLiked) BrandPink else TextPrimary,
                        modifier = Modifier.size(24.dp),
                    )
                }
            }

            Spacer(Modifier.height(20.dp))

            NocturnusProgressBar(
                progress = progress,
                onSeek = { fraction ->
                    if (effectiveDurationMs > 0L) {
                        playbackManager.seekTo((fraction * effectiveDurationMs).toLong())
                    }
                },
                enabled = effectiveDurationMs > 0L,
            )

            Spacer(Modifier.height(4.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = formatTimeMs(playbackPositionMs),
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 12.sp,
                        color = TextSecondary,
                        fontFeatureSettings = "tnum",
                    ),
                )
                Text(
                    text = formatTimeMs(effectiveDurationMs),
                    style = TextStyle(
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 12.sp,
                        color = TextSecondary,
                        fontFeatureSettings = "tnum",
                    ),
                )
            }

            Spacer(Modifier.height(16.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { playbackManager.toggleShuffle() },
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

                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .clickable(
                            enabled = canPrev,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { playbackManager.previous() },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.SkipBackFill),
                        contentDescription = "Anterior",
                        tint = if (canPrev) TextPrimary else TextSecondary.copy(alpha = 0.4f),
                        modifier = Modifier.size(30.dp),
                    )
                }

                NocturnusPlayButton(
                    isPlaying = isPlaying,
                    onClick = { playbackManager.togglePlayPause() },
                    enabled = true,
                    size = 64.dp,
                    iconSize = 32.dp,
                    showStopWhenDisabled = true,
                )

                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .clickable(
                            enabled = canNext,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { playbackManager.next() },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.SkipForwardFill),
                        contentDescription = "Próxima",
                        tint = if (canNext) TextPrimary else TextSecondary.copy(alpha = 0.4f),
                        modifier = Modifier.size(30.dp),
                    )
                }

                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { playbackManager.toggleRepeat() },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.RepeatBold),
                        contentDescription = "Repetir",
                        tint = if (repeatMode != Player.REPEAT_MODE_OFF) BrandPink else TextSecondary,
                        modifier = Modifier.size(24.dp),
                    )
                    if (repeatMode == Player.REPEAT_MODE_ONE) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .size(16.dp)
                                .clip(CircleShape)
                                .background(BrandAccentSurface),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "1",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 9.sp,
                                    lineHeight = 10.sp,
                                    color = BrandPink,
                                    platformStyle = PlatformTextStyle(includeFontPadding = false),
                                ),
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(20.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .then(
                            if (onOpenLyrics != null) {
                                Modifier.clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = onOpenLyrics,
                                )
                            } else {
                                Modifier
                            },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.MicrophoneStageBold),
                        contentDescription = "Letras",
                        tint = when {
                            isLyricsOpen -> BrandPink
                            onOpenLyrics != null -> TextSecondary
                            else -> TextSecondary.copy(alpha = 0.4f)
                        },
                        modifier = Modifier.size(22.dp),
                    )
                }

                val isServerReachable by if (AppDependencies.isOfflineInitialized) {
                    AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
                } else {
                    remember { mutableStateOf(true) }
                }

                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(
                            enabled = isServerReachable,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onOpenDevices,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.MonitorBold),
                        contentDescription = "Dispositivos",
                        tint = when {
                            !isServerReachable -> ProgressTrackDisabled
                            isDeviceModalOpen -> BrandPink
                            else -> TextPrimary
                        },
                        modifier = Modifier.size(22.dp),
                    )
                }

                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .then(
                            if (onOpenQueue != null) {
                                Modifier.clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = onOpenQueue,
                                )
                            } else {
                                Modifier
                            },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.QueueBold),
                        contentDescription = "Fila",
                        tint = when {
                            isQueueOpen -> BrandPink
                            onOpenQueue != null -> TextSecondary
                            else -> TextSecondary.copy(alpha = 0.4f)
                        },
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
        }
    }
}

private fun formatTimeMs(ms: Long): String {
    val totalSec = (ms / 1000L).coerceAtLeast(0L)
    val min = totalSec / 60L
    val sec = totalSec % 60L
    return String.format(Locale.US, "%d:%02d", min, sec)
}
