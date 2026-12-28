package com.nocturnus.app.player

import com.nocturnus.app.data.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class QueueWindowSyncTest {

    private fun track(id: String): Track = Track(id = id, title = "Track $id")

    @Test
    fun computeWindow_returnsNullForEmptyOrOutOfBounds() {
        assertNull(QueueWindowSync.computeWindow(queueSize = 0, currentIndex = 0))
        assertNull(QueueWindowSync.computeWindow(queueSize = 10, currentIndex = -1))
        assertNull(QueueWindowSync.computeWindow(queueSize = 10, currentIndex = 10))
    }

    @Test
    fun computeWindow_returnsFullQueueUpTo50Tracks() {
        val small = QueueWindowSync.computeWindow(queueSize = 12, currentIndex = 5)
        assertEquals(QueueWindow(start = 0, endExclusive = 12, currentIndexInWindow = 5), small)

        val boundary = QueueWindowSync.computeWindow(queueSize = 50, currentIndex = 49)
        assertEquals(QueueWindow(start = 0, endExclusive = 50, currentIndexInWindow = 49), boundary)
    }

    @Test
    fun computeWindow_slidesProperlyAbove50Tracks() {
        val atStart = QueueWindowSync.computeWindow(queueSize = 100, currentIndex = 0)
        assertEquals(QueueWindow(start = 0, endExclusive = 30, currentIndexInWindow = 0), atStart)

        val inMiddle = QueueWindowSync.computeWindow(queueSize = 100, currentIndex = 25)
        assertEquals(QueueWindow(start = 15, endExclusive = 55, currentIndexInWindow = 10), inMiddle)

        val nearEnd = QueueWindowSync.computeWindow(queueSize = 100, currentIndex = 95)
        assertEquals(QueueWindow(start = 85, endExclusive = 100, currentIndexInWindow = 10), nearEnd)
    }

    @Test
    fun resolveQueueIndex_disambiguatesDuplicatesUsingWindowOffset() {
        val ids = listOf("a", "b", "a", "c", "a")
        val resolvedSecond = QueueWindowSync.resolveQueueIndex(
            queueIds = ids,
            exoWindowStartIndex = 0,
            exoCurrentIndex = 2,
            mediaId = "a",
        )
        assertEquals(2, resolvedSecond)

        val resolvedWithOffset = QueueWindowSync.resolveQueueIndex(
            queueIds = ids,
            exoWindowStartIndex = 2,
            exoCurrentIndex = 2,
            mediaId = "a",
        )
        assertEquals(4, resolvedWithOffset)
    }

    @Test
    fun resolveQueueIndex_fallsBackAndDetectsRemovedTrack() {
        val ids = listOf("t1", "t2", "t3")
        val fallback = QueueWindowSync.resolveQueueIndex(
            queueIds = ids,
            exoWindowStartIndex = 0,
            exoCurrentIndex = 0,
            mediaId = "t3",
        )
        assertEquals(2, fallback)

        val removed = QueueWindowSync.resolveQueueIndex(
            queueIds = ids,
            exoWindowStartIndex = 0,
            exoCurrentIndex = 1,
            mediaId = "removed-id",
        )
        assertEquals(-1, removed)
    }

    @Test
    fun shouldSlideWindow_respectsThresholdAndWindowEdges() {
        assertFalse(QueueWindowSync.shouldSlideWindow(queueSize = 50, windowStart = 0, windowSize = 50, currentQueueIndex = 49))
        assertFalse(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 0, windowSize = 30, currentQueueIndex = 0))
        assertFalse(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 15, windowSize = 40, currentQueueIndex = 30))

        // Menos de 5 faixas restantes e ainda há faixas na fila após a janela
        assertTrue(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 0, windowSize = 30, currentQueueIndex = 25))
        // Já no fim real da fila: não precisa deslizar
        assertFalse(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 70, windowSize = 30, currentQueueIndex = 98))
        // Perto do início da janela com faixas anteriores disponíveis
        assertTrue(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 15, windowSize = 40, currentQueueIndex = 16))
        // Fora da janela atual
        assertTrue(QueueWindowSync.shouldSlideWindow(queueSize = 100, windowStart = 15, windowSize = 40, currentQueueIndex = 60))
    }

    @Test
    fun buildShuffledQueue_keepsCurrentAtZeroWithoutLosingOrDuplicatingItems() {
        val original = (1..8).map { track("t$it") }
        val shuffled = QueueWindowSync.buildShuffledQueue(original, currentIndex = 3, random = Random(42))

        assertEquals(original.size, shuffled.size)
        assertEquals("t4", shuffled.first().id)
        assertEquals(original.map { it.id }.sorted(), shuffled.map { it.id }.sorted())
    }

    @Test
    fun restoreUnshuffledQueue_preservesRemovalsAdditionsAndDuplicates() {
        val original = listOf(track("a"), track("b"), track("c"), track("d"), track("a"))
        // Durante o shuffle: "b" foi removida, uma das "a" foi removida e "e" foi adicionada
        val currentDuringShuffle = listOf(track("c"), track("a"), track("d"), track("e"))

        val (restored, newIdx) = QueueWindowSync.restoreUnshuffledQueue(
            originalSnapshot = original,
            currentQueue = currentDuringShuffle,
            currentTrackId = "c",
        )

        assertEquals(listOf("a", "c", "d", "e"), restored.map { it.id })
        assertEquals(1, newIdx)
    }

    @Test
    fun insertPlayNext_insertsSingleAndMultiplePreservingOrder() {
        val base = listOf(track("t1"), track("t2"), track("t3"))

        val single = QueueWindowSync.insertPlayNext(base, currentIndex = 0, incoming = listOf(track("x1")))
        assertEquals(listOf("t1", "x1", "t2", "t3"), single.queue.map { it.id })
        assertEquals(0, single.currentIndex)
        assertEquals(1, single.insertedCount)

        val block = QueueWindowSync.insertPlayNext(
            base,
            currentIndex = 1,
            incoming = listOf(track("a"), track("b"), track("a")),
        )
        assertEquals(listOf("t1", "t2", "a", "b", "t3"), block.queue.map { it.id })
        assertEquals(1, block.currentIndex)
        assertEquals(2, block.insertedCount)
    }

    @Test
    fun insertPlayNext_consecutiveCallsPlaceLatestImmediatelyNext() {
        val base = listOf(track("t1"), track("t2"), track("t3"))
        val first = QueueWindowSync.insertPlayNext(base, currentIndex = 0, incoming = listOf(track("x1")))
        val second = QueueWindowSync.insertPlayNext(first.queue, currentIndex = first.currentIndex, incoming = listOf(track("x2")))

        assertEquals(listOf("t1", "x2", "x1", "t2", "t3"), second.queue.map { it.id })
        assertEquals(0, second.currentIndex)
    }

    @Test
    fun insertPlayNext_movesExistingLaterOrEarlierTrackAndAdjustsCurrentIndex() {
        val base = listOf(track("t1"), track("t2"), track("t3"), track("t4"))

        // Faixa já presente mais adiante na fila vai para currentIndex + 1 sem duplicar
        val movedForward = QueueWindowSync.insertPlayNext(base, currentIndex = 0, incoming = listOf(track("t4")))
        assertEquals(listOf("t1", "t4", "t2", "t3"), movedForward.queue.map { it.id })
        assertEquals(0, movedForward.currentIndex)

        // Faixa já tocada antes de currentIndex desloca currentIndex corretamente
        val movedFromPast = QueueWindowSync.insertPlayNext(base, currentIndex = 2, incoming = listOf(track("t1")))
        assertEquals(listOf("t2", "t3", "t1", "t4"), movedFromPast.queue.map { it.id })
        assertEquals(1, movedFromPast.currentIndex)
        assertEquals("t3", movedFromPast.queue[movedFromPast.currentIndex].id)
    }

    @Test
    fun insertPlayNext_handlesEmptyQueueAndCurrentTrackNoOp() {
        val fromEmpty = QueueWindowSync.insertPlayNext(emptyList(), currentIndex = 0, incoming = listOf(track("x1"), track("x2")))
        assertEquals(listOf("x1", "x2"), fromEmpty.queue.map { it.id })
        assertEquals(0, fromEmpty.currentIndex)
        assertEquals(2, fromEmpty.insertedCount)

        val base = listOf(track("t1"), track("t2"))
        val sameCurrent = QueueWindowSync.insertPlayNext(base, currentIndex = 0, incoming = listOf(track("t1")))
        assertEquals(listOf("t1", "t2"), sameCurrent.queue.map { it.id })
        assertEquals(0, sameCurrent.insertedCount)
    }

    @Test
    fun insertPlayNext_staysNextDuringShuffleAndAfterUnshuffle() {
        val original = listOf(track("a"), track("b"), track("c"), track("d"))
        val shuffled = QueueWindowSync.buildShuffledQueue(original, currentIndex = 2, random = Random(7))
        assertEquals("c", shuffled.first().id)

        val updatedShuffled = QueueWindowSync.insertPlayNext(shuffled, currentIndex = 0, incoming = listOf(track("x")))
        assertEquals("x", updatedShuffled.queue[1].id)

        val snapIdx = original.indexOfFirst { it.id == "c" }
        val updatedSnapshot = QueueWindowSync.insertPlayNext(original, currentIndex = snapIdx, incoming = listOf(track("x"))).queue
        val (restored, restoredIdx) = QueueWindowSync.restoreUnshuffledQueue(
            originalSnapshot = updatedSnapshot,
            currentQueue = updatedShuffled.queue,
            currentTrackId = "c",
        )
        assertEquals("c", restored[restoredIdx].id)
        assertEquals("x", restored[restoredIdx + 1].id)
    }

    @Test
    fun insertAddToQueue_handlesEmptyQueueAndFifoOrdering() {
        val fromEmpty = QueueWindowSync.insertAddToQueue(
            queue = emptyList(),
            currentIndex = -1,
            manualQueueCount = 0,
            incoming = listOf(track("x1"), track("x2")),
        )
        assertEquals(listOf("x1", "x2"), fromEmpty.queue.map { it.id })
        assertEquals(0, fromEmpty.currentIndex)
        assertEquals(0, fromEmpty.manualQueueCount)
        assertEquals(2, fromEmpty.insertedCount)

        val base = listOf(track("A"), track("B"), track("C"))
        val r1 = QueueWindowSync.insertAddToQueue(base, 0, 0, listOf(track("X1")))
        val r2 = QueueWindowSync.insertAddToQueue(r1.queue, r1.currentIndex, r1.manualQueueCount, listOf(track("X2")))

        assertEquals(listOf("A", "X1", "X2", "B", "C"), r2.queue.map { it.id })
        assertEquals(2, r2.manualQueueCount)
        assertEquals(0, r2.currentIndex)
    }

    @Test
    fun combinedAddToQueueAndPlayNext_producesExactPriorityOrder() {
        val base = listOf(track("current"), track("album2"), track("album3"))
        var r = QueueWindowSync.insertAddToQueue(base, 0, 0, listOf(track("X1")))
        r = QueueWindowSync.insertAddToQueue(r.queue, r.currentIndex, r.manualQueueCount, listOf(track("X2")))
        r = QueueWindowSync.insertPlayNext(r.queue, r.currentIndex, listOf(track("U1")), r.manualQueueCount)
        r = QueueWindowSync.insertAddToQueue(r.queue, r.currentIndex, r.manualQueueCount, listOf(track("X3")))
        r = QueueWindowSync.insertPlayNext(r.queue, r.currentIndex, listOf(track("U2")), r.manualQueueCount)

        assertEquals(
            listOf("current", "U2", "U1", "X1", "X2", "X3", "album2", "album3"),
            r.queue.map { it.id },
        )
        assertEquals(0, r.currentIndex)
        assertEquals(5, r.manualQueueCount)
    }

    @Test
    fun insertAddToQueue_deduplicatesAndMovesExistingTracks() {
        val base = listOf(track("A"), track("X1"), track("X2"), track("B"), track("C"))
        val pulled = QueueWindowSync.insertAddToQueue(base, 0, 2, listOf(track("C"), track("C")))
        assertEquals(listOf("A", "X1", "X2", "C", "B"), pulled.queue.map { it.id })
        assertEquals(3, pulled.manualQueueCount)
        assertEquals(1, pulled.insertedCount)

        val rotated = QueueWindowSync.insertAddToQueue(pulled.queue, pulled.currentIndex, pulled.manualQueueCount, listOf(track("X1")))
        assertEquals(listOf("A", "X2", "C", "X1", "B"), rotated.queue.map { it.id })
        assertEquals(3, rotated.manualQueueCount)

        val sameCurrent = QueueWindowSync.insertAddToQueue(rotated.queue, 0, 3, listOf(track("A")))
        assertEquals(0, sameCurrent.insertedCount)
        assertEquals(3, sameCurrent.manualQueueCount)
    }

    @Test
    fun adjustManualQueueHelpers_coverTransitionsRemovalsMovesAndClear() {
        // index change
        assertEquals(1, QueueWindowSync.adjustManualQueueOnIndexChange(0, 1, 2, 5))
        assertEquals(0, QueueWindowSync.adjustManualQueueOnIndexChange(0, 2, 2, 5))
        assertEquals(0, QueueWindowSync.adjustManualQueueOnIndexChange(2, 1, 2, 5))

        // remove
        assertEquals(1, QueueWindowSync.adjustManualQueueOnRemove(0, 1, 2, 5))
        assertEquals(1, QueueWindowSync.adjustManualQueueOnRemove(0, 0, 2, 5))
        assertEquals(2, QueueWindowSync.adjustManualQueueOnRemove(0, 4, 2, 5))

        // move
        assertEquals(1, QueueWindowSync.adjustManualQueueOnMove(0, 0, 1, 4, 2, 5))
        assertEquals(3, QueueWindowSync.adjustManualQueueOnMove(0, 0, 3, 1, 2, 5))
        assertEquals(2, QueueWindowSync.adjustManualQueueOnMove(0, 0, 1, 2, 2, 5))
        assertEquals(2, QueueWindowSync.adjustManualQueueOnMove(0, 0, 3, 4, 2, 5))

        // clear
        val cleared = QueueWindowSync.clearManualQueueItems(
            listOf(track("P0"), track("A"), track("X1"), track("X2"), track("B")),
            currentIndex = 1,
            manualQueueCount = 2,
        )
        assertEquals(listOf("P0", "A", "B"), cleared.queue.map { it.id })
        assertEquals(1, cleared.currentIndex)
        assertEquals(0, cleared.manualQueueCount)
        assertEquals(2, cleared.removedCount)
        assertEquals(listOf("X1", "X2"), cleared.removedIds)
    }

    @Test
    fun shuffleAndUnshuffle_preserveManualZoneIntact() {
        val base = listOf(track("P0"), track("A"), track("X1"), track("X2"), track("B"), track("C"), track("D"))
        val shuffled = QueueWindowSync.buildShuffledQueue(
            queue = base,
            currentIndex = 1,
            random = Random(99),
            manualQueueCount = 2,
        )
        assertEquals("A", shuffled.first().id)
        assertEquals(listOf("X1", "X2"), shuffled.subList(1, 3).map { it.id })
        assertEquals(base.map { it.id }.sorted(), shuffled.map { it.id }.sorted())

        val snapshot = listOf(track("P0"), track("A"), track("B"), track("C"), track("D"))
        val (restored, restoredIdx) = QueueWindowSync.restoreUnshuffledQueue(
            originalSnapshot = snapshot,
            currentQueue = shuffled,
            currentTrackId = "A",
            manualQueueCount = 2,
        )
        assertEquals("A", restored[restoredIdx].id)
        assertEquals(listOf("X1", "X2"), restored.subList(restoredIdx + 1, restoredIdx + 3).map { it.id })
    }
}
