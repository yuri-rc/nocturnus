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
