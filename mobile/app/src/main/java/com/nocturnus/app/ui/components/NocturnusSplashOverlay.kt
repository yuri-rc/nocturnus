package com.nocturnus.app.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.nocturnus.app.R
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import kotlinx.coroutines.delay

private val UnlitNeonTubeColor = Color(0xFF282828)

/**
 * Fullscreen splash overlay that simulates a neon sign flickering before lighting up.
 * Keeps an unlit dark silhouette visible underneath so the flicker reads as a powered-off
 * fixture rather than a blinking image.
 */
@Composable
fun NocturnusSplashOverlay(
    onFinished: () -> Unit,
    modifier: Modifier = Modifier
) {
    val neonIntensity = remember { Animatable(0f) }
    val overlayAlpha = remember { Animatable(1f) }
    val interactionSource = remember { MutableInteractionSource() }

    LaunchedEffect(Unit) {
        // Hold unlit tube briefly so the off-state is clearly perceived
        delay(220L)

        // Ignition flicker sequence
        neonIntensity.animateTo(0.42f, tween(50, easing = LinearEasing))
        neonIntensity.animateTo(0.05f, tween(70, easing = LinearEasing))
        delay(85L)

        neonIntensity.animateTo(0.78f, tween(45, easing = LinearEasing))
        neonIntensity.animateTo(0.12f, tween(60, easing = LinearEasing))
        neonIntensity.animateTo(0.55f, tween(40, easing = LinearEasing))
        neonIntensity.animateTo(0.16f, tween(65, easing = LinearEasing))
        delay(65L)

        // Final power-on with a tiny micro-dip before stabilizing
        neonIntensity.animateTo(1f, tween(130, easing = FastOutSlowInEasing))
        neonIntensity.animateTo(0.74f, tween(45, easing = LinearEasing))
        neonIntensity.animateTo(1f, tween(90, easing = FastOutSlowInEasing))

        // Hold fully lit, then fade out to reveal the app
        delay(360L)
        overlayAlpha.animateTo(0f, tween(280, easing = FastOutSlowInEasing))
        onFinished()
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .graphicsLayer { alpha = overlayAlpha.value }
            .background(BackgroundBase)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                onClick = {}
            ),
        contentAlignment = Alignment.Center
    ) {
        val intensity = neonIntensity.value.coerceIn(0f, 1f)

        Box(
            modifier = Modifier.size(136.dp),
            contentAlignment = Alignment.Center
        ) {
            // Ambient neon glow behind the sign
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        scaleX = 1.85f
                        scaleY = 1.85f
                    }
            ) {
                if (intensity > 0.01f) {
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                BrandPink.copy(alpha = 0.36f * intensity),
                                BrandPurple.copy(alpha = 0.16f * intensity),
                                Color.Transparent
                            )
                        )
                    )
                }
            }

            // Unlit neon tube base (always visible)
            Image(
                painter = painterResource(id = R.drawable.ic_nocturnus_logomark),
                contentDescription = null,
                colorFilter = ColorFilter.tint(UnlitNeonTubeColor),
                modifier = Modifier.fillMaxSize()
            )

            // Lit neon layer driven by flicker intensity
            Image(
                painter = painterResource(id = R.drawable.ic_nocturnus_logomark),
                contentDescription = null,
                colorFilter = ColorFilter.tint(BrandPink),
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { alpha = intensity }
            )
        }
    }
}
