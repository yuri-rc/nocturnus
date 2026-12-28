package com.nocturnus.app.ui.player

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.player.QueueWindowSync
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

private enum class QueueTab { QUEUE, RECENT }

private data class QueueUiItem(
    val key: String,
    val track: Track,
)

private fun buildQueueUiItems(tracks: List<Track>): List<QueueUiItem> {
    val counts = HashMap<String, Int>(tracks.size)
    return tracks.map { track ->
        val occurrence = counts.getOrDefault(track.id, 0)
        counts[track.id] = occurrence + 1
        QueueUiItem(key = "upnext_${track.id}#$occurrence", track = track)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QueueSheet(
    playbackManager: PlaybackManager,
    onDismiss: () -> Unit,
    onAddToPlaylist: (Track) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val queue by playbackManager.queue.collectAsStateWithLifecycle()
    val currentIndex by playbackManager.currentIndex.collectAsStateWithLifecycle()
    val manualQueueCount by playbackManager.manualQueueCount.collectAsStateWithLifecycle()
    val recentlyPlayed by playbackManager.recentlyPlayed.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

    var selectedTab by remember { mutableStateOf(QueueTab.QUEUE) }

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
                .fillMaxHeight(0.85f)
                .navigationBarsPadding(),
        ) {
            // Cabeçalho com 2 abas e botão fechar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    QueueTabPill(
                        label = "Fila",
                        selected = selectedTab == QueueTab.QUEUE,
                        onClick = { selectedTab = QueueTab.QUEUE },
                    )
                    QueueTabPill(
                        label = "Tocadas recentemente",
                        selected = selectedTab == QueueTab.RECENT,
                        onClick = { selectedTab = QueueTab.RECENT },
                    )
                }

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
                        painter = painterResource(NocturnusIcons.XBold),
                        contentDescription = "Fechar fila",
                        tint = TextSecondary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }

            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

            when (selectedTab) {
                QueueTab.QUEUE -> {
                    QueueTabContent(
                        queue = queue,
                        currentIndex = currentIndex,
                        manualQueueCount = manualQueueCount,
                        likedTrackIds = likedTrackIds,
                        playbackManager = playbackManager,
                        onAddToPlaylist = onAddToPlaylist,
                    )
                }

                QueueTab.RECENT -> {
                    RecentTabContent(
                        recentlyPlayed = recentlyPlayed,
                        likedTrackIds = likedTrackIds,
                        playbackManager = playbackManager,
                        onAddToPlaylist = onAddToPlaylist,
                    )
                }
            }
        }
    }
}

@Composable
private fun QueueTabPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(if (selected) BrandAccentSurface else BackgroundBase)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            style = NocturnusTypography.labelMedium,
            color = if (selected) TextPrimary else TextSecondary,
        )
    }
}

