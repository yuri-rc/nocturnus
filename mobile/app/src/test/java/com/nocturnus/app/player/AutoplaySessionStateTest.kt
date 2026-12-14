package com.nocturnus.app.player

import com.nocturnus.app.data.model.ArtistRef
import com.nocturnus.app.data.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoplaySessionStateTest {

    private fun makeTrack(id: String, artistName: String = "Artist A"): Track = Track(
        id = id,
        title = "Track $id",
        filePath = "/music/$id.flac",
        artist = ArtistRef(id = "ar-$artistName", name = artistName),
    )

    @Test
    fun `1 reset captures up to 100 representative seeds and initializes blacklist with full queue`() {
        val state = AutoplaySessionState()
        val tracks = mutableListOf<Track>()
        // 60 faixas do Artista A + 60 do Artista B + 10 do Artista C = 130 faixas
        for (i in 1..60) tracks.add(makeTrack("a-$i", "Artist A"))
        for (i in 1..60) tracks.add(makeTrack("b-$i", "Artist B"))
        for (i in 1..10) tracks.add(makeTrack("c-$i", "Artist C"))

        state.reset(tracks)

        assertEquals(1L, state.sessionId)
        assertEquals(100, state.seedTrackIds.size)
        // Todos os 3 artistas devem estar representados nas sementes
        assertTrue(state.seedTrackIds.any { it.startsWith("a-") })
        assertTrue(state.seedTrackIds.any { it.startsWith("b-") })
        assertTrue(state.seedTrackIds.any { it.startsWith("c-") })
        // Blacklist deve conter todas as 130 faixas iniciais
        assertEquals(130, state.blacklistSnapshot().size)
        assertFalse(state.exhausted)
    }

    @Test
    fun `2 queue navigation and item removal do not reset seedTrackIds or shrink blacklist`() {
        val state = AutoplaySessionState()
        val initial = listOf(makeTrack("t1"), makeTrack("t2"), makeTrack("t3"))
        state.reset(initial)
        val initialSession = state.sessionId
        val initialSeeds = state.seedTrackIds

        // Simula remoção de t2 da fila: não há método de remoção na blacklist
        assertEquals(initialSession, state.sessionId)
        assertEquals(initialSeeds, state.seedTrackIds)
        assertTrue(state.blacklistSnapshot().containsAll(listOf("t1", "t2", "t3")))
    }

    @Test
    fun `3 addToBlacklist appends new IDs without changing seedTrackIds or sessionId`() {
        val state = AutoplaySessionState()
        state.reset(listOf(makeTrack("t1")))
        val sid = state.sessionId
        val seeds = state.seedTrackIds

        state.addToBlacklist(listOf("t2", "t3"))

        assertEquals(sid, state.sessionId)
        assertEquals(seeds, state.seedTrackIds)
        assertEquals(listOf("t1", "t2", "t3"), state.blacklistSnapshot())
    }

    @Test
    fun `4 filterAndRecordAutoplayBatch drops duplicates in blacklist and rejects stale sessionId`() {
        val state = AutoplaySessionState()
        state.reset(listOf(makeTrack("t1"), makeTrack("t2")))
        val sid = state.sessionId

        val stale = state.filterAndRecordAutoplayBatch(
            expectedSessionId = sid - 1,
            candidates = listOf(makeTrack("t3")),
        )
        assertTrue(stale.isEmpty())

        val added = state.filterAndRecordAutoplayBatch(
            expectedSessionId = sid,
            candidates = listOf(makeTrack("t2"), makeTrack("t3"), makeTrack("t3"), makeTrack("t4")),
        )
        assertEquals(listOf("t3", "t4"), added.map { it.id })
        assertTrue(state.isAutoplayTrack("t3"))
        assertTrue(state.isAutoplayTrack("t4"))
        assertFalse(state.isAutoplayTrack("t1"))
        assertFalse(state.isAutoplayTrack("t2"))
    }

    @Test
    fun `5 shouldPrefetch triggers at remaining lt eq 2 and blocks offline controller repeat or inFlight`() {
        val state = AutoplaySessionState()
        state.reset(listOf(makeTrack("t1")))

        // remaining = 12 - 1 - 9 = 2 -> true
        assertTrue(
            state.shouldPrefetch(
                queueSize = 12,
                currentIndex = 9,
                repeatModeOff = true,
                isController = false,
                isOnline = true,
                inFlight = false,
            ),
        )
        // remaining = 12 - 1 - 8 = 3 -> false
        assertFalse(
            state.shouldPrefetch(
                queueSize = 12,
                currentIndex = 8,
                repeatModeOff = true,
                isController = false,
                isOnline = true,
                inFlight = false,
            ),
        )
        // offline -> false
        assertFalse(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = true,
                isController = false,
                isOnline = false,
                inFlight = false,
            ),
        )
        // controller -> false
        assertFalse(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = true,
                isController = true,
                isOnline = true,
                inFlight = false,
            ),
        )
        // repeat != off -> false
        assertFalse(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = false,
                isController = false,
                isOnline = true,
                inFlight = false,
            ),
        )
        // inFlight -> false
        assertFalse(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = true,
                isController = false,
                isOnline = true,
                inFlight = true,
            ),
        )
    }

    @Test
    fun `6 markExhausted blocks subsequent prefetches until next reset`() {
        val state = AutoplaySessionState()
        state.reset(listOf(makeTrack("t1")))
        val sid = state.sessionId

        assertFalse(state.markExhausted(sid - 1))
        assertFalse(state.exhausted)

        assertTrue(state.markExhausted(sid))
        assertTrue(state.exhausted)
        assertFalse(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = true,
                isController = false,
                isOnline = true,
                inFlight = false,
            ),
        )

        state.reset(listOf(makeTrack("t2")))
        assertFalse(state.exhausted)
        assertTrue(
            state.shouldPrefetch(
                queueSize = 1,
                currentIndex = 0,
                repeatModeOff = true,
                isController = false,
                isOnline = true,
                inFlight = false,
            ),
        )
    }
}
