package com.nocturnus.app.ui.components.offline

import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink

@Composable
fun OfflineStatusIcon(
    isDownloaded: Boolean,
    isDownloading: Boolean = false,
    progress: Float? = null,
    modifier: Modifier = Modifier,
    size: Dp = 14.dp,
) {
    when {
        isDownloading -> {
            if (progress != null) {
                CircularProgressIndicator(
                    progress = { progress.coerceIn(0.05f, 1f) },
                    modifier = modifier.size(size),
                    strokeWidth = 1.5.dp,
                    color = BrandPink,
                    trackColor = BorderSubtle,
                )
            } else {
                CircularProgressIndicator(
                    modifier = modifier.size(size),
                    strokeWidth = 1.5.dp,
                    color = BrandPink.copy(alpha = 0.65f),
                    trackColor = BorderSubtle,
                )
            }
        }
        isDownloaded -> {
            Icon(
                painter = painterResource(NocturnusIcons.CheckCircleBold),
                contentDescription = "Baixado neste dispositivo",
                tint = BrandPink,
                modifier = modifier.size(size),
            )
        }
    }
}