@Composable
private fun QueueTabContent(
    queue: List<Track>,
    currentIndex: Int,
    manualQueueCount: Int,
    likedTrackIds: Set<String>,
    playbackManager: PlaybackManager,
    onAddToPlaylist: (Track) -> Unit,
) {
    if (queue.isEmpty()) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.QueueBold),
                    contentDescription = null,
                    tint = TextSecondary,
                    modifier = Modifier.size(36.dp),
                )
                Text(
                    text = "A fila está vazia",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                )
            }
        }
        return
    }

    val currentTrack = queue.getOrNull(currentIndex)
    val upNextStartIndex = if (currentTrack != null) currentIndex + 1 else 0
    val upNext = if (upNextStartIndex in queue.indices) {
        queue.subList(upNextStartIndex, queue.size)
    } else {
        emptyList()
    }

    var draggingKey by remember { mutableStateOf<String?>(null) }
    var dragStartUpNextIdx by remember { mutableIntStateOf(-1) }
    var dragCurrentUpNextIdx by remember { mutableIntStateOf(-1) }
    var dragOffsetY by remember { mutableFloatStateOf(0f) }
    var localUpNext by remember { mutableStateOf(buildQueueUiItems(upNext)) }

    LaunchedEffect(upNext) {
        if (draggingKey == null) {
            localUpNext = buildQueueUiItems(upNext)
        }
    }

    val rowHeightPx = with(LocalDensity.current) { 58.dp.toPx() }
    val safeManualCount = if (currentTrack != null) {
        QueueWindowSync.clampManualQueueCount(queue.size, currentIndex, manualQueueCount)
            .coerceAtMost(localUpNext.size)
    } else {
        0
    }
    val manualItems = if (safeManualCount > 0) localUpNext.subList(0, safeManualCount) else emptyList()
    val contextItems = if (safeManualCount < localUpNext.size) {
        localUpNext.subList(safeManualCount, localUpNext.size)
    } else {
        emptyList()
    }

    @Composable
    fun renderDraggableItem(upNextIdx: Int, item: QueueUiItem, rowModifier: Modifier) {
        val track = item.track
        val queueIdx = upNextStartIndex + upNextIdx
        val isDragging = draggingKey == item.key
        val currentUpNextIdxState by rememberUpdatedState(upNextIdx)

        QueueTrackRow(
            track = track,
            isLiked = likedTrackIds.contains(track.id),
            canRemove = queue.size > 1,
            isDragging = isDragging,
            dragOffsetY = if (isDragging) dragOffsetY else 0f,
            onClick = { playbackManager.playQueueIndex(queueIdx) },
            onAddToPlaylist = { onAddToPlaylist(track) },
            onToggleLike = { playbackManager.toggleLike(track) },
            onRemoveFromQueue = { playbackManager.removeFromQueue(queueIdx) },
            modifier = rowModifier,
            dragHandleModifier = Modifier.pointerInput(item.key) {
                detectVerticalDragGestures(
                    onDragStart = {
                        val startIdx = currentUpNextIdxState
                        draggingKey = item.key
                        dragStartUpNextIdx = startIdx
                        dragCurrentUpNextIdx = startIdx
                        dragOffsetY = 0f
                    },
                    onVerticalDrag = { change, dragAmount ->
                        change.consume()
                        dragOffsetY += dragAmount
                        var activeIdx = dragCurrentUpNextIdx
                        if (activeIdx !in localUpNext.indices) return@detectVerticalDragGestures
                        val mutable = localUpNext.toMutableList()
                        var changed = false

                        while (dragOffsetY > rowHeightPx * 0.55f && activeIdx < mutable.lastIndex) {
                            val moved = mutable.removeAt(activeIdx)
                            mutable.add(activeIdx + 1, moved)
                            activeIdx += 1
                            dragOffsetY -= rowHeightPx
                            changed = true
                        }
                        while (dragOffsetY < -rowHeightPx * 0.55f && activeIdx > 0) {
                            val moved = mutable.removeAt(activeIdx)
                            mutable.add(activeIdx - 1, moved)
                            activeIdx -= 1
                            dragOffsetY += rowHeightPx
                            changed = true
                        }
                        if (changed) {
                            localUpNext = mutable
                            dragCurrentUpNextIdx = activeIdx
                        }
                    },
                    onDragEnd = {
                        val fromIdx = dragStartUpNextIdx
                        val toIdx = dragCurrentUpNextIdx
                        draggingKey = null
                        dragStartUpNextIdx = -1
                        dragCurrentUpNextIdx = -1
                        dragOffsetY = 0f
                        if (fromIdx >= 0 && toIdx >= 0 && fromIdx != toIdx) {
                            playbackManager.moveQueueItem(
                                upNextStartIndex + fromIdx,
                                upNextStartIndex + toIdx,
                            )
                        }
                    },
                    onDragCancel = {
                        draggingKey = null
                        dragStartUpNextIdx = -1
                        dragCurrentUpNextIdx = -1
                        dragOffsetY = 0f
                        localUpNext = buildQueueUiItems(upNext)
                    },
                )
            },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
    ) {
        if (currentTrack != null) {
            item(key = "now_playing_label") {
                Text(
                    text = "Tocando agora",
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                    modifier = Modifier
                        .padding(horizontal = 20.dp)
                        .padding(top = 14.dp, bottom = 8.dp),
                )
            }

            item(key = "now_playing_${currentTrack.id}") {
                NowPlayingQueueRow(
                    track = currentTrack,
                    isLiked = likedTrackIds.contains(currentTrack.id),
                    onAddToPlaylist = { onAddToPlaylist(currentTrack) },
                    onToggleLike = { playbackManager.toggleLike(currentTrack) },
                )
            }
        }

        if (manualItems.isNotEmpty()) {
            item(key = "manual_queue_header") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp)
                        .padding(top = 16.dp, bottom = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "A seguir na fila",
                        style = NocturnusTypography.labelMedium,
                        color = TextPrimary,
                    )
                    Text(
                        text = "Limpar",
                        style = NocturnusTypography.labelMedium,
                        color = TextSecondary,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .clickable { playbackManager.clearManualQueue() }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }

        if (localUpNext.isEmpty()) {
            item(key = "up_next_label") {
                Text(
                    text = "Próximas",
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                    modifier = Modifier
                        .padding(horizontal = 20.dp)
                        .padding(top = 16.dp, bottom = 8.dp),
                )
            }
            item(key = "up_next_empty") {
                Text(
                    text = "Fila vazia",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                )
            }
        } else {
            if (manualItems.isEmpty()) {
                item(key = "up_next_label") {
                    Text(
                        text = "Próximas",
                        style = NocturnusTypography.labelMedium,
                        color = TextSecondary,
                        modifier = Modifier
                            .padding(horizontal = 20.dp)
                            .padding(top = 16.dp, bottom = 8.dp),
                    )
                }
            }

            itemsIndexed(
                items = localUpNext,
                key = { _, item -> item.key },
            ) { upNextIdx, item ->
                val isDragging = draggingKey == item.key
                val itemModifier = if (!isDragging) Modifier.animateItem() else Modifier
                if (safeManualCount > 0 && upNextIdx == safeManualCount) {
                    Column(modifier = itemModifier) {
                        Text(
                            text = "Próximas",
                            style = NocturnusTypography.labelMedium,
                            color = TextSecondary,
                            modifier = Modifier
                                .padding(horizontal = 20.dp)
                                .padding(top = 16.dp, bottom = 8.dp),
                        )
                        renderDraggableItem(upNextIdx, item, Modifier)
                    }
                } else {
                    renderDraggableItem(upNextIdx, item, itemModifier)
                }
            }
        }
    }
}

