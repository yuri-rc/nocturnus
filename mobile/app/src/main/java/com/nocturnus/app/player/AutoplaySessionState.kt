package com.nocturnus.app.player

import com.nocturnus.app.data.model.Track

class AutoplaySessionState {
    companion object {
        const val MAX_SEEDS = 100
        const val PREFETCH_THRESHOLD = 2
    }

    @Volatile
    var sessionId: Long = 0L
        private set

    @Volatile
    var seedTrackIds: List<String> = emptyList()
        private set

    private val blacklist = linkedSetOf<String>()
    private val autoplayTrackIds = mutableSetOf<String>()

    @Volatile
    var exhausted: Boolean = false
        private set

    @Synchronized
    fun reset(contextTracks: List<Track>) {
        sessionId += 1L
        seedTrackIds = sampleSeedTrackIds(contextTracks)
        blacklist.clear()
        contextTracks.forEach { t ->
            val id = t.id.trim()
            if (id.isNotEmpty()) blacklist.add(id)
        }
        autoplayTrackIds.clear()
        exhausted = false
    }

    @Synchronized
    fun resetFromIds(seedIds: List<String>, initialQueueIds: List<String>) {
        sessionId += 1L
        seedTrackIds = seedIds
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(MAX_SEEDS)
        blacklist.clear()
        seedTrackIds.forEach { blacklist.add(it) }
        initialQueueIds.forEach { raw ->
            val id = raw.trim()
            if (id.isNotEmpty()) blacklist.add(id)
        }
        autoplayTrackIds.clear()
        exhausted = false
    }

    @Synchronized
    fun addToBlacklist(trackIds: Collection<String>) {
        trackIds.forEach { raw ->
            val id = raw.trim()
            if (id.isNotEmpty()) blacklist.add(id)
        }
    }

    @Synchronized
    fun blacklistSnapshot(): List<String> = blacklist.toList()

    @Synchronized
    fun filterAndRecordAutoplayBatch(
        expectedSessionId: Long,
        candidates: List<Track>,
    ): List<Track> {
        if (sessionId != expectedSessionId) return emptyList()
        val added = mutableListOf<Track>()
        for (track in candidates) {
            val id = track.id.trim()
            if (id.isEmpty() || blacklist.contains(id)) continue
            blacklist.add(id)
            autoplayTrackIds.add(id)
            added.add(track)
        }
        return added
    }

    @Synchronized
    fun markExhausted(expectedSessionId: Long): Boolean {
        if (sessionId != expectedSessionId) return false
        exhausted = true
        return true
    }

    @Synchronized
    fun isAutoplayTrack(trackId: String): Boolean = autoplayTrackIds.contains(trackId)

    fun shouldPrefetch(
        queueSize: Int,
        currentIndex: Int,
        repeatModeOff: Boolean,
        isController: Boolean,
        isOnline: Boolean,
        inFlight: Boolean,
    ): Boolean {
        if (
            !repeatModeOff ||
            isController ||
            !isOnline ||
            inFlight ||
            seedTrackIds.isEmpty() ||
            exhausted ||
            queueSize <= 0 ||
            currentIndex < 0
        ) {
            return false
        }
        val remainingAfterCurrent = queueSize - 1 - currentIndex
        return remainingAfterCurrent <= PREFETCH_THRESHOLD
    }

    private fun sampleSeedTrackIds(tracks: List<Track>): List<String> {
        val uniqueTracks = mutableListOf<Track>()
        val seenIds = mutableSetOf<String>()
        val artistBuckets = linkedMapOf<String, MutableList<String>>()

        for (t in tracks) {
            val id = t.id.trim()
            if (id.isEmpty() || !seenIds.add(id)) continue
            uniqueTracks.add(t)
            val artistKey = (t.artist?.id ?: t.artist?.name ?: "__unknown__")
                .trim()
                .lowercase()
            artistBuckets.getOrPut(artistKey) { mutableListOf() }.add(id)
        }

        if (uniqueTracks.size <= MAX_SEEDS) {
            return uniqueTracks.map { it.id.trim() }
        }

        // Round-robin por artista até 100
        val result = mutableListOf<String>()
        val buckets = artistBuckets.values.toList()
        var round = 0
        while (result.size < MAX_SEEDS) {
            var addedInRound = false
            for (bucket in buckets) {
                if (round < bucket.size) {
                    result.add(bucket[round])
                    addedInRound = true
                    if (result.size >= MAX_SEEDS) break
                }
            }
            if (!addedInRound) break
            round += 1
        }
        return result
    }
}
