package com.nocturnus.app.ui.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BottomBarVisibilityTest {

    @Test
    fun `TOP_LEVEL_ROUTES contains exactly HOME, SEARCH and LIBRARY`() {
        assertEquals(
            setOf(
                NocturnusRoutes.HOME,
                NocturnusRoutes.SEARCH,
                NocturnusRoutes.LIBRARY,
            ),
            NocturnusRoutes.TOP_LEVEL_ROUTES,
        )
        assertEquals(3, NocturnusRoutes.TOP_LEVEL_ROUTES.size)
    }

    @Test
    fun `shouldShowBottomBar returns true for top-level routes`() {
        assertTrue(NocturnusRoutes.shouldShowBottomBar(NocturnusRoutes.HOME))
        assertTrue(NocturnusRoutes.shouldShowBottomBar(NocturnusRoutes.SEARCH))
        assertTrue(NocturnusRoutes.shouldShowBottomBar(NocturnusRoutes.LIBRARY))
    }

    @Test
    fun `shouldShowBottomBar returns true on cold start when route is null`() {
        assertTrue(NocturnusRoutes.shouldShowBottomBar(null))
    }

    @Test
    fun `shouldShowBottomBar returns false for all secondary routes`() {
        val secondaryRoutes = listOf(
            NocturnusRoutes.FAVORITES,
            NocturnusRoutes.DOWNLOADS,
            NocturnusRoutes.RETROSPECTIVES,
            NocturnusRoutes.DISCOVER_WEEKLY,
            NocturnusRoutes.SETTINGS,
            NocturnusRoutes.ALBUM_DETAIL,
            NocturnusRoutes.PLAYLIST_DETAIL,
            NocturnusRoutes.ARTIST_DETAIL,
            NocturnusRoutes.ARTIST_FAVORITES,
            NocturnusRoutes.ARTIST_RADIO,
            NocturnusRoutes.RELEASE_DETAIL,
            NocturnusRoutes.DOWNLOAD_SESSION_DETAIL,
        )

        secondaryRoutes.forEach { route ->
            assertFalse("Expected bottom bar hidden for $route", NocturnusRoutes.shouldShowBottomBar(route))
        }
    }

    @Test
    fun `shouldShowBottomBar returns false for future or unknown routes`() {
        val unknownRoutes = listOf(
            "albums/123",
            "radio/artist-1",
            "discover-weekly",
            "settings",
            "home/sub",
            "",
        )

        unknownRoutes.forEach { route ->
            assertFalse("Expected bottom bar hidden for $route", NocturnusRoutes.shouldShowBottomBar(route))
        }
    }
}
