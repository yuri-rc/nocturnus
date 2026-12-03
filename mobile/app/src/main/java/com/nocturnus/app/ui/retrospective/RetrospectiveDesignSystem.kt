package com.nocturnus.app.ui.retrospective

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.nocturnus.app.ui.theme.OutfitFontFamily
import kotlin.math.cos
import kotlin.math.sin

enum class HudMode { DARK_INK, LIGHT_INK }

enum class SlideTransitionType {
    NONE,
    T1_DIAGONAL_WIPE,
    T1_REVERSE_WIPE,
    T2_IRIS_VINYL,
    T3_VERTICAL_SLATS,
    T4_SCALE_PORTAL,
}

data class EditorialPalette(
    val id: String,
    val bgPrimary: Color,
    val bgSecondary: Color,
    val surfaceAccent: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val accentPop: Color,
    val hudMode: HudMode,
)

object RetroPalettes {
    val POSTER_CREME = EditorialPalette(
        id = "POSTER_CREME",
        bgPrimary = Color(0xFFF4EFE6),
        bgSecondary = Color(0xFFE6DEC8),
        surfaceAccent = Color(0xFF111111),
        inkPrimary = Color(0xFF111111),
        inkSecondary = Color(0xFF4A443C),
        accentPop = Color(0xFFFD59CA),
        hudMode = HudMode.DARK_INK,
    )
    val ACID_VOLT = EditorialPalette(
        id = "ACID_VOLT",
        bgPrimary = Color(0xFFD9FF00),
        bgSecondary = Color(0xFFC2E600),
        surfaceAccent = Color(0xFF0B0B0B),
        inkPrimary = Color(0xFF0B0B0B),
        inkSecondary = Color(0xFF2D3300),
        accentPop = Color(0xFF7B00FF),
        hudMode = HudMode.DARK_INK,
    )
    val VERMILION_CLUB = EditorialPalette(
        id = "VERMILION_CLUB",
        bgPrimary = Color(0xFFFF3B1D),
        bgSecondary = Color(0xFFD9260B),
        surfaceAccent = Color(0xFFFFF8F0),
        inkPrimary = Color(0xFFFFF8F0),
        inkSecondary = Color(0xFFFFD6CE),
        accentPop = Color(0xFF111111),
        hudMode = HudMode.LIGHT_INK,
    )
    val ELECTRIC_BLUE = EditorialPalette(
        id = "ELECTRIC_BLUE",
        bgPrimary = Color(0xFF1434FF),
        bgSecondary = Color(0xFF0B1FA8),
        surfaceAccent = Color(0xFFFFE600),
        inkPrimary = Color(0xFFFFFFFF),
        inkSecondary = Color(0xFFCBD5FF),
        accentPop = Color(0xFFFFE600),
        hudMode = HudMode.LIGHT_INK,
    )
    val ULTRAVIOLET_NOCTURNE = EditorialPalette(
        id = "ULTRAVIOLET_NOCTURNE",
        bgPrimary = Color(0xFF2B064D),
        bgSecondary = Color(0xFF4B0082),
        surfaceAccent = Color(0xFFFD59CA),
        inkPrimary = Color(0xFFFFFFFF),
        inkSecondary = Color(0xFFE9C6FF),
        accentPop = Color(0xFF00F5D4),
        hudMode = HudMode.LIGHT_INK,
    )
    val OBSIDIAN_KINETIC = EditorialPalette(
        id = "OBSIDIAN_KINETIC",
        bgPrimary = Color(0xFF09090B),
        bgSecondary = Color(0xFF18181F),
        surfaceAccent = Color(0xFFFD59CA),
        inkPrimary = Color(0xFFFFFFFF),
        inkSecondary = Color(0xFFB4B4C0),
        accentPop = Color(0xFFD9FF00),
        hudMode = HudMode.LIGHT_INK,
    )
}

data class PosterThemeOption(
    val id: String,
    val name: String,
    val bg: Color,
    val surface: Color,
    val surfaceInk: Color,
    val ink: Color,
    val accent: Color,
    val swatchLeft: Color,
    val swatchRight: Color,
)

