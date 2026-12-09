package com.nocturnus.app.data.repository

import com.nocturnus.app.data.model.Artist
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

class ArtistFavoritesFallbackResolverTest {

    @Test
    fun `returns offlineArtist untouched when present`() {
        val offline = Artist(id = "art-1", name = "Offline Artist", coverPath = "/local/cover.jpg")

        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-1",
            offlineArtist = offline,
            dbArtistName = "DB Artist",
            dbArtistCover = "/db/cover.jpg",
            cachedArtistName = "Cached Artist",
            cachedArtistCover = "http://example.com/cached.jpg",
            firstTrackArtistName = "Track Artist",
            firstTrackArtistCover = null,
            hasTracks = true,
        )

        assertSame(offline, result)
    }

    @Test
    fun `uses in-memory cache when offlineArtist and dbArtist are absent`() {
        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-2",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = "Deftones",
            cachedArtistCover = "http://example.com/deftones.jpg",
            firstTrackArtistName = "Track Artist",
            firstTrackArtistCover = null,
            hasTracks = true,
        )

        assertEquals(
            Artist(id = "art-2", name = "Deftones", coverPath = "http://example.com/deftones.jpg"),
            result,
        )
    }

    @Test
    fun `prefers dbArtist over in-memory cache when offlineArtist is null`() {
        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-3",
            offlineArtist = null,
            dbArtistName = "Paramore",
            dbArtistCover = "/data/user/0/app/covers/paramore.jpg",
            cachedArtistName = "Cached Name",
            cachedArtistCover = "http://example.com/cached.jpg",
            firstTrackArtistName = "Track Name",
            firstTrackArtistCover = null,
            hasTracks = true,
        )

        assertEquals(
            Artist(
                id = "art-3",
                name = "Paramore",
                coverPath = "/data/user/0/app/covers/paramore.jpg",
            ),
            result,
        )
    }

    @Test
    fun `uses firstTrackArtistName when only cached favorite tracks exist`() {
        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-4",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = null,
            cachedArtistCover = null,
            firstTrackArtistName = "Bring Me The Horizon",
            firstTrackArtistCover = null,
            hasTracks = true,
        )

        assertEquals(
            Artist(id = "art-4", name = "Bring Me The Horizon", coverPath = null),
            result,
        )
    }

    @Test
    fun `falls back to Artista when track artist name is Desconhecido or blank and hasTracks is true`() {
        val unknownResult = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-5",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = null,
            cachedArtistCover = null,
            firstTrackArtistName = "Desconhecido",
            firstTrackArtistCover = null,
            hasTracks = true,
        )
        val blankResult = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "art-5",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = "   ",
            cachedArtistCover = null,
            firstTrackArtistName = "",
            firstTrackArtistCover = null,
            hasTracks = true,
        )

        assertEquals(Artist(id = "art-5", name = "Artista", coverPath = null), unknownResult)
        assertEquals(Artist(id = "art-5", name = "Artista", coverPath = null), blankResult)
    }

    @Test
    fun `strips name prefix for fallback artistId`() {
        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "name:Linkin Park",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = null,
            cachedArtistCover = null,
            firstTrackArtistName = null,
            firstTrackArtistCover = null,
            hasTracks = false,
        )

        assertEquals(Artist(id = "name:Linkin Park", name = "Linkin Park", coverPath = null), result)
    }

    @Test
    fun `returns null when no metadata and no tracks exist`() {
        val result = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = "non-existent",
            offlineArtist = null,
            dbArtistName = null,
            dbArtistCover = null,
            cachedArtistName = null,
            cachedArtistCover = null,
            firstTrackArtistName = null,
            firstTrackArtistCover = null,
            hasTracks = false,
        )

        assertNull(result)
    }
}
