package com.nocturnus.app.data.offline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class OfflineDownloadAccelerationTest {

    @Test
    fun aggregateProgress_fourConcurrentTracksWithTwoCompleted() {
        val trackIds = (1..10).map { "t$it" }
        val snapshot = TargetStructuralSnapshot(
            targetType = OfflineTargetType.ALBUM,
            hasProfileDownload = true,
            isTargetActive = true,
            trackIds = trackIds,
            downloadedIds = setOf("t1", "t2"),
            downloadingIds = setOf("t3", "t4", "t5", "t6"),
            queuedIds = setOf("t7", "t8", "t9", "t10"),
            failedIds = emptySet(),
        )
        val progressMap = mapOf(
            "t3" to 0.5f,
            "t4" to 0.5f,
            "t5" to 0.5f,
            "t6" to 0.5f,
        )

        val state = OfflineDownloadProgressCalculator.computeTargetState(snapshot, progressMap)
        assertTrue(state is OfflineTargetState.Downloading)
        val downloading = state as OfflineTargetState.Downloading
        assertEquals(2, downloading.completed)
        assertEquals(10, downloading.total)
        assertEquals(0.4f, downloading.aggregateFraction, 0.0001f)
        assertEquals(0.5f, downloading.currentProgress, 0.0001f)
    }

    @Test
    fun aggregateProgress_epWithAllFourTracksAtSeventyFivePercent() {
        val trackIds = listOf("t1", "t2", "t3", "t4")
        val snapshot = TargetStructuralSnapshot(
            targetType = OfflineTargetType.ALBUM,
            hasProfileDownload = true,
            isTargetActive = true,
            trackIds = trackIds,
            downloadedIds = emptySet(),
            downloadingIds = trackIds.toSet(),
            queuedIds = emptySet(),
            failedIds = emptySet(),
        )
        val progressMap = mapOf(
            "t1" to 0.75f,
            "t2" to 0.75f,
            "t3" to 0.75f,
            "t4" to 0.75f,
        )

        val state = OfflineDownloadProgressCalculator.computeTargetState(snapshot, progressMap)
        assertTrue(state is OfflineTargetState.Downloading)
        val downloading = state as OfflineTargetState.Downloading
        assertEquals(0.75f, downloading.aggregateFraction, 0.0001f)
    }

    @Test
    fun computeTargetState_allStateTransitionsAndEmptyArtistFavorites() {
        // NotDownloaded when no profile download
        val notDownloaded = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.PLAYLIST,
                hasProfileDownload = false,
                isTargetActive = false,
                trackIds = listOf("t1"),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = emptySet(),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.NotDownloaded, notDownloaded)

        // ARTIST_FAVORITES empty and inactive -> NotDownloaded
        val emptyArtistFavs = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ARTIST_FAVORITES,
                hasProfileDownload = true,
                isTargetActive = false,
                trackIds = emptyList(),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = emptySet(),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.NotDownloaded, emptyArtistFavs)

        // Queued when inactive target still has queued tracks
        val queued = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ALBUM,
                hasProfileDownload = true,
                isTargetActive = false,
                trackIds = listOf("t1", "t2"),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = setOf("t1", "t2"),
                failedIds = emptySet(),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.Queued, queued)

        // Downloading when active target has queued tracks
        val activeQueued = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ALBUM,
                hasProfileDownload = true,
                isTargetActive = true,
                trackIds = listOf("t1", "t2"),
                downloadedIds = setOf("t1"),
                downloadingIds = emptySet(),
                queuedIds = setOf("t2"),
                failedIds = emptySet(),
            ),
            emptyMap(),
        )
        assertTrue(activeQueued is OfflineTargetState.Downloading)
        assertEquals(0.5f, (activeQueued as OfflineTargetState.Downloading).aggregateFraction, 0.0001f)

        // Partial
        val partial = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ALBUM,
                hasProfileDownload = true,
                isTargetActive = false,
                trackIds = listOf("t1", "t2", "t3"),
                downloadedIds = setOf("t1"),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = setOf("t2"),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.Partial(downloadedCount = 1, totalCount = 3), partial)

        // Failed
        val failed = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ALBUM,
                hasProfileDownload = true,
                isTargetActive = false,
                trackIds = listOf("t1"),
                downloadedIds = emptySet(),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = setOf("t1"),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.Failed, failed)

        // Downloaded
        val downloaded = OfflineDownloadProgressCalculator.computeTargetState(
            TargetStructuralSnapshot(
                targetType = OfflineTargetType.ALBUM,
                hasProfileDownload = true,
                isTargetActive = false,
                trackIds = listOf("t1", "t2"),
                downloadedIds = setOf("t1", "t2"),
                downloadingIds = emptySet(),
                queuedIds = emptySet(),
                failedIds = emptySet(),
            ),
            emptyMap(),
        )
        assertEquals(OfflineTargetState.Downloaded, downloaded)
    }

    @Test
    fun inFlightDeduplication_audioAndExtrasUnderConcurrency() {
        val waiterRegistry = TrackWaiterRegistry()
        val extrasRegistry = InFlightKeyRegistry()
        val threads = 8
        val executor = Executors.newFixedThreadPool(threads)
        val startLatch = CountDownLatch(1)
        val doneLatch = CountDownLatch(threads)
        val audioWinners = AtomicInteger(0)
        val coverWinners = AtomicInteger(0)
        val artistWinners = AtomicInteger(0)
        val lyricsWinners = AtomicInteger(0)

        for (i in 0 until threads) {
            executor.submit {
                startLatch.await()
                if (waiterRegistry.registerWaiter("track_1", "u1:ALBUM:col_$i").isNewInFlight) {
                    audioWinners.incrementAndGet()
                }
                if (extrasRegistry.tryAcquire("cover:album_1")) {
                    coverWinners.incrementAndGet()
                }
                if (extrasRegistry.tryAcquire("artist:artist_1")) {
                    artistWinners.incrementAndGet()
                }
                if (extrasRegistry.tryAcquire("lyrics:t1")) {
                    lyricsWinners.incrementAndGet()
                }
                doneLatch.countDown()
            }
        }
        startLatch.countDown()
        doneLatch.await()
        executor.shutdown()

        assertEquals(1, audioWinners.get())
        assertEquals(threads, waiterRegistry.getWaiters("track_1").size)
        assertEquals(1, coverWinners.get())
        assertEquals(1, artistWinners.get())
        assertEquals(1, lyricsWinners.get())

        extrasRegistry.release("cover:album_1")
        assertFalse(extrasRegistry.isInFlight("cover:album_1"))
        assertTrue(extrasRegistry.tryAcquire("cover:album_1"))
    }

    @Test
    fun multiCollectionCancellation_onlyCancelsWhenLastWaiterRemoved() {
        val registry = TrackWaiterRegistry()
        val regA = registry.registerWaiter("track1", "u1:ALBUM:targetA")
        assertTrue(regA.isNewInFlight)
        val regB = registry.registerWaiter("track1", "u1:PLAYLIST:targetB")
        assertFalse(regB.isNewInFlight)
        assertEquals(regA.attemptId, regB.attemptId)

        // Cancel targetA: targetB still waits -> should NOT cancel HTTP call
        val cancelledAfterA = registry.cancelTarget("u1:ALBUM:targetA")
        assertTrue(cancelledAfterA.isEmpty())
        assertTrue(registry.hasActiveWaiters("track1"))
        assertTrue(registry.hasActiveWaiters("track1", regA.attemptId))

        // Cancel targetB: no waiters left -> SHOULD cancel HTTP call
        val cancelledAfterB = registry.cancelTarget("u1:PLAYLIST:targetB")
        assertEquals(setOf("track1"), cancelledAfterB)
        assertFalse(registry.hasActiveWaiters("track1"))
        assertFalse(registry.hasActiveWaiters("track1", regA.attemptId))
    }

    @Test
    fun staleAttemptCompletion_doesNotClobberNewerAttempt() {
        val registry = TrackWaiterRegistry()
        val attempt1 = registry.registerWaiter("track1", "u1:ALBUM:targetA")
        assertTrue(attempt1.isNewInFlight)

        val cancelled = registry.cancelTarget("u1:ALBUM:targetA")
        assertEquals(setOf("track1"), cancelled)

        val attempt2 = registry.registerWaiter("track1", "u1:PLAYLIST:targetB")
        assertTrue(attempt2.isNewInFlight)
        assertTrue(attempt2.attemptId > attempt1.attemptId)

        val staleWaiters = registry.completeTrack("track1", attempt1.attemptId)
        assertTrue(staleWaiters.isEmpty())
        assertFalse(registry.hasActiveWaiters("track1", attempt1.attemptId))
        assertTrue(registry.hasActiveWaiters("track1", attempt2.attemptId))
        assertEquals(setOf("u1:PLAYLIST:targetB"), registry.getWaiters("track1"))
    }

    @Test
    fun progressThrottle_respectsIntervalDeltaAndCompletion() {
        // First emit always passes
        assertTrue(
            OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = 0L,
                nowMs = 1000L,
                lastProgress = 0f,
                newProgress = 0.005f,
            )
        )

        // Too soon and delta < 2% -> ignored
        assertFalse(
            OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = 1000L,
                nowMs = 1050L,
                lastProgress = 0.20f,
                newProgress = 0.21f,
            )
        )

        // Interval >= 200ms -> emitted even if delta < 2%
        assertTrue(
            OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = 1000L,
                nowMs = 1200L,
                lastProgress = 0.20f,
                newProgress = 0.205f,
            )
        )

        // Delta >= 2% -> emitted even if interval < 200ms
        assertTrue(
            OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = 1000L,
                nowMs = 1050L,
                lastProgress = 0.20f,
                newProgress = 0.225f,
            )
        )

        // Completion (1f) always emitted
        assertTrue(
            OfflineDownloadProgressCalculator.shouldEmitProgress(
                lastEmitMs = 1000L,
                nowMs = 1001L,
                lastProgress = 0.995f,
                newProgress = 1f,
            )
        )
    }
}