val POSTER_THEME_OPTIONS = listOf(
    PosterThemeOption(
        id = "kinetic",
        name = "Nocturnus Kinetic",
        bg = Color(0xFF09090B),
        surface = Color(0xFFFD59CA),
        surfaceInk = Color(0xFF09090B),
        ink = Color(0xFFFFFFFF),
        accent = Color(0xFFD9FF00),
        swatchLeft = Color(0xFF09090B),
        swatchRight = Color(0xFFFD59CA),
    ),
    PosterThemeOption(
        id = "creme",
        name = "Creme Editorial",
        bg = Color(0xFFF4EFE6),
        surface = Color(0xFF111111),
        surfaceInk = Color(0xFFF4EFE6),
        ink = Color(0xFF111111),
        accent = Color(0xFFFF3B1D),
        swatchLeft = Color(0xFFF4EFE6),
        swatchRight = Color(0xFFFF3B1D),
    ),
    PosterThemeOption(
        id = "volt",
        name = "Acid Volt",
        bg = Color(0xFFD9FF00),
        surface = Color(0xFF0B0B0B),
        surfaceInk = Color(0xFFD9FF00),
        ink = Color(0xFF0B0B0B),
        accent = Color(0xFF7B00FF),
        swatchLeft = Color(0xFFD9FF00),
        swatchRight = Color(0xFF0B0B0B),
    ),
    PosterThemeOption(
        id = "electric",
        name = "Electric Pop",
        bg = Color(0xFF1434FF),
        surface = Color(0xFFFFE600),
        surfaceInk = Color(0xFF09090B),
        ink = Color(0xFFFFFFFF),
        accent = Color(0xFFFFE600),
        swatchLeft = Color(0xFF1434FF),
        swatchRight = Color(0xFFFFE600),
    ),
)

val SPRINT_LANE_COLORS = listOf(
    Color(0xFFFD59CA),
    Color(0xFFD9FF00),
    Color(0xFF00F5D4),
    Color(0xFFFF3B1D),
    Color(0xFFFFE600),
)

// =========================================================================
// MOTIVOS PROCEDURAIS (M1..M7) DIRIGIDOS POR elapsedMs
// =========================================================================

@Composable
fun MotifM1KineticRibbons(
    palette: EditorialPalette,
    text: String,
    elapsedMs: Long,
) {
    val textMeasurer = rememberTextMeasurer()
    val tSec = elapsedMs / 1000f
    val yFractions = listOf(0.12f, 0.38f, 0.68f, 0.88f)
    val repeated = "$text   $text   $text   $text"
    val style = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 18.sp,
        letterSpacing = 1.4.sp,
        color = palette.inkPrimary.copy(alpha = 0.72f),
    )

    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val w = size.width
        val h = size.height
        val bandH = 44.dp.toPx()
        val measured = textMeasurer.measure(repeated, style)

        yFractions.forEachIndexed { idx, yf ->
            val center = Offset(w * 0.5f, h * yf)
            val dir = if (idx % 2 == 0) -1f else 1f
            val shift = ((tSec * 36.dp.toPx() * dir) % (w * 0.6f))
            rotate(degrees = -14f, pivot = center) {
                drawRect(
                    color = palette.bgSecondary,
                    topLeft = Offset(-w * 0.25f, center.y - bandH / 2f),
                    size = androidx.compose.ui.geometry.Size(w * 1.5f, bandH),
                )
                drawText(
                    textLayoutResult = measured,
                    topLeft = Offset(-w * 0.25f + shift, center.y - measured.size.height / 2f),
                )
            }
        }
    }
}

@Composable
fun MotifM2GiantMarqueeType(
    palette: EditorialPalette,
    text: String,
    elapsedMs: Long,
) {
    val textMeasurer = rememberTextMeasurer()
    val tSec = elapsedMs / 1000f
    val repeated = "$text $text $text"
    val style = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Black,
        fontSize = 155.sp,
        color = palette.inkPrimary.copy(alpha = 0.08f),
    )

    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val w = size.width
        val h = size.height
        val measured = textMeasurer.measure(repeated, style)
        val lineY = listOf(h * 0.12f, h * 0.39f, h * 0.66f)
        lineY.forEachIndexed { idx, y ->
            val dir = if (idx % 2 == 0) -1f else 1f
            val shift = (tSec * 22.dp.toPx() * dir) % (w * 0.8f)
            drawText(
                textLayoutResult = measured,
                topLeft = Offset(-w * 0.3f + shift, y),
            )
        }
    }
}

