package com.nocturnus.app.ui.screens.album

import com.nocturnus.app.data.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlbumDiscGroupingTest {

    private fun track(
        id: String,
        disc: Int = 1,
        number: Int = 1,
        filePath: String? = "/music/$id.mp3",
    ) = Track(
        id = id,
        title = "Track $id",
        filePath = filePath,
        discNumber = disc,
        trackNumber = number,
    )

    @Test
    fun `single disc album returns one group`() {
        val tracks = listOf(
            track("1", disc = 1, number = 1),
            track("2", disc = 1, number = 2),
        )
        val groups = groupTracksByDisc(tracks)
        assertEquals(1, groups.size)
        assertEquals(1, groups.first().discNumber)
        assertEquals(2, groups.first().tracks.size)
    }

    @Test
    fun `multi disc album groups tracks in ascending disc order`() {
        val tracks = listOf(
            track("d2-1", disc = 2, number = 1),
            track("d1-1", disc = 1, number = 1),
            track("d1-2", disc = 1, number = 2),
            track("d2-2", disc = 2, number = 2),
        )
        val groups = groupTracksByDisc(tracks)
        assertEquals(listOf(1, 2), groups.map { it.discNumber })
        assertEquals(listOf("d1-1", "d1-2"), groups[0].tracks.map { it.id })
        assertEquals(listOf("d2-1", "d2-2"), groups[1].tracks.map { it.id })
    }

    @Test
    fun `filterPlayableTracks excludes tracks without filePath`() {
        val tracks = listOf(
            track("1", filePath = "/music/1.mp3"),
            track("2", filePath = null),
            track("3", filePath = "   "),
            track("4", filePath = "/music/4.mp3"),
        )
        val playable = filterPlayableTracks(tracks)
        assertEquals(listOf("1", "4"), playable.map { it.id })
        assertTrue(tracks[0].isPlayable)
        assertFalse(tracks[1].isPlayable)
        assertFalse(tracks[2].isPlayable)
    }
}
