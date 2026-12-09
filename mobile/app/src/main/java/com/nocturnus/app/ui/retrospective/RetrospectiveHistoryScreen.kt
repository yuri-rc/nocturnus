package com.nocturnus.app.ui.retrospective

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.nocturnus.app.BuildConfig
import com.nocturnus.app.data.model.RetrospectiveAvailableItem
import com.nocturnus.app.data.model.RetrospectivePayload
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RefreshTracker
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.launch

@Composable
fun RetrospectiveHistoryScreen(
    onBackClick: () -> Unit,
    onOpenRetrospective: (RetrospectivePayload, isDebugMock: Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val repository = AppDependencies.repository
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<RetrospectiveAvailableItem>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    val tracker = remember {
        RefreshTracker(
            domains = setOf(DataDomain.RETROSPECTIVES),
            staleTimeMs = 120_000L,
            bus = AppDependencies.dataInvalidationBus,
        )
    }

    fun loadHistory(silent: Boolean) {
        scope.launch {
            if (!silent && items.isEmpty()) {
                isLoading = true
            }
            val snap = tracker.captureBeforeFetch()
            items = repository.getAvailableRetrospectives().available
            isLoading = false
            tracker.markFetchCompleted(snap)
        }
    }

    LaunchedEffect(Unit) {
        loadHistory(silent = false)
    }

    ObserveScreenRevalidation(
        domains = setOf(DataDomain.RETROSPECTIVES),
        onRevalidate = {
            val isOnline = !AppDependencies.isOfflineInitialized ||
                AppDependencies.reachabilityMonitor.isServerReachable.value
            if (tracker.shouldRevalidate(isOnline)) {
                loadHistory(silent = tracker.hasLoadedOnce)
            }
        },
    )

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clickable(onClick = onBackClick),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.CaretLeftBold),
                    contentDescription = "Voltar",
                    tint = TextPrimary,
                    modifier = Modifier.size(22.dp),
                )
            }
            Text(
                text = "Retrospectivas",
                style = NocturnusTypography.headlineMedium,
                color = TextPrimary,
            )
        }

        if (BuildConfig.DEBUG) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            repository.getDebugMockRetrospective("monthly")?.let {
                                onOpenRetrospective(it, true)
                            }
                        }
                    },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text("Debug: Mock Mensal", color = TextPrimary, style = NocturnusTypography.labelMedium)
                }
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            repository.getDebugMockRetrospective("annual")?.let {
                                onOpenRetrospective(it, true)
                            }
                        }
                    },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text("Debug: Mock Anual", color = TextPrimary, style = NocturnusTypography.labelMedium)
                }
            }
        }

        if (isLoading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Carregando...", style = NocturnusTypography.bodyMedium, color = TextSecondary)
            }
        } else if (items.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        painter = painterResource(NocturnusIcons.ClockBold),
                        contentDescription = null,
                        tint = TextSecondary,
                        modifier = Modifier.size(36.dp),
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Text(
                        text = "Nenhuma retrospectiva gerada ainda.",
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "As retrospectivas mensais chegam todo dia 1º e a anual em dezembro.",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(items, key = { "${it.periodType}-${it.periodKey}" }) { item ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(14.dp))
                            .clickable {
                                scope.launch {
                                    repository.getRetrospective(item.periodType, item.periodKey)?.let { payload ->
                                        if (item.seenAt == null) {
                                            repository.markRetrospectiveSeen(item.periodType, item.periodKey)
                                        }
                                        onOpenRetrospective(payload, false)
                                    }
                                }
                            }
                            .padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (item.periodType == "annual") "ANUAL" else "MENSAL",
                                style = NocturnusTypography.labelSmall,
                                color = BrandPink,
                            )
                            Text(
                                text = item.periodLabel,
                                style = NocturnusTypography.titleLarge,
                                color = TextPrimary,
                            )
                        }
                        Text(
                            text = if (item.seenAt != null) "Vista" else "Nova",
                            style = NocturnusTypography.labelMedium,
                            color = if (item.seenAt != null) TextSecondary else BrandPink,
                        )
                    }
                }
            }
        }
    }
}