@Composable
private fun NowPlayingQueueRow(
    track: Track,
    isLiked: Boolean,
    onAddToPlaylist: () -> Unit,
    onToggleLike: () -> Unit,
) {
    var menuExpanded by remember { mutableStateOf(false) }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(BrandAccentSurface)
            .border(1.dp, BrandPink, RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NocturnusCardCover(
            src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
            contentDescription = track.title,
            shape = NocturnusCoverShape.Square,
            size = 44.dp,
        )

        Spacer(Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = track.title,
                style = NocturnusTypography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                color = BrandPink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = track.displayArtist.replace("/", ", "),
                style = NocturnusTypography.labelMedium,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Box {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { menuExpanded = true },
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

            QueueTrackDropdownMenu(
                expanded = menuExpanded,
                onDismiss = { menuExpanded = false },
                isLiked = isLiked,
                canRemove = false,
                onAddToPlaylist = onAddToPlaylist,
                onToggleLike = onToggleLike,
                onRemoveFromQueue = null,
            )
        }
    }
}

@Composable
private fun QueueTrackRow(
    track: Track,
    isLiked: Boolean,
    canRemove: Boolean,
    isDragging: Boolean,
    dragOffsetY: Float,
    onClick: () -> Unit,
    onAddToPlaylist: () -> Unit,
    onToggleLike: () -> Unit,
    onRemoveFromQueue: () -> Unit,
    dragHandleModifier: Modifier,
    modifier: Modifier = Modifier,
) {
    var menuExpanded by remember { mutableStateOf(false) }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 56.dp)
            .zIndex(if (isDragging) 1f else 0f)
            .graphicsLayer { translationY = dragOffsetY }
            .background(if (isDragging) BackgroundBase else SurfaceElevated)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = dragHandleModifier
                .size(width = 32.dp, height = 44.dp),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painter = painterResource(NocturnusIcons.DotsSixVerticalBold),
                contentDescription = "Reordenar",
                tint = TextSecondary,
                modifier = Modifier.size(18.dp),
            )
        }

        Spacer(Modifier.width(4.dp))

        Row(
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(8.dp))
                .clickable(onClick = onClick)
                .padding(vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            NocturnusCardCover(
                src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
                contentDescription = track.title,
                shape = NocturnusCoverShape.Square,
                size = 40.dp,
            )

            Spacer(Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = track.title,
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = track.displayArtist.replace("/", ", "),
                    style = NocturnusTypography.labelMedium,
                    color = TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Box {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { menuExpanded = true },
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

            QueueTrackDropdownMenu(
                expanded = menuExpanded,
                onDismiss = { menuExpanded = false },
                isLiked = isLiked,
                canRemove = canRemove,
                onAddToPlaylist = onAddToPlaylist,
                onToggleLike = onToggleLike,
                onRemoveFromQueue = onRemoveFromQueue,
            )
        }
    }
}

