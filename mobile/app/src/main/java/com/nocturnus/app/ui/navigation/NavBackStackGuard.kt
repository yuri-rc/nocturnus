package com.nocturnus.app.ui.navigation

import androidx.lifecycle.Lifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController

object NavBackStackGuard {
    fun canHandleNavigationEvent(entryState: Lifecycle.State): Boolean {
        return entryState.isAtLeast(Lifecycle.State.RESUMED)
    }

    fun canHandleBack(
        entryState: Lifecycle.State,
        hasPreviousEntry: Boolean,
    ): Boolean {
        return entryState.isAtLeast(Lifecycle.State.RESUMED) && hasPreviousEntry
    }
}

fun NavHostController.safePopBackStack(entry: NavBackStackEntry): Boolean {
    if (!NavBackStackGuard.canHandleBack(entry.lifecycle.currentState, previousBackStackEntry != null)) {
        return false
    }
    return popBackStack()
}

fun NavHostController.safeNavigate(entry: NavBackStackEntry, route: String) {
    if (!NavBackStackGuard.canHandleNavigationEvent(entry.lifecycle.currentState)) {
        return
    }
    navigate(route)
}
