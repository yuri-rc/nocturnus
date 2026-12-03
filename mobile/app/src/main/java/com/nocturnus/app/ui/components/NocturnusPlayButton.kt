package com.nocturnus.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.PlayButtonIconDark
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@Composable
fun NocturnusPlayButton(
    isPlaying: Boolean,
    onClick: () -> Unit,
    enabled: Boolean = true,
    size: Dp = 48.dp,
    iconSize: Dp = 28.dp,
    showStopWhenDisabled: Boolean = false,
    modifier: Modifier = Modifier
) {
    val backgroundColor = if (enabled) TextPrimary else TextSecondary
    val iconRes = when {
        !enabled && showStopWhenDisabled -> NocturnusIcons.SquareFill
        isPlaying -> NocturnusIcons.PauseFill
        else -> NocturnusIcons.PlayFill
    }

    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(backgroundColor)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = if (isPlaying) "Pausar" else "Reproduzir",
            tint = PlayButtonIconDark,
            modifier = Modifier.size(iconSize)
        )
    }
}
