package com.nocturnus.app.data.sync

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class DataDomain {
    HOME,
    LIBRARY,
    PLAYLISTS,
    FAVORITES,
    RADIO,
    DISCOVER_WEEKLY,
    RELEASES,
    BLOCKED_ARTISTS,
    RETROSPECTIVES,
}

data class InvalidationSnapshot(
    val globalEpoch: Long = 0L,
    val domainVersions: Map<DataDomain, Long> = emptyMap(),
)

class DataInvalidationBus {
    private val lock = Any()
    private var nextVersion = 0L

    private val _snapshot = MutableStateFlow(InvalidationSnapshot())
    val snapshot: StateFlow<InvalidationSnapshot> = _snapshot.asStateFlow()

    fun currentSnapshot(): InvalidationSnapshot = _snapshot.value

    fun invalidate(vararg domains: DataDomain) {
        if (domains.isEmpty()) return
        synchronized(lock) {
            val current = _snapshot.value
            val updatedVersions = current.domainVersions.toMutableMap()
            for (domain in domains) {
                nextVersion += 1L
                updatedVersions[domain] = nextVersion
            }
            _snapshot.value = current.copy(domainVersions = updatedVersions)
        }
    }

    fun invalidateAll() {
        synchronized(lock) {
            val current = _snapshot.value
            val updatedVersions = current.domainVersions.toMutableMap()
            for (domain in DataDomain.entries) {
                nextVersion += 1L
                updatedVersions[domain] = nextVersion
            }
            _snapshot.value = InvalidationSnapshot(
                globalEpoch = current.globalEpoch + 1L,
                domainVersions = updatedVersions,
            )
        }
    }
}

object RevalidationPolicy {

    fun hasRelevantInvalidation(
        domains: Set<DataDomain>,
        lastSeen: InvalidationSnapshot?,
        current: InvalidationSnapshot,
    ): Boolean {
        if (lastSeen == null) return true
        if (current.globalEpoch != lastSeen.globalEpoch) return true
        return domains.any { domain ->
            (current.domainVersions[domain] ?: 0L) != (lastSeen.domainVersions[domain] ?: 0L)
        }
    }

    fun shouldRevalidate(
        hasLoadedOnce: Boolean,
        isOnline: Boolean,
        domains: Set<DataDomain>,
        lastSeen: InvalidationSnapshot?,
        current: InvalidationSnapshot,
        lastFetchedAtMs: Long,
        nowMs: Long,
        staleTimeMs: Long,
    ): Boolean {
        if (!hasLoadedOnce) return true
        if (hasRelevantInvalidation(domains, lastSeen, current)) return true
        if (!isOnline) return false
        return (nowMs - lastFetchedAtMs) >= staleTimeMs
    }
}

class RefreshTracker(
    private val domains: Set<DataDomain>,
    private val staleTimeMs: Long,
    private val bus: DataInvalidationBus,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    @Volatile
    var hasLoadedOnce: Boolean = false
        private set

    @Volatile
    var lastFetchedAtMs: Long = 0L
        private set

    @Volatile
    var lastSeenSnapshot: InvalidationSnapshot? = null
        private set

    fun captureBeforeFetch(): InvalidationSnapshot = bus.currentSnapshot()

    fun markFetchCompleted(capturedSnapshot: InvalidationSnapshot) {
        lastSeenSnapshot = capturedSnapshot
        lastFetchedAtMs = clock()
        hasLoadedOnce = true
    }

    fun shouldRevalidate(isOnline: Boolean): Boolean = RevalidationPolicy.shouldRevalidate(
        hasLoadedOnce = hasLoadedOnce,
        isOnline = isOnline,
        domains = domains,
        lastSeen = lastSeenSnapshot,
        current = bus.currentSnapshot(),
        lastFetchedAtMs = lastFetchedAtMs,
        nowMs = clock(),
        staleTimeMs = staleTimeMs,
    )

    fun hasEpochChanged(): Boolean {
        val seen = lastSeenSnapshot ?: return false
        return bus.currentSnapshot().globalEpoch != seen.globalEpoch
    }

    fun reset() {
        hasLoadedOnce = false
        lastFetchedAtMs = 0L
        lastSeenSnapshot = null
    }
}