@Composable
private fun RecentTabContent(
    recentlyPlayed: List<Track>,
    likedTrackIds: Set<String>,
    playbackManager: PlaybackManager,
    onAddToPlaylist: (Track) -> Unit,
) {
    if (recentlyPlayed.isEmpty()) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = "Nenhuma música tocada recentemente",
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
            )
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(vertical = 12.dp),
    ) {
        items(
            items = recentlyPlayed,
            key = { "recent_${it.id}" },
        ) { track ->
            var menuExpanded by remember { mutableStateOf(false) }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 56.dp)
                    .clickable { playbackManager.playTrack(track) }
                    .padding(horizontal = 20.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                NocturnusCardCover(
                    src = ApiClient.coverUrl(track.coverPath, trackId = track.id, albumId = track.album?.id),
                    contentDescription = track.title,
                    shape = NocturnusCoverShape.Square,
                    size = 40.dp,
                )

                Spacer(Modifier.width(12.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track.title,
                        style = NocturnusTypography.bodyMedium,
                        color = TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = track.displayArtist.replace("/", ", "),
                        style = NocturnusTypography.labelMedium,
                        color = TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Box {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { menuExpanded = true },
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

                    QueueTrackDropdownMenu(
                        expanded = menuExpanded,
                        onDismiss = { menuExpanded = false },
                        isLiked = likedTrackIds.contains(track.id),
                        canRemove = false,
                        onAddToPlaylist = { onAddToPlaylist(track) },
                        onToggleLike = { playbackManager.toggleLike(track) },
                        onRemoveFromQueue = null,
                    )
                }
            }
        }
    }
}

@Composable
private fun QueueTrackDropdownMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    isLiked: Boolean,
    canRemove: Boolean,
    onAddToPlaylist: () -> Unit,
    onToggleLike: () -> Unit,
    onRemoveFromQueue: (() -> Unit)?,
) {
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismiss,
        containerColor = BackgroundBase,
    ) {
        DropdownMenuItem(
            text = {
                Text(
                    text = "Adicionar à playlist",
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                )
            },
            leadingIcon = {
                Icon(
                    painter = painterResource(NocturnusIcons.PlaylistBold),
                    contentDescription = null,
                    tint = TextSecondary,
                    modifier = Modifier.size(18.dp),
                )
            },
            onClick = {
                onDismiss()
                onAddToPlaylist()
            },
        )

        DropdownMenuItem(
            text = {
                Text(
                    text = if (isLiked) "Remover das músicas favoritas" else "Adicionar às músicas favoritas",
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                )
            },
            leadingIcon = {
                Icon(
                    painter = painterResource(if (isLiked) NocturnusIcons.HeartFill else NocturnusIcons.HeartBold),
                    contentDescription = null,
                    tint = TextSecondary,
                    modifier = Modifier.size(18.dp),
                )
            },
            onClick = {
                onDismiss()
                onToggleLike()
            },
        )

        if (canRemove && onRemoveFromQueue != null) {
            DropdownMenuItem(
                text = {
                    Text(
                        text = "Remover da fila",
                        style = NocturnusTypography.bodyMedium,
                        color = TextPrimary,
                    )
                },
                leadingIcon = {
                    Icon(
                        painter = painterResource(NocturnusIcons.TrashBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(18.dp),
                    )
                },
                onClick = {
                    onDismiss()
                    onRemoveFromQueue()
                },
            )
        }
    }
}
