package com.nocturnus.app.player

import com.nocturnus.app.data.model.Track
import kotlin.random.Random

data class QueueWindow(
    val start: Int,
    val endExclusive: Int,
    val currentIndexInWindow: Int,
)

data class QueueMutationResult(
    val queue: List<Track>,
    val currentIndex: Int,
    val manualQueueCount: Int,
    val insertedCount: Int,
)

typealias PlayNextResult = QueueMutationResult

data class ClearManualQueueResult(
    val queue: List<Track>,
    val currentIndex: Int,
    val manualQueueCount: Int,
    val removedCount: Int,
    val removedIds: List<String>,
)

object QueueWindowSync {
    const val FULL_QUEUE_THRESHOLD = 50
    const val WINDOW_BEHIND = 10
    const val WINDOW_AHEAD = 30
    const val SLIDE_LOOKAHEAD_MARGIN = 5
    const val SLIDE_LOOKBEHIND_MARGIN = 2

    fun computeWindow(queueSize: Int, currentIndex: Int): QueueWindow? {
        if (queueSize <= 0 || currentIndex !in 0 until queueSize) return null
        if (queueSize <= FULL_QUEUE_THRESHOLD) {
            return QueueWindow(
                start = 0,
                endExclusive = queueSize,
                currentIndexInWindow = currentIndex,
            )
        }
        val start = (currentIndex - WINDOW_BEHIND).coerceAtLeast(0)
        val endExclusive = (currentIndex + WINDOW_AHEAD).coerceAtMost(queueSize)
        return QueueWindow(
            start = start,
            endExclusive = endExclusive,
            currentIndexInWindow = currentIndex - start,
        )
    }

    fun resolveQueueIndex(
        queueIds: List<String>,
        exoWindowStartIndex: Int,
        exoCurrentIndex: Int,
        mediaId: String,
    ): Int {
        if (queueIds.isEmpty()) return -1
        val expected = exoWindowStartIndex + exoCurrentIndex
        if (exoCurrentIndex >= 0 && expected in queueIds.indices && queueIds[expected] == mediaId) {
            return expected
        }
        return queueIds.indexOfFirst { it == mediaId }
    }

    fun shouldSlideWindow(
        queueSize: Int,
        windowStart: Int,
        windowSize: Int,
        currentQueueIndex: Int,
    ): Boolean {
        if (queueSize <= FULL_QUEUE_THRESHOLD) return false
        if (windowSize <= 0) return true
        val posInWindow = currentQueueIndex - windowStart
        if (posInWindow !in 0 until windowSize) return true
        val nearEnd = (windowSize - 1 - posInWindow) < SLIDE_LOOKAHEAD_MARGIN &&
            (windowStart + windowSize) < queueSize
        val nearStart = posInWindow < SLIDE_LOOKBEHIND_MARGIN && windowStart > 0
        return nearEnd || nearStart
    }

    fun clampManualQueueCount(
        queueSize: Int,
        currentIndex: Int,
        manualQueueCount: Int,
    ): Int {
        if (queueSize <= 0 || currentIndex !in 0 until queueSize) return 0
        val max = (queueSize - 1 - currentIndex).coerceAtLeast(0)
        return manualQueueCount.coerceIn(0, max)
    }

    fun buildShuffledQueue(
        queue: List<Track>,
        currentIndex: Int,
        random: Random = Random.Default,
        manualQueueCount: Int = 0,
    ): List<Track> {
        if (queue.size <= 1) return queue
        val safeIndex = currentIndex.coerceIn(0, queue.lastIndex)
        val clampedManual = clampManualQueueCount(queue.size, safeIndex, manualQueueCount)
        val current = queue[safeIndex]
        val manualStart = safeIndex + 1
        val manualEnd = manualStart + clampedManual
        val manualItems = if (clampedManual > 0) queue.subList(manualStart, manualEnd) else emptyList()
        val others = ArrayList<Track>(queue.size - 1 - clampedManual).apply {
            addAll(queue.subList(0, safeIndex))
            addAll(queue.subList(manualEnd, queue.size))
        }.shuffled(random)
        return buildList(queue.size) {
            add(current)
            addAll(manualItems)
            addAll(others)
        }
    }

