package com.nocturnus.app.ui.navigation

import android.net.Uri

object NocturnusRoutes {
    const val HOME = "home"
    const val SEARCH = "search"
    const val LIBRARY = "library"

    const val FAVORITES = "favorites"
    const val DOWNLOADS = "downloads"
    const val RETROSPECTIVES = "retrospectives"
    const val DISCOVER_WEEKLY = "discover-weekly"
    const val SETTINGS = "settings"

    const val ALBUM_DETAIL = "albums/{albumId}"
    const val PLAYLIST_DETAIL = "playlists/{playlistId}"
    const val ARTIST_DETAIL = "artists/{artistId}"
    const val ARTIST_FAVORITES = "artists/{artistId}/favorites"
    const val ARTIST_RADIO = "artists/{artistId}/radio"
    const val RELEASE_DETAIL = "releases/{releaseId}"
    const val DOWNLOAD_SESSION_DETAIL = "downloads/{sessionId}"
    const val EXTERNAL_ARTIST = "external/artists/{externalId}"
    const val EXTERNAL_ALBUM = "external/albums/{externalId}"

    val TOP_LEVEL_ROUTES: Set<String> = setOf(
        HOME,
        SEARCH,
        LIBRARY,
    )

    fun shouldShowBottomBar(currentRoute: String?): Boolean {
        val effectiveRoute = currentRoute ?: HOME
        return effectiveRoute in TOP_LEVEL_ROUTES
    }

    fun albumDetail(albumId: String) = "albums/$albumId"
    fun playlistDetail(playlistId: String) = "playlists/$playlistId"
    fun artistDetail(artistId: String) = "artists/$artistId"
    fun artistFavorites(artistId: String) = "artists/$artistId/favorites"
    fun artistRadio(artistId: String) = "artists/$artistId/radio"
    fun releaseDetail(releaseId: String) = "releases/$releaseId"
    fun downloadSessionDetail(sessionId: String) = "downloads/${Uri.encode(sessionId)}"
    fun externalArtist(externalId: String) = "external/artists/${Uri.encode(externalId)}"
    fun externalAlbum(externalId: String) = "external/albums/${Uri.encode(externalId)}"
}
