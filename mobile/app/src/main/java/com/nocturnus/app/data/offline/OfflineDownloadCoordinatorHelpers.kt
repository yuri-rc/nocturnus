package com.nocturnus.app.data.offline

import kotlin.math.abs

data class TargetStructuralSnapshot(
    val targetType: OfflineTargetType,
    val hasProfileDownload: Boolean,
    val isTargetActive: Boolean,
    val trackIds: List<String>,
    val downloadedIds: Set<String>,
    val downloadingIds: Set<String>,
    val queuedIds: Set<String>,
    val failedIds: Set<String>,
)

object OfflineDownloadProgressCalculator {
    const val DEFAULT_PROGRESS_EMIT_INTERVAL_MS = 200L
    const val DEFAULT_PROGRESS_EMIT_MIN_DELTA = 0.02f

    fun shouldEmitProgress(
        lastEmitMs: Long,
        nowMs: Long,
        lastProgress: Float,
        newProgress: Float,
        intervalMs: Long = DEFAULT_PROGRESS_EMIT_INTERVAL_MS,
        minDelta: Float = DEFAULT_PROGRESS_EMIT_MIN_DELTA,
    ): Boolean {
        if (newProgress >= 1f) return true
        if (lastEmitMs <= 0L) return true
        if (nowMs - lastEmitMs >= intervalMs) return true
        return abs(newProgress - lastProgress) >= minDelta
    }

    fun computeTargetState(
        snapshot: TargetStructuralSnapshot,
        progressMap: Map<String, Float>,
    ): OfflineTargetState {
        if (snapshot.targetType == OfflineTargetType.TRACK) {
            val tid = snapshot.trackIds.firstOrNull() ?: return OfflineTargetState.NotDownloaded
            return when {
                tid in snapshot.downloadedIds -> OfflineTargetState.Downloaded
                tid in snapshot.downloadingIds -> {
                    val prog = (progressMap[tid] ?: 0f).coerceIn(0f, 1f)
                    OfflineTargetState.Downloading(
                        completed = 0,
                        total = 1,
                        currentProgress = prog,
                        aggregateFraction = prog,
                    )
                }
                tid in snapshot.queuedIds -> OfflineTargetState.Queued
                else -> OfflineTargetState.NotDownloaded
            }
        }

        if (!snapshot.hasProfileDownload) {
            return OfflineTargetState.NotDownloaded
        }

        val trackIds = snapshot.trackIds
        if (trackIds.isEmpty()) {
            if (snapshot.targetType == OfflineTargetType.ARTIST_FAVORITES && !snapshot.isTargetActive) {
                return OfflineTargetState.NotDownloaded
            }
            return if (snapshot.isTargetActive) OfflineTargetState.Queued else OfflineTargetState.Downloaded
        }

        val total = trackIds.size
        var downloaded = 0
        var downloading = 0
        var queued = 0
        var failed = 0
        var inFlightSum = 0.0
        var activeProgressSum = 0.0
        var activeProgressCount = 0

        for (tid in trackIds) {
            when {
                tid in snapshot.downloadedIds -> downloaded++
                tid in snapshot.downloadingIds -> {
                    downloading++
                    val p = (progressMap[tid] ?: 0f).coerceIn(0f, 1f)
                    inFlightSum += p.toDouble()
                    activeProgressSum += p.toDouble()
                    activeProgressCount++
                }
                tid in snapshot.queuedIds -> {
                    queued++
                    val p = (progressMap[tid] ?: 0f).coerceIn(0f, 1f)
                    if (p > 0f) {
                        inFlightSum += p.toDouble()
                    }
                }
                tid in snapshot.failedIds -> failed++
            }
        }

        return when {
            downloaded == total -> OfflineTargetState.Downloaded
            downloading > 0 || (snapshot.isTargetActive && queued > 0) -> {
                val aggregate = if (total > 0) {
                    ((downloaded.toDouble() + inFlightSum) / total.toDouble()).toFloat().coerceIn(0f, 1f)
                } else {
                    0f
                }
                val currentAvg = if (activeProgressCount > 0) {
                    (activeProgressSum / activeProgressCount.toDouble()).toFloat().coerceIn(0f, 1f)
                } else {
                    0f
                }
                OfflineTargetState.Downloading(
                    completed = downloaded,
                    total = total,
                    currentProgress = currentAvg,
                    aggregateFraction = aggregate,
                )
            }
            queued > 0 -> OfflineTargetState.Queued
            downloaded > 0 -> OfflineTargetState.Partial(downloadedCount = downloaded, totalCount = total)
            failed > 0 -> OfflineTargetState.Failed
            else -> OfflineTargetState.NotDownloaded
        }
    }
}

