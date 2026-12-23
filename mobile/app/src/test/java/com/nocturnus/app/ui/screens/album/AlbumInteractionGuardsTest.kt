package com.nocturnus.app.ui.screens.album

import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.ArtistRef
import com.nocturnus.app.data.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlbumInteractionGuardsTest {

    private fun album(
        id: String,
        localAlbumId: String? = null,
        availability: String? = null,
    ) = Album(
        id = id,
        title = "Test Album",
        artist = ArtistRef(id = "ar-1", name = "Test Artist"),
        localAlbumId = localAlbumId,
        availability = availability,
    )

    private fun track(
        id: String,
        filePath: String? = null,
    ) = Track(
        id = id,
        title = "Track $id",
        filePath = filePath,
    )

    @Test
    fun hasLocalAlbum_falseForRemoteWithoutLocalId_trueOnceMaterialized() {
        assertFalse(hasLocalAlbum(null))
        assertFalse(hasLocalAlbum(album(id = "td:123", localAlbumId = null, availability = "remote")))
        assertFalse(hasLocalAlbum(album(id = "dz:456", localAlbumId = null, availability = "remote")))

        assertTrue(hasLocalAlbum(album(id = "td:123", localAlbumId = "uuid-album-1", availability = "remote")))
        assertTrue(hasLocalAlbum(album(id = "uuid-album-2", localAlbumId = null, availability = "remote")))
    }

    @Test
    fun canInteractTrack_falseForExtId_trueForLocalUuidEvenWithoutFilePath() {
        assertFalse(canInteractTrack(track(id = "")))
        assertFalse(canInteractTrack(track(id = "ext:999", filePath = null)))

        assertTrue(canInteractTrack(track(id = "uuid-track-1", filePath = null)))
        assertTrue(canInteractTrack(track(id = "uuid-track-2", filePath = "/music/01.mp3")))
    }

    @Test
    fun filterPlayableTracks_excludesTracksWithoutFilePath() {
        val tracks = listOf(
            track(id = "ext:1", filePath = null),
            track(id = "uuid-1", filePath = null),
            track(id = "uuid-2", filePath = "/music/02.mp3"),
            track(id = "uuid-3", filePath = "   "),
            track(id = "uuid-4", filePath = "/music/04.mp3"),
        )

        val playable = filterPlayableTracks(tracks)
        assertEquals(listOf("uuid-2", "uuid-4"), playable.map { it.id })
    }
}