@Composable
fun MotifM3SonicRadialRings(
    palette: EditorialPalette,
    elapsedMs: Long,
    centerYFraction: Float = 0.42f,
    ringColor: Color = palette.bgSecondary,
    speedMultiplier: Float = 1f,
) {
    val tSec = elapsedMs / 1000f
    val breathe = 1f + 0.035f * sin((tSec / 2.4f) * 2f * Math.PI.toFloat())
    val radiiDp = listOf(80f, 120f, 160f, 200f, 245f, 290f, 335f, 380f, 420f)

    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val center = Offset(size.width * 0.5f, size.height * centerYFraction)
        val dash = PathEffect.dashPathEffect(floatArrayOf(18.dp.toPx(), 12.dp.toPx()), 0f)
        radiiDp.forEachIndexed { i, rDp ->
            val r = rDp.dp.toPx() * breathe
            val isDashed = i % 3 == 1
            val deg = if (i % 2 == 0) tSec * 12f * speedMultiplier else -tSec * 8f * speedMultiplier
            rotate(degrees = deg, pivot = center) {
                drawCircle(
                    color = ringColor.copy(alpha = 0.55f),
                    radius = r,
                    center = center,
                    style = Stroke(
                        width = 1.5.dp.toPx(),
                        pathEffect = if (isDashed) dash else null,
                    ),
                )
            }
        }
    }
}

@Composable
fun MotifM4SwissPosterGrid(palette: EditorialPalette) {
    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val w = size.width
        val h = size.height
        val lineColor = palette.inkPrimary.copy(alpha = 0.08f)
        val stroke = 1.dp.toPx()

        for (c in 1..3) {
            val x = w * (c / 4f)
            drawLine(lineColor, Offset(x, 0f), Offset(x, h), stroke)
        }
        for (r in 1..5) {
            val y = h * (r / 6f)
            drawLine(lineColor, Offset(0f, y), Offset(w, y), stroke)
        }

        val crossColor = palette.inkPrimary.copy(alpha = 0.28f)
        val crossHalf = 6.dp.toPx()
        val crossStroke = 1.5.dp.toPx()
        val intersections = listOf(
            Offset(w * 0.25f, h * 0.1667f),
            Offset(w * 0.75f, h * 0.1667f),
            Offset(w * 0.25f, h * 0.50f),
            Offset(w * 0.75f, h * 0.50f),
            Offset(w * 0.25f, h * 0.8333f),
            Offset(w * 0.75f, h * 0.8333f),
        )
        intersections.forEach { pt ->
            drawLine(crossColor, Offset(pt.x - crossHalf, pt.y), Offset(pt.x + crossHalf, pt.y), crossStroke)
            drawLine(crossColor, Offset(pt.x, pt.y - crossHalf), Offset(pt.x, pt.y + crossHalf), crossStroke)
        }

        // Halftone 6x10 no canto inferior direito
        val dotColor = palette.inkPrimary.copy(alpha = 0.14f)
        val startX = w - 150.dp.toPx()
        val startY = h - 92.dp.toPx()
        for (r in 0 until 6) {
            for (c in 0 until 10) {
                val radius = (2f + (c / 9f) * 3f).dp.toPx()
                drawCircle(
                    color = dotColor,
                    radius = radius,
                    center = Offset(startX + c * 14.dp.toPx(), startY + r * 14.dp.toPx()),
                )
            }
        }
    }
}

@Composable
fun MotifM5SteppedSpectrumBars(
    palette: EditorialPalette,
    elapsedMs: Long,
) {
    val tSec = elapsedMs / 1000f
    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val colCount = 12
        val colW = size.width / colCount
        val h = size.height
        val capStroke = 2.dp.toPx()
        for (i in 0 until colCount) {
            val frac = 0.40f + 0.22f * sin(tSec * 2.2f + i * 0.75f)
            val barH = h * frac
            val topY = h - barH
            val x = i * colW
            drawRect(
                color = palette.bgSecondary.copy(alpha = 0.65f),
                topLeft = Offset(x, topY),
                size = androidx.compose.ui.geometry.Size(colW, barH),
            )
            drawLine(
                color = palette.accentPop,
                start = Offset(x, topY),
                end = Offset(x + colW, topY),
                strokeWidth = capStroke,
            )
        }
    }
}

@Composable
fun MotifM6DiagonalChevronTunnel(
    palette: EditorialPalette,
    elapsedMs: Long,
) {
    val tSec = elapsedMs / 1000f
    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val w = size.width
        val h = size.height
        val shift = (tSec * 90.dp.toPx()) % (w * 0.22f)
        for (i in -1..8) {
            val x = i * (w * 0.20f) - shift
            drawLine(
                color = palette.bgSecondary,
                start = Offset(x + h * 0.32f, 0f),
                end = Offset(x, h),
                strokeWidth = 2.dp.toPx(),
            )
        }
        val step = 24.dp.toPx()
        var y = 80.dp.toPx()
        var idx = 0
        while (y < h - 40.dp.toPx()) {
            val tickW = if (idx % 2 == 0) 16.dp.toPx() else 8.dp.toPx()
            drawLine(
                color = palette.inkPrimary.copy(alpha = 0.25f),
                start = Offset(w - tickW, y),
                end = Offset(w, y),
                strokeWidth = 2.dp.toPx(),
            )
            y += step
            idx++
        }
    }
}

