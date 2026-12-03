package com.nocturnus.app.ui.retrospective

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.OutfitFontFamily
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun RetrospectiveBannerCard(
    highlight: RetrospectiveHighlight,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    totalMinutes: Int? = null,
) {
    val isAnnual = highlight.periodType == "annual"
    val borderColor = if (isAnnual) Color(0xFFD9FF00) else Color(0xFFFD59CA)
    val panelColor = if (isAnnual) Color(0xFFD9FF00) else Color(0xFFFD59CA)
    val eyebrowBg = if (isAnnual) Color(0xFFFD59CA) else Color(0xFFD9FF00)
    val ctaShadowColor = if (isAnnual) Color(0xFFFD59CA) else Color.White

    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()
    val ctaShadowOffset by animateDpAsState(
        targetValue = if (isPressed) 6.dp else 4.dp,
        animationSpec = tween(120),
        label = "cta_shadow_offset",
    )
    val ctaTranslate by animateDpAsState(
        targetValue = if (isPressed) (-2).dp else 0.dp,
        animationSpec = tween(120),
        label = "cta_translate",
    )

    val infiniteTransition = rememberInfiniteTransition(label = "banner_motion")
    val spinAngle by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isAnnual) 24000 else 30000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "banner_spin",
    )
    val marqueeFraction by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 7000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "banner_marquee",
    )

    val shape = RoundedCornerShape(20.dp)

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(152.dp)
            .clip(shape)
            .background(Color(0xFF09090B))
            .border(width = 2.dp, color = borderColor, shape = shape)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                onClick = onClick,
            ),
    ) {
        // Camada 1: Grade suíça + painel diagonal + vinil / estrelas
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height

            // Grade sutil na base escura
            val gridStep = 44.dp.toPx()
            var gx = gridStep
            while (gx < w) {
                drawLine(
                    color = Color.White.copy(alpha = 0.06f),
                    start = Offset(gx, 0f),
                    end = Offset(gx, h),
                    strokeWidth = 1.dp.toPx(),
                )
                gx += gridStep
            }
            var gy = gridStep
            while (gy < h) {
                drawLine(
                    color = Color.White.copy(alpha = 0.06f),
                    start = Offset(0f, gy),
                    end = Offset(w, gy),
                    strokeWidth = 1.dp.toPx(),
                )
                gy += gridStep
            }

            // Painel direito diagonal (0.64 topo -> 0.52 base)
            val panelPath = Path().apply {
                moveTo(w * 0.64f, 0f)
                lineTo(w, 0f)
                lineTo(w, h)
                lineTo(w * 0.52f, h)
                close()
            }
            drawPath(panelPath, color = panelColor)

            if (isAnnual) {
                val center = Offset(w + 22.dp.toPx(), h * 0.5f)
                val vinylRadius = 110.dp.toPx()
                rotate(degrees = spinAngle, pivot = center) {
                    drawCircle(color = Color(0xFF09090B), radius = vinylRadius, center = center)
                    drawCircle(
                        color = Color(0xFF22222A),
                        radius = vinylRadius * 0.80f,
                        center = center,
                        style = Stroke(width = 1.5.dp.toPx()),
                    )
                    drawCircle(
                        color = Color(0xFF22222A),
                        radius = vinylRadius * 0.60f,
                        center = center,
                        style = Stroke(width = 1.5.dp.toPx()),
                    )
                    drawCircle(color = Color(0xFFFD59CA), radius = vinylRadius * 0.25f, center = center)
                    drawCircle(color = Color(0xFF09090B), radius = 6.dp.toPx(), center = center)
                }
            } else {
                val starCenter1 = Offset(w * 0.90f, h * 0.34f)
                val starCenter2 = Offset(w * 0.72f, h * 0.86f)
                rotate(degrees = spinAngle, pivot = starCenter1) {
                    drawPath(
                        path = buildStarPath(starCenter1, 66.dp.toPx(), 40.dp.toPx(), 16),
                        color = Color(0xFF521A41),
                    )
                }
                rotate(degrees = -spinAngle, pivot = starCenter2) {
                    drawPath(
                        path = buildStarPath(starCenter2, 38.dp.toPx(), 23.dp.toPx(), 16),
                        color = Color(0xFF521A41),
                    )
                }
            }
        }

        // Fita Marquee na costura diagonal (-74deg para acompanhar a linha 64%->52%)
        Box(
            modifier = Modifier
                .align(Alignment.Center)
                .offset(x = 28.dp)
                .graphicsLayer { rotationZ = -74f }
                .width(220.dp)
                .height(20.dp)
                .background(Color.White)
                .border(1.dp, Color(0xFF09090B))
                .clipToBounds(),
            contentAlignment = Alignment.CenterStart,
        ) {
            Text(
                text = "NOCTURNUS • RETROSPECTIVA • PLAY • NOCTURNUS • RETROSPECTIVA • PLAY •",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Black,
                fontSize = 9.sp,
                letterSpacing = 0.8.sp,
                color = Color(0xFF09090B),
                maxLines = 1,
                softWrap = false,
                modifier = Modifier.graphicsLayer {
                    translationX = -marqueeFraction * 180.dp.toPx()
                },
            )
        }

        // Conteúdo principal
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp, vertical = 16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = Modifier
                    .weight(0.58f)
                    .fillMaxHeight(),
                verticalArrangement = Arrangement.Center,
            ) {
                Box(
                    modifier = Modifier
                        .graphicsLayer { rotationZ = -2f }
                        .background(eyebrowBg)
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                ) {
                    Text(
                        text = if (isAnnual) {
                            "RETROSPECTIVA ${highlight.periodLabel.uppercase()}"
                        } else {
                            "SEU MÊS NO SOM • ${highlight.periodLabel.uppercase()}"
                        },
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Black,
                        fontSize = 10.sp,
                        letterSpacing = 0.8.sp,
                        color = Color(0xFF09090B),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Text(
                    text = if (isAnnual) {
                        "SEU ANO JÁ TEM TRILHA OFICIAL."
                    } else {
                        "O QUE NÃO SAIU DO SEU FONE."
                    },
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 21.sp,
                    lineHeight = 21.sp,
                    letterSpacing = (-0.4).sp,
                    color = Color.White,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 8.dp, end = 8.dp),
                )

                Text(
                    text = if (totalMinutes != null && totalMinutes > 0) {
                        "$totalMinutes min de música e zero arrependimento."
                    } else {
                        "Dê play nos seus vícios, recordes e viradas."
                    },
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Medium,
                    fontSize = 12.sp,
                    color = Color(0xFFC8C8D4),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 5.dp),
                )
            }

            // Botão CTA Brutalista com sombra dura
            Box(
                modifier = Modifier
                    .weight(0.38f),
                contentAlignment = Alignment.CenterEnd,
            ) {
                Box(
                    modifier = Modifier
                        .offset(x = ctaTranslate, y = ctaTranslate),
                ) {
                    // Sombra sólida dura atrás
                    Box(
                        modifier = Modifier
                            .matchParentSize()
                            .offset(x = ctaShadowOffset, y = ctaShadowOffset)
                            .clip(CircleShape)
                            .background(ctaShadowColor),
                    )
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(Color(0xFF09090B))
                            .border(2.dp, Color(0xFF09090B), CircleShape)
                            .padding(horizontal = 15.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.PlayFill),
                            contentDescription = "Assistir retrospectiva",
                            tint = Color.White,
                            modifier = Modifier.size(13.dp),
                        )
                        Text(
                            text = "ASSISTIR",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp,
                            letterSpacing = 0.9.sp,
                            color = Color.White,
                        )
                    }
                }
            }
        }
    }
}

private fun buildStarPath(center: Offset, outerR: Float, innerR: Float, points: Int): Path {
    val path = Path()
    for (i in 0 until points * 2) {
        val r = if (i % 2 == 0) outerR else innerR
        val angle = (i * Math.PI / points - Math.PI / 2.0)
        val x = center.x + (r * cos(angle)).toFloat()
        val y = center.y + (r * sin(angle)).toFloat()
        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
    }
    path.close()
    return path
}