    fun restoreUnshuffledQueue(
        originalSnapshot: List<Track>,
        currentQueue: List<Track>,
        currentTrackId: String?,
        manualQueueCount: Int = 0,
    ): Pair<List<Track>, Int> {
        if (currentQueue.isEmpty()) return Pair(emptyList(), 0)
        val currIdx = currentTrackId?.let { id ->
            currentQueue.indexOfFirst { it.id == id }
        } ?: -1
        val clampedManual = if (currIdx >= 0) {
            clampManualQueueCount(currentQueue.size, currIdx, manualQueueCount)
        } else {
            0
        }
        val manualStart = currIdx + 1
        val manualEnd = manualStart + clampedManual
        val manualSlice = if (currIdx >= 0 && clampedManual > 0) {
            currentQueue.subList(manualStart, manualEnd).toList()
        } else {
            emptyList()
        }
        val remainingCurrent = if (manualSlice.isNotEmpty()) {
            currentQueue.filterIndexed { idx, _ -> idx < manualStart || idx >= manualEnd }
        } else {
            currentQueue
        }

        val availableById = HashMap<String, ArrayDeque<Track>>()
        for (track in remainingCurrent) {
            availableById.getOrPut(track.id) { ArrayDeque() }.addLast(track)
        }
        val restored = ArrayList<Track>(remainingCurrent.size)
        for (snapTrack in originalSnapshot) {
            val bucket = availableById[snapTrack.id]
            if (bucket != null && bucket.isNotEmpty()) {
                restored.add(bucket.removeFirst())
            }
        }
        for (track in remainingCurrent) {
            val bucket = availableById[track.id]
            if (bucket != null && bucket.isNotEmpty()) {
                restored.add(bucket.removeFirst())
            }
        }
        val newCurrentIndex = currentTrackId?.let { id ->
            restored.indexOfFirst { it.id == id }
        }?.takeIf { it >= 0 } ?: 0
        val finalQueue = if (manualSlice.isNotEmpty()) {
            ArrayList<Track>(restored.size + manualSlice.size).apply {
                addAll(restored.subList(0, newCurrentIndex + 1))
                addAll(manualSlice)
                addAll(restored.subList(newCurrentIndex + 1, restored.size))
            }
        } else {
            restored
        }
        return Pair(finalQueue, newCurrentIndex)
    }

    private fun insertIntoManualZone(
        queue: List<Track>,
        currentIndex: Int,
        manualQueueCount: Int,
        incoming: List<Track>,
        insertAtEnd: Boolean,
    ): QueueMutationResult {
        if (incoming.isEmpty()) {
            return QueueMutationResult(
                queue = queue,
                currentIndex = currentIndex,
                manualQueueCount = clampManualQueueCount(queue.size, currentIndex, manualQueueCount),
                insertedCount = 0,
            )
        }

        val seenIncoming = HashSet<String>(incoming.size)
        val uniqueIncoming = ArrayList<Track>(incoming.size)
        for (track in incoming) {
            if (seenIncoming.add(track.id)) {
                uniqueIncoming.add(track)
            }
        }

        if (queue.isEmpty() || currentIndex !in queue.indices) {
            return QueueMutationResult(
                queue = uniqueIncoming,
                currentIndex = 0,
                manualQueueCount = 0,
                insertedCount = uniqueIncoming.size,
            )
        }

        val clampedManual = clampManualQueueCount(queue.size, currentIndex, manualQueueCount)
        val currentTrack = queue[currentIndex]
        val toInsert = uniqueIncoming.filter { it.id != currentTrack.id }
        if (toInsert.isEmpty()) {
            return QueueMutationResult(
                queue = queue,
                currentIndex = currentIndex,
                manualQueueCount = clampedManual,
                insertedCount = 0,
            )
        }

        val insertIds = toInsert.mapTo(HashSet(toInsert.size)) { it.id }
        val base = ArrayList<Track>(queue.size)
        var removedFromManual = 0
        for (idx in queue.indices) {
            val track = queue[idx]
            if (idx == currentIndex || track.id !in insertIds) {
                base.add(track)
            } else if (idx > currentIndex && idx <= currentIndex + clampedManual) {
                removedFromManual++
            }
        }

        val survivingManual = (clampedManual - removedFromManual).coerceAtLeast(0)
        val anchorIndex = base.indexOfFirst { it.id == currentTrack.id }
        if (anchorIndex < 0) {
            val updated = toInsert + base
            return QueueMutationResult(
                queue = updated,
                currentIndex = 0,
                manualQueueCount = clampManualQueueCount(updated.size, 0, survivingManual + toInsert.size),
                insertedCount = toInsert.size,
            )
        }

        val insertAt = if (insertAtEnd) anchorIndex + 1 + survivingManual else anchorIndex + 1
        val updated = ArrayList<Track>(base.size + toInsert.size).apply {
            addAll(base.subList(0, insertAt))
            addAll(toInsert)
            addAll(base.subList(insertAt, base.size))
        }
        val nextManualCount = clampManualQueueCount(
            updated.size,
            anchorIndex,
            survivingManual + toInsert.size,
        )
        return QueueMutationResult(
            queue = updated,
            currentIndex = anchorIndex,
            manualQueueCount = nextManualCount,
            insertedCount = toInsert.size,
        )
    }

