package com.nocturnus.app.data.api

import com.google.gson.JsonObject
import com.nocturnus.app.data.model.ArtistReleaseSyncResponse
import com.nocturnus.app.data.model.RetrospectiveAvailableResponse
import com.nocturnus.app.data.model.RetrospectiveDetailResponse
import com.nocturnus.app.data.model.RetrospectivePayload
import retrofit2.Response
import retrofit2.http.*

data class BatchTracksRequest(
    val ids: List<String>
)

interface NocturnusApiService {

    @GET("health")
    suspend fun health(): Response<JsonObject>

    @GET("api/albums")
    suspend fun getAlbums(
        @Query("artistId") artistId: String? = null,
        @Query("limit") limit: Int = 1000
    ): Response<JsonObject>

    @GET("api/albums/{id}")
    suspend fun getAlbum(
        @Path("id") id: String,
        @Query("refresh") refresh: Boolean? = null,
    ): Response<JsonObject>

    @GET("api/albums/{id}/tracks")
    suspend fun getAlbumTracks(
        @Path("id") id: String,
        @Query("refresh") refresh: Boolean? = null,
    ): Response<JsonObject>

    @POST("api/albums/{id}/download-missing")
    suspend fun downloadMissingAlbumTracks(@Path("id") id: String): Response<JsonObject>

    @DELETE("api/albums/{id}")
    suspend fun deleteAlbum(@Path("id") id: String): Response<Unit>

    @POST("api/albums/{id}/save")
    suspend fun saveAlbum(@Path("id") albumId: String): Response<Unit>

    @DELETE("api/albums/{id}/save")
    suspend fun unsaveAlbum(@Path("id") albumId: String): Response<Unit>

    @GET("api/artists")
    suspend fun getArtists(@Query("limit") limit: Int = 1000): Response<JsonObject>

    @GET("api/artists/{id}")
    suspend fun getArtist(
        @Path("id") id: String,
        @Query("refresh") refresh: Boolean? = null,
    ): Response<JsonObject>

    @GET("api/artists/{id}/albums")
    suspend fun getArtistAlbums(
        @Path("id") artistId: String,
        @Query("refresh") refresh: Boolean? = null,
        @Query("cursor") cursor: String? = null,
    ): Response<JsonObject>

    @POST("api/artists/{id}/follow")
    suspend fun followArtist(
        @Path("id") artistId: String,
        @Body body: Map<String, String>? = null,
    ): Response<JsonObject>

    @DELETE("api/artists/{id}/follow")
    suspend fun unfollowArtist(@Path("id") artistId: String): Response<Unit>

    @GET("api/artists/{id}/favorites")
    suspend fun getArtistFavorites(@Path("id") id: String): Response<JsonObject>

    @GET("api/tracks/{id}")
    suspend fun getTrack(@Path("id") id: String): Response<JsonObject>

    @POST("api/tracks/batch")
    suspend fun getTracksBatch(@Body body: BatchTracksRequest): Response<JsonObject>

    @POST("api/tracks/{id}/lyrics")
    suspend fun getLyrics(@Path("id") id: String): Response<JsonObject>

    @GET("api/users")
    suspend fun getUsers(): Response<JsonObject>

    @POST("api/users")
    suspend fun createUser(@Body body: Map<String, String>): Response<JsonObject>

    @DELETE("api/users/{id}")
    suspend fun deleteUser(@Path("id") id: String): Response<Unit>

    @GET("api/playlists")
    suspend fun getPlaylists(): Response<JsonObject>

    @GET("api/playlists/{id}")
    suspend fun getPlaylist(@Path("id") id: String): Response<JsonObject>

    @POST("api/playlists")
    suspend fun createPlaylist(@Body body: Map<String, String>): Response<JsonObject>

    @PATCH("api/playlists/{id}")
    suspend fun updatePlaylist(
        @Path("id") id: String,
        @Body body: JsonObject
    ): Response<JsonObject>

    @DELETE("api/playlists/{id}")
    suspend fun deletePlaylist(@Path("id") id: String): Response<Unit>

    @POST("api/playlists/{id}/tracks")
    suspend fun addTrackToPlaylist(
        @Path("id") playlistId: String,
        @Body body: Map<String, String>
    ): Response<Unit>

    @DELETE("api/playlists/{id}/tracks/{trackId}")
    suspend fun removeTrackFromPlaylist(
        @Path("id") playlistId: String,
        @Path("trackId") trackId: String
    ): Response<Unit>

    @GET("api/favorites")
    suspend fun getFavorites(): Response<JsonObject>

    @POST("api/favorites")
    suspend fun addToFavorites(@Body body: Map<String, String>): Response<Unit>

    @DELETE("api/favorites/{trackId}")
    suspend fun removeFromFavorites(@Path("trackId") trackId: String): Response<Unit>

    @GET("api/home/recently-played")
    suspend fun getRecentlyPlayed(): Response<JsonObject>

    @GET("api/home/frequently-played")
    suspend fun getFrequentlyPlayed(): Response<JsonObject>

    @GET("api/home/discover")
    suspend fun getHomeDiscover(): Response<JsonObject>

    @POST("api/home/record")
    suspend fun recordPlayback(@Body body: JsonObject): Response<Unit>

    @POST("api/home/record/batch")
    suspend fun recordPlaybackBatch(@Body body: JsonObject): Response<JsonObject>

    @POST("api/plays")
    suspend fun recordPlay(@Body body: JsonObject): Response<JsonObject>

