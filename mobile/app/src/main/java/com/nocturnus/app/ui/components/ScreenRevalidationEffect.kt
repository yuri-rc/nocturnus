package com.nocturnus.app.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.data.sync.RevalidationPolicy
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.flow.drop

@Composable
fun ObserveScreenRevalidation(
    domains: Set<DataDomain>,
    onRevalidate: () -> Unit,
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val currentOnRevalidate by rememberUpdatedState(onRevalidate)
    val currentDomains by rememberUpdatedState(domains)

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                currentOnRevalidate()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    LaunchedEffect(lifecycleOwner, currentDomains) {
        var previousSnapshot = AppDependencies.dataInvalidationBus.currentSnapshot()
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            AppDependencies.dataInvalidationBus.snapshot
                .drop(1)
                .collect { nextSnapshot ->
                    val relevant = RevalidationPolicy.hasRelevantInvalidation(
                        domains = currentDomains,
                        lastSeen = previousSnapshot,
                        current = nextSnapshot,
                    )
                    previousSnapshot = nextSnapshot
                    if (relevant) {
                        currentOnRevalidate()
                    }
                }
        }
    }
}
