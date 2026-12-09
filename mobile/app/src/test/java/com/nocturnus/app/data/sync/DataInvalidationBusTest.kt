package com.nocturnus.app.data.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DataInvalidationBusTest {

    @Test
    fun `invalidate updates only target domains without changing globalEpoch`() {
        val bus = DataInvalidationBus()
        val initial = bus.currentSnapshot()
        assertEquals(0L, initial.globalEpoch)

        bus.invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
        val after = bus.currentSnapshot()

        assertEquals(0L, after.globalEpoch)
        assertTrue((after.domainVersions[DataDomain.PLAYLISTS] ?: 0L) > 0L)
        assertTrue((after.domainVersions[DataDomain.LIBRARY] ?: 0L) > 0L)
        assertEquals(null, after.domainVersions[DataDomain.HOME])
    }

    @Test
    fun `invalidateAll increments globalEpoch and all domain versions`() {
        val bus = DataInvalidationBus()
        bus.invalidateAll()
        val snap = bus.currentSnapshot()

        assertEquals(1L, snap.globalEpoch)
        for (domain in DataDomain.entries) {
            assertTrue((snap.domainVersions[domain] ?: 0L) > 0L)
        }
    }

    @Test
    fun `RevalidationPolicy respects staleTime and domain relevance`() {
        val bus = DataInvalidationBus()
        var now = 1_000L
        val tracker = RefreshTracker(
            domains = setOf(DataDomain.HOME, DataDomain.RELEASES),
            staleTimeMs = 45_000L,
            bus = bus,
            clock = { now },
        )

        assertTrue(tracker.shouldRevalidate(isOnline = true))

        val captured = tracker.captureBeforeFetch()
        tracker.markFetchCompleted(captured)

        assertFalse(tracker.shouldRevalidate(isOnline = true))

        // Unrelated domain does not trigger revalidation
        bus.invalidate(DataDomain.BLOCKED_ARTISTS)
        assertFalse(tracker.shouldRevalidate(isOnline = true))

        // Relevant domain triggers revalidation even offline
        bus.invalidate(DataDomain.RELEASES)
        assertTrue(tracker.shouldRevalidate(isOnline = false))
        assertTrue(tracker.shouldRevalidate(isOnline = true))

        // Reset via new fetch
        val captured2 = tracker.captureBeforeFetch()
        tracker.markFetchCompleted(captured2)
        assertFalse(tracker.shouldRevalidate(isOnline = true))

        // Stale time elapsed: online revalidates, offline does not
        now += 45_000L
        assertFalse(tracker.shouldRevalidate(isOnline = false))
        assertTrue(tracker.shouldRevalidate(isOnline = true))
    }

    @Test
    fun `captureBeforeFetch prevents losing in-flight invalidations`() {
        val bus = DataInvalidationBus()
        var now = 10_000L
        val tracker = RefreshTracker(
            domains = setOf(DataDomain.FAVORITES),
            staleTimeMs = 45_000L,
            bus = bus,
            clock = { now },
        )

        val beforeFetch = tracker.captureBeforeFetch()
        // Mutation occurs while GET is in-flight
        bus.invalidate(DataDomain.FAVORITES)
        tracker.markFetchCompleted(beforeFetch)

        // Tracker must still detect that FAVORITES changed while fetch was in-flight
        assertTrue(tracker.shouldRevalidate(isOnline = true))
    }

    @Test
    fun `invalidateAll triggers hasEpochChanged and revalidation`() {
        val bus = DataInvalidationBus()
        val tracker = RefreshTracker(
            domains = setOf(DataDomain.LIBRARY),
            staleTimeMs = 45_000L,
            bus = bus,
            clock = { 1_000L },
        )

        val snap = tracker.captureBeforeFetch()
        tracker.markFetchCompleted(snap)
        assertFalse(tracker.hasEpochChanged())
        assertFalse(tracker.shouldRevalidate(isOnline = true))

        bus.invalidateAll()
        assertTrue(tracker.hasEpochChanged())
        assertTrue(tracker.shouldRevalidate(isOnline = true))
    }
}