@Composable
fun MotifM7StarburstSealField(
    palette: EditorialPalette,
    elapsedMs: Long,
) {
    val deg = (elapsedMs / 1000f) * 10f
    Canvas(modifier = Modifier.fillMaxSize().clipToBounds()) {
        val w = size.width
        val h = size.height
        val stars = listOf(
            Triple(Offset(w * 0.92f, h * 0.16f), 110.dp.toPx(), 1f),
            Triple(Offset(w * 0.08f, h * 0.54f), 85.dp.toPx(), -1f),
            Triple(Offset(w * 0.88f, h * 0.86f), 95.dp.toPx(), 1f),
        )
        stars.forEach { (center, radius, dir) ->
            rotate(degrees = deg * dir, pivot = center) {
                drawPath(
                    path = buildStarburstPath(center, radius, radius * 0.62f, 16),
                    color = palette.bgSecondary,
                )
            }
        }
    }
}

fun buildStarburstPath(center: Offset, outerR: Float, innerR: Float, points: Int): Path {
    val path = Path()
    for (i in 0 until points * 2) {
        val r = if (i % 2 == 0) outerR else innerR
        val angle = i * Math.PI / points - Math.PI / 2.0
        val x = center.x + (r * cos(angle)).toFloat()
        val y = center.y + (r * sin(angle)).toFloat()
        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    path.close()
    return path
}

// =========================================================================
// HARD OFFSET SHADOW + FALLBACK DE MONOGRAMA EDITORIAL (SEÇÃO 8.1 / 8.2)
// =========================================================================

@Composable
fun HardShadowBox(
    shadowColor: Color,
    borderColor: Color,
    shadowOffset: Dp = 6.dp,
    borderWidth: Dp = 2.dp,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    Box(modifier = modifier) {
        Box(
            modifier = Modifier
                .matchParentSize()
                .offset(x = shadowOffset, y = shadowOffset)
                .background(shadowColor),
        )
        Box(
            modifier = Modifier
                .border(borderWidth, borderColor),
        ) {
            content()
        }
    }
}

@Composable
fun EditorialCoverOrMonogram(
    imageUrl: String?,
    label: String,
    size: Dp,
    accentBg: Color,
    inkColor: Color,
    borderColor: Color,
    shadowColor: Color,
    shadowOffset: Dp = 6.dp,
    borderWidth: Dp = 2.5.dp,
    isCircle: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val initials = label.trim()
        .split(Regex("\\s+"))
        .filter { it.isNotEmpty() }
        .take(2)
        .joinToString("") { it.first().uppercaseChar().toString() }
        .ifEmpty { "N" }

    val shape = if (isCircle) CircleShape else androidx.compose.ui.graphics.RectangleShape

    Box(modifier = modifier.size(size)) {
        if (!isCircle && shadowOffset > 0.dp) {
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .offset(x = shadowOffset, y = shadowOffset)
                    .background(shadowColor),
            )
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(shape)
                .background(accentBg)
                .border(borderWidth, borderColor, shape),
            contentAlignment = Alignment.Center,
        ) {
            // Monograma Editorial Geométrico sempre por baixo como fallback automático
            Canvas(modifier = Modifier.fillMaxSize()) {
                val c = Offset(this.size.width / 2f, this.size.height / 2f)
                drawCircle(
                    color = inkColor.copy(alpha = 0.22f),
                    radius = this.size.minDimension * 0.40f,
                    center = c,
                    style = Stroke(width = 2.dp.toPx()),
                )
                drawCircle(
                    color = inkColor.copy(alpha = 0.22f),
                    radius = this.size.minDimension * 0.24f,
                    center = c,
                    style = Stroke(width = 2.dp.toPx()),
                )
            }
            Text(
                text = initials,
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Black,
                fontSize = (size.value * 0.34f).sp,
                color = inkColor,
            )

            if (!imageUrl.isNullOrBlank()) {
                AsyncImage(
                    model = imageUrl,
                    contentDescription = label,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

// =========================================================================
// BRASÃO VETORIAL PROCEDURAL DO ARQUÉTIPO (SLIDE A-09 — 6 VARIANTES)
// =========================================================================

@Composable
fun ArchetypeCrestCanvas(
    archetypeId: String,
    modifier: Modifier = Modifier,
) {
    val variant = ((archetypeId.hashCode() and 0x7FFFFFFF) % 6)
    val cyan = Color(0xFF00F5D4)
    val pink = Color(0xFFFD59CA)
    val volt = Color(0xFFD9FF00)

    Canvas(modifier = modifier.size(120.dp)) {
        val w = size.width
        val h = size.height
        val c = Offset(w / 2f, h / 2f)
        val stroke3 = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
        val stroke2 = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)

        when (variant) {
            0 -> { // Olho Sônico Radiante
                drawCircle(pink, radius = w * 0.44f, center = c, style = Stroke(2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f))))
                val eye = Path().apply {
                    moveTo(w * 0.12f, c.y)
                    quadraticTo(c.x, h * 0.12f, w * 0.88f, c.y)
                    quadraticTo(c.x, h * 0.88f, w * 0.12f, c.y)
                }
                drawPath(eye, color = cyan, style = stroke3)
                drawCircle(volt, radius = w * 0.14f, center = c)
                drawCircle(Color(0xFF09090B), radius = w * 0.05f, center = c)
            }
            1 -> { // Cometa de Órbita Dupla
                drawCircle(volt, radius = w * 0.15f, center = c)
                rotate(-30f, c) {
                    drawOval(cyan, topLeft = Offset(w * 0.10f, h * 0.34f), size = androidx.compose.ui.geometry.Size(w * 0.80f, h * 0.32f), style = stroke3)
                }
                rotate(30f, c) {
                    drawOval(pink, topLeft = Offset(w * 0.10f, h * 0.34f), size = androidx.compose.ui.geometry.Size(w * 0.80f, h * 0.32f), style = stroke3)
                }
                drawPath(buildStarburstPath(Offset(w * 0.78f, h * 0.22f), 14.dp.toPx(), 4.dp.toPx(), 4), color = volt)
            }
            2 -> { // Prisma de Frequência
                val tri = Path().apply {
                    moveTo(c.x, h * 0.12f)
                    lineTo(w * 0.86f, h * 0.84f)
                    lineTo(w * 0.14f, h * 0.84f)
                    close()
                }
                drawPath(tri, color = cyan, style = stroke3)
                drawLine(Color.White, Offset(0f, h * 0.56f), Offset(w * 0.34f, h * 0.52f), 2.5.dp.toPx())
                val beamColors = listOf(pink, volt, cyan, Color(0xFFFF3B1D), Color.White)
                beamColors.forEachIndexed { idx, col ->
                    drawLine(col, Offset(w * 0.64f, h * 0.52f), Offset(w, h * (0.34f + idx * 0.10f)), 2.5.dp.toPx())
                }
            }
            3 -> { // Vinil Eclipsado
                drawCircle(pink, radius = w * 0.34f, center = c)
                drawCircle(Color(0xFF09090B), radius = w * 0.12f, center = c)
                for (i in 0 until 12) {
                    val a = (i * 30.0) * Math.PI / 180.0
                    val r1 = w * 0.40f
                    val r2 = w * 0.48f
                    drawLine(
                        volt,
                        Offset(c.x + (r1 * cos(a)).toFloat(), c.y + (r1 * sin(a)).toFloat()),
                        Offset(c.x + (r2 * cos(a)).toFloat(), c.y + (r2 * sin(a)).toFloat()),
                        3.dp.toPx(),
                    )
                }
            }
            4 -> { // Bússola da Madrugada
                drawPath(buildStarburstPath(c, w * 0.45f, w * 0.14f, 8), color = cyan, style = stroke2)
                drawCircle(pink, radius = w * 0.18f, center = c)
                drawCircle(Color(0xFF09090B), radius = w * 0.12f, center = Offset(c.x + w * 0.06f, c.y - h * 0.04f))
            }
            else -> { // Chama Estereofônica
                val heights = listOf(0.28f, 0.48f, 0.72f, 0.88f, 0.72f, 0.48f, 0.28f)
                val colors = listOf(pink, cyan, volt, pink, volt, cyan, pink)
                val barW = w / 11f
                heights.forEachIndexed { idx, hf ->
                    val x = w * 0.16f + idx * (barW * 1.15f)
                    val bh = h * hf
                    drawLine(
                        colors[idx],
                        Offset(x, c.y - bh / 2f),
                        Offset(x, c.y + bh / 2f),
                        strokeWidth = barW * 0.7f,
                        cap = StrokeCap.Round,
                    )
                }
            }
        }
    }
}
