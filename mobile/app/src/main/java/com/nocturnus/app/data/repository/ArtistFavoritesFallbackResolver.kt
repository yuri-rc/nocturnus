package com.nocturnus.app.data.repository

import com.nocturnus.app.data.model.Artist

object ArtistFavoritesFallbackResolver {
    fun resolveFallbackArtist(
        artistId: String,
        offlineArtist: Artist?,
        dbArtistName: String?,
        dbArtistCover: String?,
        cachedArtistName: String?,
        cachedArtistCover: String?,
        firstTrackArtistName: String?,
        firstTrackArtistCover: String?,
        hasTracks: Boolean,
    ): Artist? {
        if (offlineArtist != null) return offlineArtist

        val isNameFallback = artistId.startsWith("name:")
        val nameFromFallbackId = if (isNameFallback) {
            artistId.removePrefix("name:").trim().takeIf { it.isNotBlank() }
        } else {
            null
        }

        val resolvedName = cleanName(dbArtistName)
            ?: cleanName(cachedArtistName)
            ?: cleanName(firstTrackArtistName)
            ?: nameFromFallbackId
            ?: if (hasTracks) "Artista" else null

        if (resolvedName == null) return null

        val resolvedCover = dbArtistCover?.takeIf { it.isNotBlank() }
            ?: cachedArtistCover?.takeIf { it.isNotBlank() }
            ?: firstTrackArtistCover?.takeIf { it.isNotBlank() }

        return Artist(
            id = artistId,
            name = resolvedName,
            coverPath = resolvedCover,
        )
    }

    private fun cleanName(raw: String?): String? {
        val trimmed = raw?.trim() ?: return null
        if (trimmed.isBlank() || trimmed.equals("Desconhecido", ignoreCase = true)) return null
        return trimmed
    }
}
