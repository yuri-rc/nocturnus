package com.nocturnus.app.player

import com.nocturnus.app.data.model.Track
import kotlin.random.Random

data class QueueWindow(
    val start: Int,
    val endExclusive: Int,
    val currentIndexInWindow: Int,
)

data class PlayNextResult(
    val queue: List<Track>,
    val currentIndex: Int,
    val insertedCount: Int,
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

    fun buildShuffledQueue(
        queue: List<Track>,
        currentIndex: Int,
        random: Random = Random.Default,
    ): List<Track> {
        if (queue.size <= 1) return queue
        val safeIndex = currentIndex.coerceIn(0, queue.lastIndex)
        val current = queue[safeIndex]
        val others = queue.filterIndexed { index, _ -> index != safeIndex }.shuffled(random)
        return listOf(current) + others
    }

    fun restoreUnshuffledQueue(
        originalSnapshot: List<Track>,
        currentQueue: List<Track>,
        currentTrackId: String?,
    ): Pair<List<Track>, Int> {
        if (currentQueue.isEmpty()) return Pair(emptyList(), 0)
        val availableById = HashMap<String, ArrayDeque<Track>>()
        for (track in currentQueue) {
            availableById.getOrPut(track.id) { ArrayDeque() }.addLast(track)
        }
        val restored = ArrayList<Track>(currentQueue.size)
        for (snapTrack in originalSnapshot) {
            val bucket = availableById[snapTrack.id]
            if (bucket != null && bucket.isNotEmpty()) {
                restored.add(bucket.removeFirst())
            }
        }
        for (track in currentQueue) {
            val bucket = availableById[track.id]
            if (bucket != null && bucket.isNotEmpty()) {
                restored.add(bucket.removeFirst())
            }
        }
        val newCurrentIndex = currentTrackId?.let { id ->
            restored.indexOfFirst { it.id == id }
        }?.takeIf { it >= 0 } ?: 0
        return Pair(restored, newCurrentIndex)
    }

    fun insertPlayNext(
        queue: List<Track>,
        currentIndex: Int,
        incoming: List<Track>,
    ): PlayNextResult {
        if (incoming.isEmpty()) {
            return PlayNextResult(queue = queue, currentIndex = currentIndex, insertedCount = 0)
        }

        val seenIncoming = HashSet<String>(incoming.size)
        val uniqueIncoming = ArrayList<Track>(incoming.size)
        for (track in incoming) {
            if (seenIncoming.add(track.id)) {
                uniqueIncoming.add(track)
            }
        }

        if (queue.isEmpty() || currentIndex !in queue.indices) {
            return PlayNextResult(
                queue = uniqueIncoming,
                currentIndex = 0,
                insertedCount = uniqueIncoming.size,
            )
        }

        val currentTrack = queue[currentIndex]
        val toInsert = uniqueIncoming.filter { it.id != currentTrack.id }
        if (toInsert.isEmpty()) {
            return PlayNextResult(queue = queue, currentIndex = currentIndex, insertedCount = 0)
        }

        val insertIds = toInsert.mapTo(HashSet(toInsert.size)) { it.id }
        val base = queue.filterIndexed { idx, track ->
            idx == currentIndex || track.id !in insertIds
        }
        val anchorIndex = base.indexOfFirst { it.id == currentTrack.id }
        if (anchorIndex < 0) {
            return PlayNextResult(
                queue = toInsert + base,
                currentIndex = 0,
                insertedCount = toInsert.size,
            )
        }

        val updated = ArrayList<Track>(base.size + toInsert.size).apply {
            addAll(base.subList(0, anchorIndex + 1))
            addAll(toInsert)
            addAll(base.subList(anchorIndex + 1, base.size))
        }
        return PlayNextResult(
            queue = updated,
            currentIndex = anchorIndex,
            insertedCount = toInsert.size,
        )
    }
}
