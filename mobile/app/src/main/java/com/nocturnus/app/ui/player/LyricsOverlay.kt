package com.nocturnus.app.ui.player

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.components.NocturnusPlayButton
import com.nocturnus.app.ui.components.NocturnusProgressBar
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs

@Composable
fun LyricsOverlay(
    visible: Boolean,
    playbackManager: PlaybackManager,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val playbackPositionMs by playbackManager.playbackPosition.collectAsStateWithLifecycle()
    val durationMs by playbackManager.duration.collectAsStateWithLifecycle()
    val lyrics by playbackManager.lyrics.collectAsStateWithLifecycle()
    val parsedLyrics by playbackManager.parsedLyrics.collectAsStateWithLifecycle()
    val currentLyricIndex by playbackManager.currentLyricIndex.collectAsStateWithLifecycle()
    val isFetchingLyrics by playbackManager.isFetchingLyrics.collectAsStateWithLifecycle()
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

        val hasSyncedLyrics = remember(parsedLyrics) { parsedLyrics.any { it.timeMs >= 0L } }
        val plainLyricsText = remember(lyrics, parsedLyrics) {
            lyrics?.lyrics?.takeIf { it.isNotBlank() }
                ?: parsedLyrics.joinToString("\n") { it.text }.takeIf { it.isNotBlank() }
        }

        var notFoundFeedback by remember(track.id) { mutableStateOf(false) }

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
                .navigationBarsPadding(),
        ) {
            // Cabeçalho
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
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
                        contentDescription = "Fechar letras",
                        tint = TextPrimary,
                        modifier = Modifier.size(24.dp),
                    )
                }

                Column(
                    modifier = Modifier.weight(1f),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = track.title,
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                    Text(
                        text = track.displayArtist.replace("/", ", "),
                        style = NocturnusTypography.labelMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }

                Spacer(Modifier.size(44.dp))
            }

            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

            // Área central de letras
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                when {
                    isFetchingLyrics && plainLyricsText == null -> {
                        LyricsLoadingPlaceholder(modifier = Modifier.align(Alignment.Center))
                    }

                    hasSyncedLyrics -> {
                        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
                            val halfHeight = (maxHeight / 2 - 24.dp).coerceAtLeast(32.dp)
                            val lazyListState = rememberLazyListState()
                            val scope = rememberCoroutineScope()
                            var isDragging by remember { mutableStateOf(false) }
                            var isUserScrolling by remember { mutableStateOf(false) }

                            LaunchedEffect(lazyListState.interactionSource) {
                                lazyListState.interactionSource.interactions.collect { interaction ->
                                    when (interaction) {
                                        is DragInteraction.Start -> {
                                            isDragging = true
                                            isUserScrolling = true
                                        }
                                        is DragInteraction.Stop, is DragInteraction.Cancel -> {
                                            isDragging = false
                                        }
                                    }
                                }
                            }

                            LaunchedEffect(isDragging, isUserScrolling) {
                                if (!isDragging && isUserScrolling) {
                                    delay(3000L)
                                    isUserScrolling = false
                                }
                            }

                            LaunchedEffect(currentLyricIndex, isUserScrolling) {
                                if (!isUserScrolling && currentLyricIndex in parsedLyrics.indices) {
                                    scrollLyricToCenter(lazyListState, currentLyricIndex)
                                }
                            }

                            LazyColumn(
                                state = lazyListState,
                                modifier = Modifier.fillMaxSize(),
                                contentPadding = PaddingValues(
                                    start = 24.dp,
                                    end = 24.dp,
                                    top = halfHeight,
                                    bottom = halfHeight,
                                ),
                                verticalArrangement = Arrangement.spacedBy(20.dp),
                            ) {
                                itemsIndexed(parsedLyrics) { index, line ->
                                    val isActive = index == currentLyricIndex
                                    Text(
                                        text = line.text.ifBlank { "♪" },
                                        style = if (isActive) {
                                            NocturnusTypography.headlineMedium
                                        } else {
                                            NocturnusTypography.titleLarge
                                        },
                                        color = if (isActive) TextPrimary else TextSecondary,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable(enabled = line.timeMs >= 0L) {
                                                if (line.timeMs >= 0L) {
                                                    playbackManager.seekTo(line.timeMs)
                                                    isUserScrolling = false
                                                }
                                            }
                                            .padding(vertical = 2.dp),
                                    )
                                }
                            }

                            if (isUserScrolling && currentLyricIndex in parsedLyrics.indices) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.BottomCenter)
                                        .padding(bottom = 16.dp)
                                        .clip(RoundedCornerShape(20.dp))
                                        .background(SurfaceElevated)
                                        .clickable {
                                            isUserScrolling = false
                                            scope.launch {
                                                scrollLyricToCenter(lazyListState, currentLyricIndex)
                                            }
                                        }
                                        .padding(horizontal = 16.dp, vertical = 8.dp),
                                ) {
                                    Text(
                                        text = "Sincronizar",
                                        style = NocturnusTypography.labelMedium,
                                        color = BrandPink,
                                    )
                                }
                            }
                        }
                    }

                    !plainLyricsText.isNullOrBlank() -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 24.dp, vertical = 20.dp),
                        ) {
                            Text(
                                text = plainLyricsText,
                                style = NocturnusTypography.bodyLarge.copy(lineHeight = 26.sp),
                                color = TextPrimary,
                            )
                        }
                    }

                    else -> {
                        Column(
                            modifier = Modifier
                                .align(Alignment.Center)
                                .padding(horizontal = 32.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.MicrophoneStageBold),
                                contentDescription = null,
                                tint = TextSecondary,
                                modifier = Modifier.size(40.dp),
                            )
                            Text(
                                text = "Esta música não possui letra",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                                textAlign = TextAlign.Center,
                            )
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(20.dp))
                                    .background(BrandAccentSurface)
                                    .clickable(enabled = !isFetchingLyrics) {
                                        notFoundFeedback = false
                                        playbackManager.fetchLyricsForCurrentTrack { found ->
                                            notFoundFeedback = !found
                                        }
                                    }
                                    .padding(horizontal = 20.dp, vertical = 10.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = if (isFetchingLyrics) "Buscando..." else "Buscar letra",
                                    style = NocturnusTypography.labelMedium,
                                    color = TextPrimary,
                                )
                            }
                            if (notFoundFeedback && !isFetchingLyrics) {
                                Text(
                                    text = "Letra não encontrada",
                                    style = NocturnusTypography.labelSmall,
                                    color = TextSecondary,
                                )
                            }
                        }
                    }
                }
            }

            // Mini barra de controle no rodapé
            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                NocturnusProgressBar(
                    progress = progress,
                    onSeek = { fraction ->
                        if (effectiveDurationMs > 0L) {
                            playbackManager.seekTo((fraction * effectiveDurationMs).toLong())
                        }
                    },
                    enabled = effectiveDurationMs > 0L,
                )

                Spacer(Modifier.height(10.dp))

                Row(
                    horizontalArrangement = Arrangement.spacedBy(28.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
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
                            modifier = Modifier.size(24.dp),
                        )
                    }

                    NocturnusPlayButton(
                        isPlaying = isPlaying,
                        onClick = { playbackManager.togglePlayPause() },
                        enabled = true,
                        size = 44.dp,
                        iconSize = 22.dp,
                        showStopWhenDisabled = true,
                    )

                    Box(
                        modifier = Modifier
                            .size(40.dp)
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
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LyricsLoadingPlaceholder(modifier: Modifier = Modifier) {
    val widths = remember { listOf(220.dp, 260.dp, 180.dp, 240.dp, 160.dp) }
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        widths.forEach { w ->
            Box(
                modifier = Modifier
                    .width(w)
                    .height(20.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(SurfaceElevated),
            )
        }
    }
}

private suspend fun scrollLyricToCenter(
    lazyListState: LazyListState,
    index: Int,
) {
    val layoutInfo = lazyListState.layoutInfo
    if (layoutInfo.viewportSize.height <= 0) return

    val centerY = (layoutInfo.viewportStartOffset + layoutInfo.viewportEndOffset) / 2f
    val visibleItem = layoutInfo.visibleItemsInfo.find { it.index == index }

    if (visibleItem != null) {
        val delta = (visibleItem.offset + visibleItem.size / 2f) - centerY
        if (abs(delta) > 2f) {
            lazyListState.animateScrollBy(
                value = delta,
                animationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
            )
        }
    } else {
        lazyListState.animateScrollToItem(index = index, scrollOffset = 0)
        val settledLayout = lazyListState.layoutInfo
        val settledCenterY = (settledLayout.viewportStartOffset + settledLayout.viewportEndOffset) / 2f
        val settledItem = settledLayout.visibleItemsInfo.find { it.index == index }
        if (settledItem != null) {
            val delta = (settledItem.offset + settledItem.size / 2f) - settledCenterY
            if (abs(delta) > 2f) {
                lazyListState.animateScrollBy(
                    value = delta,
                    animationSpec = tween(durationMillis = 200, easing = FastOutSlowInEasing),
                )
            }
        }
    }
}
