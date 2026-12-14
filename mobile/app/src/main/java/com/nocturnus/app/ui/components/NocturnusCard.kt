package com.nocturnus.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

enum class NocturnusCoverShape { Square, Circle }

@Composable
fun NocturnusCardCover(
    src: String? = null,
    covers: List<String> = emptyList(),
    contentDescription: String? = null,
    shape: NocturnusCoverShape = NocturnusCoverShape.Square,
    size: Dp = 152.dp,
    isDimmed: Boolean = false,
    dimmedAlpha: Float = 0.42f,
    modifier: Modifier = Modifier
) {
    val coverShape = when (shape) {
        NocturnusCoverShape.Circle -> CircleShape
        NocturnusCoverShape.Square -> {
            val radius = if (size < 80.dp) {
                (size.value / 152f * 16f).dp.coerceAtLeast(4.dp)
            } else {
                16.dp
            }
            RoundedCornerShape(radius)
        }
    }

    val normalizedSrc = remember(src) {
        src?.takeIf { it.isNotBlank() }?.let { ApiClient.coverUrl(it) }.orEmpty()
    }
    val distinctCovers = remember(covers) {
        covers.mapNotNull { raw ->
            raw.takeIf { it.isNotBlank() }?.let { ApiClient.coverUrl(it) }
        }.filter { it.isNotBlank() }.distinct()
    }

    var srcFailed by remember(normalizedSrc) { mutableStateOf(false) }
    var firstCoverFailed by remember(distinctCovers) { mutableStateOf(false) }

    val coverFilter = remember(isDimmed) {
        if (isDimmed) {
            ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0.35f) })
        } else {
            null
        }
    }

    Box(
        modifier = modifier
            .size(size)
            .clip(coverShape)
            .background(SurfaceElevated)
            .then(if (isDimmed) Modifier.alpha(dimmedAlpha) else Modifier),
        contentAlignment = Alignment.Center
    ) {
        when {
            normalizedSrc.isNotBlank() && !srcFailed -> {
                AsyncImage(
                    model = normalizedSrc,
                    contentDescription = contentDescription,
                    contentScale = ContentScale.Crop,
                    colorFilter = coverFilter,
                    onError = { srcFailed = true },
                    modifier = Modifier.fillMaxSize()
                )
            }

            distinctCovers.size >= 4 -> {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                    ) {
                        MosaicCell(
                            url = distinctCovers[0],
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )
                        MosaicCell(
                            url = distinctCovers[1],
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                    ) {
                        MosaicCell(
                            url = distinctCovers[2],
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )
                        MosaicCell(
                            url = distinctCovers[3],
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )
                    }
                }
            }

            distinctCovers.isNotEmpty() && !firstCoverFailed -> {
                AsyncImage(
                    model = distinctCovers.first(),
                    contentDescription = contentDescription,
                    contentScale = ContentScale.Crop,
                    onError = { firstCoverFailed = true },
                    modifier = Modifier.fillMaxSize()
                )
            }

            else -> {
                CoverFallback(size = size, contentDescription = contentDescription)
            }
        }
    }
}

@Composable
private fun MosaicCell(
    url: String,
    modifier: Modifier = Modifier
) {
    AsyncImage(
        model = url,
        contentDescription = null,
        contentScale = ContentScale.Crop,
        modifier = modifier.background(SurfaceElevated)
    )
}

@Composable
private fun CoverFallback(
    size: Dp,
    contentDescription: String?
) {
    val iconSize = (size * 0.37f).coerceIn(20.dp, 56.dp)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SurfaceElevated),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            painter = painterResource(NocturnusIcons.Logomark),
            contentDescription = contentDescription,
            tint = TextPrimary,
            modifier = Modifier.size(iconSize)
        )
    }
}

@Composable
fun NocturnusCard(
    title: String,
    subtitle: String? = null,
    src: String? = null,
    covers: List<String> = emptyList(),
    shape: NocturnusCoverShape = NocturnusCoverShape.Square,
    coverSize: Dp = 152.dp,
    alignCenter: Boolean = (shape == NocturnusCoverShape.Circle),
    isDimmed: Boolean = false,
    dimmedAlpha: Float = 0.42f,
    onClick: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val textAlign = if (alignCenter) TextAlign.Center else TextAlign.Start
    val cardModifier = modifier
        .width(coverSize + 16.dp)
        .clip(RoundedCornerShape(16.dp))
        .let { base ->
            if (onClick != null) base.clickable(onClick = onClick) else base
        }
        .padding(8.dp)

    Column(
        modifier = cardModifier
    ) {
        NocturnusCardCover(
            src = src,
            covers = covers,
            contentDescription = title,
            shape = shape,
            size = coverSize,
            isDimmed = isDimmed,
            dimmedAlpha = dimmedAlpha
        )
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = title,
            fontFamily = OutfitFontFamily,
            fontSize = 16.sp,
            fontWeight = FontWeight.SemiBold,
            lineHeight = 22.sp,
            color = if (isDimmed) TextSecondary else TextPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = textAlign,
            modifier = Modifier.fillMaxWidth()
        )
        if (!subtitle.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = subtitle,
                fontFamily = OutfitFontFamily,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                lineHeight = 19.sp,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = textAlign,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}