data class WaiterRegistration(
    val isNewInFlight: Boolean,
    val attemptId: Long,
)

class TrackWaiterRegistry {
    private data class TrackInFlightEntry(
        val attemptId: Long,
        val waiters: MutableSet<String>,
    )

    private val lock = Any()
    private var nextAttemptId = 0L
    private val waitersByTrack = HashMap<String, TrackInFlightEntry>()

    /**
     * Registers [targetKey] as waiting for [trackId].
     * @return [WaiterRegistration] with whether a new in-flight entry was created (caller must enqueue download)
     *         and the monotonic attemptId token for this generation.
     */
    fun registerWaiter(trackId: String, targetKey: String): WaiterRegistration {
        synchronized(lock) {
            val entry = waitersByTrack[trackId]
            return if (entry == null) {
                val attemptId = ++nextAttemptId
                waitersByTrack[trackId] = TrackInFlightEntry(
                    attemptId = attemptId,
                    waiters = linkedSetOf(targetKey),
                )
                WaiterRegistration(isNewInFlight = true, attemptId = attemptId)
            } else {
                entry.waiters.add(targetKey)
                WaiterRegistration(isNewInFlight = false, attemptId = entry.attemptId)
            }
        }
    }

    /**
     * Marks [trackId] finished for the given [attemptId] and returns all waiting target keys
     * that should be re-evaluated. If [attemptId] does not match the active attempt, returns
     * emptySet() without touching the active attempt.
     */
    fun completeTrack(trackId: String, attemptId: Long): Set<String> {
        synchronized(lock) {
            val entry = waitersByTrack[trackId] ?: return emptySet()
            if (entry.attemptId != attemptId) return emptySet()
            waitersByTrack.remove(trackId)
            return entry.waiters.toSet()
        }
    }

    /**
     * Removes [targetKey] from all active tracks.
     * @return trackIds whose waiter set became empty and should have their HTTP call cancelled.
     */
    fun cancelTarget(targetKey: String): Set<String> {
        synchronized(lock) {
            val toCancel = linkedSetOf<String>()
            val iter = waitersByTrack.entries.iterator()
            while (iter.hasNext()) {
                val (trackId, entry) = iter.next()
                entry.waiters.remove(targetKey)
                if (entry.waiters.isEmpty()) {
                    iter.remove()
                    toCancel.add(trackId)
                }
            }
            return toCancel
        }
    }

    fun hasActiveWaiters(trackId: String): Boolean {
        synchronized(lock) {
            return waitersByTrack[trackId]?.waiters?.isNotEmpty() == true
        }
    }

    fun hasActiveWaiters(trackId: String, attemptId: Long): Boolean {
        synchronized(lock) {
            val entry = waitersByTrack[trackId] ?: return false
            return entry.attemptId == attemptId && entry.waiters.isNotEmpty()
        }
    }

    fun getWaiters(trackId: String): Set<String> {
        synchronized(lock) {
            return waitersByTrack[trackId]?.waiters?.toSet() ?: emptySet()
        }
    }
}

class InFlightKeyRegistry {
    private val lock = Any()
    private val inFlight = HashSet<String>()

    fun tryAcquire(key: String): Boolean {
        synchronized(lock) {
            return inFlight.add(key)
        }
    }

    fun release(key: String) {
        synchronized(lock) {
            inFlight.remove(key)
        }
    }

    fun isInFlight(key: String): Boolean {
        synchronized(lock) {
            return key in inFlight
        }
    }
}