    @POST("api/plays/batch")
    suspend fun recordPlaysBatch(@Body body: JsonObject): Response<JsonObject>

    @GET("api/search")
    suspend fun search(@Query("q") query: String): Response<JsonObject>

    @GET("api/search/local")
    suspend fun searchLocal(@Query("q") query: String): Response<JsonObject>

    @GET("api/search/external")
    suspend fun searchExternal(@Query("q") query: String): Response<JsonObject>

    @GET("api/downloads/sessions")
    suspend fun getDownloadSessions(): Response<JsonObject>

    @GET("api/downloads/worker-status")
    suspend fun getDownloadWorkerStatus(): Response<JsonObject>

    @POST("api/downloads")
    suspend fun downloadTrack(@Body body: JsonObject): Response<JsonObject>

    @POST("api/downloads/album")
    suspend fun downloadAlbum(@Body body: Map<String, String>): Response<JsonObject>

    @POST("api/downloads/{id}/retry")
    suspend fun retryJob(@Path("id") jobId: String): Response<JsonObject>

    @POST("api/downloads/retry-with-link")
    suspend fun retryWithLink(@Body body: JsonObject): Response<JsonObject>

    @POST("api/downloads/{id}/cancel")
    suspend fun cancelJob(@Path("id") jobId: String): Response<Unit>

    @POST("api/playback/queue")
    suspend fun syncPlaybackQueue(@Body body: JsonObject): Response<Unit>

    @GET("api/retrospective/available")
    suspend fun getAvailableRetrospectives(): Response<RetrospectiveAvailableResponse>

    @GET("api/retrospective/{type}/{key}")
    suspend fun getRetrospective(
        @Path("type") type: String,
        @Path("key") key: String,
    ): Response<RetrospectiveDetailResponse>

    @POST("api/retrospective/{type}/{key}/seen")
    suspend fun markRetrospectiveSeen(
        @Path("type") type: String,
        @Path("key") key: String,
    ): Response<Unit>

    @GET("api/retrospective/debug-mock")
    suspend fun getDebugMockRetrospective(
        @Query("type") type: String,
    ): Response<RetrospectivePayload>

    @GET("api/releases")
    suspend fun getReleases(
        @Query("scope") scope: String = "home",
        @Query("artistId") artistId: String? = null,
    ): Response<JsonObject>

    @GET("api/releases/{id}")
    suspend fun getRelease(@Path("id") id: String): Response<JsonObject>

    @POST("api/releases/{id}/seen")
    suspend fun markReleaseSeen(@Path("id") id: String): Response<JsonObject>

    @POST("api/releases/seen-all")
    suspend fun markAllReleasesSeen(): Response<JsonObject>

    @POST("api/releases/{id}/dismiss")
    suspend fun dismissRelease(@Path("id") id: String): Response<JsonObject>

    @POST("api/releases/{id}/download")
    suspend fun downloadRelease(@Path("id") id: String): Response<JsonObject>

    @POST("api/releases/{id}/tracks/{trackId}/download")
    suspend fun downloadReleaseTrack(
        @Path("id") releaseId: String,
        @Path("trackId") trackId: String,
    ): Response<JsonObject>

    @POST("api/releases/sync/{artistId}")
    suspend fun syncArtistReleases(
        @Path("artistId") artistId: String,
    ): Response<ArtistReleaseSyncResponse>

    @POST("api/tracks/{id}/download")
    suspend fun downloadLibraryTrack(@Path("id") trackId: String): Response<JsonObject>

    @GET("api/radio/artist/{artistId}")
    suspend fun getArtistRadio(@Path("artistId") artistId: String): Response<JsonObject>

    @POST("api/radio/artist/{artistId}/generate")
    suspend fun generateArtistRadio(@Path("artistId") artistId: String): Response<JsonObject>

    @POST("api/radio/artist/{artistId}/save-playlist")
    suspend fun saveRadioAsPlaylist(
        @Path("artistId") artistId: String,
        @Body body: Map<String, String> = emptyMap(),
    ): Response<JsonObject>

    @GET("api/radio/blocked-artists")
    suspend fun getBlockedArtists(): Response<JsonObject>

    @POST("api/radio/blocked-artists")
    suspend fun blockArtist(@Body body: Map<String, Any>): Response<JsonObject>

    @DELETE("api/radio/blocked-artists/{artistNameNorm}")
    suspend fun unblockArtist(@Path("artistNameNorm") artistNameNorm: String): Response<Unit>

    @GET("api/radio/discover-weekly")
    suspend fun getDiscoverWeekly(): Response<JsonObject>

    @POST("api/radio/discover-weekly/save-playlist")
    suspend fun saveDiscoverWeeklyAsPlaylist(
        @Body body: Map<String, String> = emptyMap(),
    ): Response<JsonObject>

    @POST("api/radio/discover-weekly/debug-generate")
    suspend fun debugGenerateDiscoverWeekly(
        @Body body: Map<String, String> = emptyMap(),
    ): Response<JsonObject>

    @GET("api/radio/autoplay")
    suspend fun getAutoplayTracks(
        @Query("seedTrackId") seedTrackId: String,
        @Query("exclude") exclude: String? = null,
        @Query("limit") limit: Int = 10,
    ): Response<JsonObject>

    @POST("api/radio/autoplay")
    suspend fun getAutoplayTracksPost(
        @Body body: AutoplayRequest,
    ): Response<JsonObject>
}

data class AutoplayRequest(
    val seedTrackIds: List<String>,
    val excludeIds: List<String>,
    val limit: Int = 10,
)
