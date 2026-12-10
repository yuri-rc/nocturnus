package com.nocturnus.app.ui.navigation

import androidx.lifecycle.Lifecycle
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NavBackStackGuardTest {

    @Test
    fun `canHandleNavigationEvent allows only RESUMED state`() {
        assertTrue(NavBackStackGuard.canHandleNavigationEvent(Lifecycle.State.RESUMED))

        assertFalse(NavBackStackGuard.canHandleNavigationEvent(Lifecycle.State.STARTED))
        assertFalse(NavBackStackGuard.canHandleNavigationEvent(Lifecycle.State.CREATED))
        assertFalse(NavBackStackGuard.canHandleNavigationEvent(Lifecycle.State.INITIALIZED))
        assertFalse(NavBackStackGuard.canHandleNavigationEvent(Lifecycle.State.DESTROYED))
    }

    @Test
    fun `canHandleBack allows only RESUMED state with previous entry`() {
        assertTrue(
            NavBackStackGuard.canHandleBack(
                entryState = Lifecycle.State.RESUMED,
                hasPreviousEntry = true,
            ),
        )
    }

    @Test
    fun `canHandleBack blocks when no previous entry exists even if RESUMED`() {
        assertFalse(
            NavBackStackGuard.canHandleBack(
                entryState = Lifecycle.State.RESUMED,
                hasPreviousEntry = false,
            ),
        )
    }

    @Test
    fun `canHandleBack blocks all non-RESUMED states even with previous entry`() {
        val nonResumedStates = listOf(
            Lifecycle.State.STARTED,
            Lifecycle.State.CREATED,
            Lifecycle.State.INITIALIZED,
            Lifecycle.State.DESTROYED,
        )

        for (state in nonResumedStates) {
            assertFalse(
                "Expected false for state=$state with hasPreviousEntry=true",
                NavBackStackGuard.canHandleBack(entryState = state, hasPreviousEntry = true),
            )
            assertFalse(
                "Expected false for state=$state with hasPreviousEntry=false",
                NavBackStackGuard.canHandleBack(entryState = state, hasPreviousEntry = false),
            )
        }
    }
}
