package com.nocturnus.app.ui.components.offline

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.launch

@Composable
fun OfflineModeBanner(
    modifier: Modifier = Modifier,
    onReconnected: (() -> Unit)? = null,
) {
    if (!AppDependencies.isOfflineInitialized) return

    val isReachable by AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    val isSyncing by AppDependencies.outboxManager.isSyncing.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()

    val showBanner = !isReachable || isSyncing

    AnimatedVisibility(
        visible = showBanner,
        enter = expandVertically() + fadeIn(),
        exit = shrinkVertically() + fadeOut(),
    ) {
        val message = if (!isReachable) "Modo offline" else "Sincronizando..."
        Box(
            modifier = modifier
                .fillMaxWidth()
                .height(28.dp)
                .background(SurfaceElevated)
                .then(
                    if (!isReachable) {
                        Modifier.clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) {
                            scope.launch {
                                val ok = AppDependencies.reachabilityMonitor.checkNow(force = true)
                                if (ok) {
                                    AppDependencies.outboxManager.flushIfOnline()
                                    onReconnected?.invoke()
                                }
                            }
                        }
                    } else {
                        Modifier
                    }
                )
                .padding(horizontal = 12.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = message,
                style = NocturnusTypography.labelSmall,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
