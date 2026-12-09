package com.nocturnus.app.data.model

data class ArtistRadio(
    val id: String,
    val userId: String,
    val artistId: String,
    val artistName: String,
    val artistCover: String? = null,
    val status: String = "idle",
    val targetCount: Int = 50,
    val readyCount: Int = 0,
    val failedCount: Int = 0,
    val featuredArtists: List<String> = emptyList(),
    val generatedAt: Long? = null,
    val updatedAt: Long = 0L,
)

data class ArtistRadioResponse(
    val radio: ArtistRadio? = null,
    val tracks: List<Track> = emptyList(),
)

data class BlockedArtist(
    val artistNameNorm: String,
    val artistName: String,
    val mbid: String? = null,
    val deezerId: Int? = null,
    val createdAt: Long = 0L,
)

data class WeeklyDiscovery(
    val id: String,
    val userId: String,
    val weekKey: String,
    val status: String,
    val targetCount: Int,
    val readyCount: Int,
    val failedCount: Int,
    val seedArtists: List<String> = emptyList(),
    val covers: List<String> = emptyList(),
    val generatedAt: Long = 0L,
    val updatedAt: Long = 0L,
)

data class WeeklyDiscoveryResponse(
    val discovery: WeeklyDiscovery?,
    val tracks: List<Track>,
)