    fun insertAddToQueue(
        queue: List<Track>,
        currentIndex: Int,
        manualQueueCount: Int,
        incoming: List<Track>,
    ): QueueMutationResult = insertIntoManualZone(
        queue = queue,
        currentIndex = currentIndex,
        manualQueueCount = manualQueueCount,
        incoming = incoming,
        insertAtEnd = true,
    )

    fun insertPlayNext(
        queue: List<Track>,
        currentIndex: Int,
        incoming: List<Track>,
        manualQueueCount: Int = 0,
    ): QueueMutationResult = insertIntoManualZone(
        queue = queue,
        currentIndex = currentIndex,
        manualQueueCount = manualQueueCount,
        incoming = incoming,
        insertAtEnd = false,
    )

    fun clearManualQueueItems(
        queue: List<Track>,
        currentIndex: Int,
        manualQueueCount: Int,
    ): ClearManualQueueResult {
        val clampedManual = clampManualQueueCount(queue.size, currentIndex, manualQueueCount)
        if (clampedManual == 0) {
            return ClearManualQueueResult(
                queue = queue,
                currentIndex = currentIndex,
                manualQueueCount = 0,
                removedCount = 0,
                removedIds = emptyList(),
            )
        }
        val manualStart = currentIndex + 1
        val manualEnd = manualStart + clampedManual
        val removed = queue.subList(manualStart, manualEnd).toList()
        val updated = ArrayList<Track>(queue.size - clampedManual).apply {
            addAll(queue.subList(0, manualStart))
            addAll(queue.subList(manualEnd, queue.size))
        }
        return ClearManualQueueResult(
            queue = updated,
            currentIndex = currentIndex,
            manualQueueCount = 0,
            removedCount = removed.size,
            removedIds = removed.map { it.id },
        )
    }

    fun adjustManualQueueOnIndexChange(
        oldIndex: Int,
        newIndex: Int,
        manualQueueCount: Int,
        queueSize: Int,
    ): Int {
        if (queueSize <= 0 || oldIndex !in 0 until queueSize || newIndex !in 0 until queueSize) {
            return 0
        }
        val clamped = clampManualQueueCount(queueSize, oldIndex, manualQueueCount)
        if (newIndex == oldIndex) return clamped
        return if (newIndex > oldIndex) {
            clampManualQueueCount(queueSize, newIndex, (clamped - (newIndex - oldIndex)).coerceAtLeast(0))
        } else {
            0
        }
    }

    fun adjustManualQueueOnRemove(
        currentIndex: Int,
        removedIndex: Int,
        manualQueueCount: Int,
        prevQueueSize: Int,
    ): Int {
        val nextSize = (prevQueueSize - 1).coerceAtLeast(0)
        if (nextSize == 0 || currentIndex !in 0 until prevQueueSize || removedIndex !in 0 until prevQueueSize) {
            return 0
        }
        val clamped = clampManualQueueCount(prevQueueSize, currentIndex, manualQueueCount)
        if (removedIndex > currentIndex && removedIndex <= currentIndex + clamped) {
            return clampManualQueueCount(nextSize, currentIndex, clamped - 1)
        }
        if (removedIndex == currentIndex && clamped > 0) {
            return clampManualQueueCount(nextSize, currentIndex.coerceAtMost(nextSize - 1), clamped - 1)
        }
        val newCurrentIndex = if (removedIndex < currentIndex) currentIndex - 1 else currentIndex
        return clampManualQueueCount(nextSize, newCurrentIndex, clamped)
    }

    fun adjustManualQueueOnMove(
        currentIndex: Int,
        newCurrentIndex: Int,
        fromIndex: Int,
        toIndex: Int,
        manualQueueCount: Int,
        queueSize: Int,
    ): Int {
        if (queueSize <= 0 || currentIndex !in 0 until queueSize || newCurrentIndex !in 0 until queueSize) {
            return 0
        }
        val clamped = clampManualQueueCount(queueSize, currentIndex, manualQueueCount)
        if (fromIndex == toIndex) return clamped
        val inManualBefore = fromIndex > currentIndex && fromIndex <= currentIndex + clamped
        val manualAfterRemoval = if (inManualBefore) (clamped - 1).coerceAtLeast(0) else clamped
        val upperBound = if (inManualBefore) clamped else manualAfterRemoval
        val landedInsideManual = toIndex > newCurrentIndex && toIndex <= newCurrentIndex + upperBound
        val nextManual = if (landedInsideManual) manualAfterRemoval + 1 else manualAfterRemoval
        return clampManualQueueCount(queueSize, newCurrentIndex, nextManual)
    }
}
