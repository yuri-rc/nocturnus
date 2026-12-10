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
}
