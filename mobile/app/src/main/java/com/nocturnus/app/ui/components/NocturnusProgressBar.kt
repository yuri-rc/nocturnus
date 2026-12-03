package com.nocturnus.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.ProgressTrackDisabled
import com.nocturnus.app.ui.theme.ProgressTrackRemaining

@Composable
fun NocturnusProgressBar(
    progress: Float,
    onSeek: ((Float) -> Unit)? = null,
    enabled: Boolean = true,
    modifier: Modifier = Modifier
) {
    val clampedProgress = progress.coerceIn(0f, 1f)
    var isDragging by remember { mutableStateOf(false) }
    var dragProgress by remember { mutableFloatStateOf(clampedProgress) }

    val activeProgress = if (isDragging) dragProgress else clampedProgress

    val gestureModifier = if (enabled && onSeek != null) {
        Modifier
            .pointerInput(onSeek) {
                detectTapGestures { offset ->
                    val fraction = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                    onSeek(fraction)
                }
            }
            .pointerInput(onSeek) {
                detectHorizontalDragGestures(
                    onDragStart = { offset ->
                        isDragging = true
                        dragProgress = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                    },
                    onHorizontalDrag = { change, _ ->
                        change.consume()
                        dragProgress = (change.position.x / size.width.toFloat()).coerceIn(0f, 1f)
                    },
                    onDragEnd = {
                        onSeek(dragProgress)
                        isDragging = false
                    },
                    onDragCancel = {
                        isDragging = false
                    }
                )
            }
    } else {
        Modifier
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(24.dp)
            .then(gestureModifier)
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val trackHeight = 6.dp.toPx()
            val trackTop = (size.height - trackHeight) / 2f
            val cornerRadius = CornerRadius(3.dp.toPx(), 3.dp.toPx())

            if (!enabled) {
                drawRoundRect(
                    color = ProgressTrackDisabled,
                    topLeft = Offset(0f, trackTop),
                    size = Size(size.width, trackHeight),
                    cornerRadius = cornerRadius
                )
            } else {
                drawRoundRect(
                    color = ProgressTrackRemaining,
                    topLeft = Offset(0f, trackTop),
                    size = Size(size.width, trackHeight),
                    cornerRadius = cornerRadius
                )

                val filledWidth = (size.width * activeProgress).coerceIn(0f, size.width)
                if (filledWidth > 0f) {
                    drawRoundRect(
                        color = BrandPink,
                        topLeft = Offset(0f, trackTop),
                        size = Size(filledWidth, trackHeight),
                        cornerRadius = cornerRadius
                    )
                }

                if (isDragging) {
                    val thumbRadius = 6.dp.toPx()
                    val centerX = filledWidth.coerceIn(thumbRadius, (size.width - thumbRadius).coerceAtLeast(thumbRadius))
                    drawCircle(
                        color = BrandPink,
                        radius = thumbRadius,
                        center = Offset(centerX, size.height / 2f)
                    )
                }
            }
        }
    }
}
