package com.nocturnus.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.TextPrimary

@Composable
fun ProfileAvatar(
    name: String,
    colorHex: String?,
    size: Dp = 112.dp,
    cornerRadius: Dp = 12.dp,
    fontSize: TextUnit = 42.sp,
    isActive: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val bgColor = remember(colorHex) {
        try {
            if (!colorHex.isNullOrBlank()) {
                Color(android.graphics.Color.parseColor(colorHex))
            } else {
                BrandAccentSurface
            }
        } catch (_: Exception) {
            BrandAccentSurface
        }
    }
    val initial = remember(name) {
        val trimmed = name.trim()
        if (trimmed.isNotEmpty()) trimmed.first().uppercaseChar().toString() else "?"
    }
    val shape = RoundedCornerShape(cornerRadius)

    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(bgColor)
            .then(
                if (isActive) {
                    Modifier.border(2.dp, BrandPink, shape)
                } else {
                    Modifier
                }
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initial,
            fontFamily = OutfitFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = fontSize,
            color = TextPrimary,
        )
    }
}
