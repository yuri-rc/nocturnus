package com.nocturnus.app.ui.screens.search

import com.nocturnus.app.data.model.SearchItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SearchRankingTest {
    @Test
    fun `normalizes accents case and punctuation`() {
        assertEquals(
            "caetano veloso tropicalia",
            SearchRanking.normalizeSearchText("  Caetano   Veloso — Tropicália! "),
        )
    }

    @Test
    fun `scores exact prefix allWords substring and fuzzy in descending order`() {
        val exact = SearchRanking.scoreSearchMatch("nirvana", "Nirvana")
        val prefix = SearchRanking.scoreSearchMatch("nirv", "Nirvana")
        val allWords = SearchRanking.scoreSearchMatch("veloso caetano", "Caetano Veloso")
        val substring = SearchRanking.scoreSearchMatch("vana", "Nirvana")
        val fuzzy = SearchRanking.scoreSearchMatch("nirvna", "Nirvana")

        assertEquals(100, exact)
        assertTrue(prefix in 82..95)
        assertTrue(allWords in 68..79)
        assertTrue(substring in 50..64)
        assertTrue(fuzzy in 22..44)
        assertTrue(exact > prefix && prefix > allWords && allWords > substring && substring > fuzzy)
    }

    @Test
    fun `orders sections with albums first when query matches album`() {
        val ranked = SearchRanking.rankOfflineResults(
            query = "In Rainbows",
            artists = listOf(SearchItem.ArtistItem(id = "1", name = "Radiohead", image = null, local = true)),
            albums = listOf(SearchItem.AlbumItem(id = "a1", title = "In Rainbows", artist = "Radiohead", cover = null, spotifyId = null, local = true)),
            tracks = listOf(SearchItem.TrackItem(id = "t1", title = "15 Step", artist = "Radiohead", album = "In Rainbows", cover = null, isrc = null, duration = 200.0, albumId = "a1", local = true)),
        )
        assertEquals(listOf(SearchSectionKey.ALBUMS, SearchSectionKey.TRACKS, SearchSectionKey.ARTISTS), ranked.sectionOrder)
    }

    @Test
    fun `uses deterministic tie breaker when score difference is at most 3`() {
        assertEquals(
            listOf(SearchSectionKey.ARTISTS, SearchSectionKey.ALBUMS, SearchSectionKey.TRACKS),
            SearchRanking.computeSectionOrder(artistsScore = 92, albumsScore = 95, tracksScore = 60),
        )
    }
}
