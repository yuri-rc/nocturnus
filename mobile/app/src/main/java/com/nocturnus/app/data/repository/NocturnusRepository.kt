package com.nocturnus.app.data.repository

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.api.BatchTracksRequest
import com.nocturnus.app.data.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.util.regex.Pattern

fun JsonObject.optString(key: String, default: String = ""): String =
    if (has(key) && !get(key).isJsonNull) get(key).asString else default

fun JsonObject.optNullableString(key: String): String? =
    if (has(key) && !get(key).isJsonNull) get(key).asString else null

fun JsonObject.optInt(key: String, default: Int = 0): Int =
    if (has(key) && !get(key).isJsonNull) try { get(key).asInt } catch (_: Exception) { default } else default

fun JsonObject.optNullableInt(key: String): Int? =
    if (has(key) && !get(key).isJsonNull) try { get(key).asInt } catch (_: Exception) { null } else null

fun JsonObject.optLong(key: String, default: Long = 0L): Long =
    if (has(key) && !get(key).isJsonNull) try { get(key).asLong } catch (_: Exception) { default } else default

fun JsonObject.optNullableLong(key: String): Long? =
    if (has(key) && !get(key).isJsonNull) try { get(key).asLong } catch (_: Exception) { null } else null

fun JsonObject.optDouble(key: String, default: Double = 0.0): Double =
    if (has(key) && !get(key).isJsonNull) try { get(key).asDouble } catch (_: Exception) { default } else default

fun JsonObject.optNullableDouble(key: String): Double? =
    if (has(key) && !get(key).isJsonNull) try { get(key).asDouble } catch (_: Exception) { null } else null

fun JsonObject.optBoolean(key: String, default: Boolean = false): Boolean =
    if (has(key) && !get(key).isJsonNull) try { get(key).asBoolean } catch (_: Exception) { default } else default

fun JsonObject.optNullableBoolean(key: String): Boolean? =
    if (has(key) && !get(key).isJsonNull) try { get(key).asBoolean } catch (_: Exception) { null } else null

class NocturnusRepository {
    private val api get() = ApiClient.apiService
    private val gson = Gson()

    private val artistMap = mutableMapOf<String, String>()
    private val artistCoverMap = mutableMapOf<String, String>()

    fun clearInMemoryCaches() {
        artistMap.clear()
        artistCoverMap.clear()
    }

    private suspend fun ensureArtists() = withContext(Dispatchers.IO) {
        if (artistMap.isNotEmpty()) return@withContext
        try {
            val res = api.getArtists(limit = 1000)
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("artists")
                array?.forEach { element ->
                    if (element.isJsonObject) {
                        val obj = element.asJsonObject
                        val id = obj.optString("id")
                        val name = obj.optString("name")
                        val cover = obj.optString("cover_path")
                        if (id.isNotBlank()) {
                            artistMap[id] = name
                            artistCoverMap[id] = cover
                        }
                    }
                }
            }
        } catch (_: Exception) {}
    }

    private fun parseAlbum(json: JsonObject): Album {
        val id = json.optString("id")
        val title = json.optString("title", "Álbum")
        val folderPath = json.optNullableString("folder_path")
        val coverPathRaw = json.optNullableString("cover_path")
        val year = json.optNullableInt("year")
        val createdAt = json.optNullableString("created_at")

        val artistId = json.optString("artist_id")
        val artistName = json.optNullableString("artist_name")
            ?: artistMap[artistId]
            ?: "Desconhecido"
        val rawArtistCover = json.optNullableString("artist_cover")
            ?: artistCoverMap[artistId]

        val artistCover = if (!rawArtistCover.isNullOrBlank()) {
            if (rawArtistCover.startsWith("http")) rawArtistCover else ApiClient.coverUrl(rawArtistCover)
        } else null

        val coverPath = if (!coverPathRaw.isNullOrBlank()) {
            ApiClient.coverUrl(coverPathRaw)
        } else {
            ApiClient.coverUrl(albumId = id)
        }

        return Album(
            id = id,
            title = title,
            folderPath = folderPath,
            coverPath = coverPath,
            year = year,
            createdAt = createdAt,
            artist = ArtistRef(
                id = artistId,
                name = artistName,
                coverPath = artistCover
            )
        )
    }

    private fun parseTrack(
        json: JsonObject,
        defaultAlbumTitle: String = "Álbum",
        defaultArtistName: String = "Desconhecido",
        defaultArtistCover: String? = null
    ): Track {
        val id = json.optString("id")
        val title = json.optString("title", "Faixa")
        val filePath = json.optNullableString("file_path")
        val trackNumber = json.optNullableInt("track_number")
        val duration = json.optDouble("duration", 0.0)
        val fileSize = json.optNullableLong("file_size")
        val bitrate = json.optNullableInt("bitrate")
        val spotifyId = json.optNullableString("spotify_id")
        val deezerId = json.optNullableString("deezer_id")
        val isrc = json.optNullableString("isrc")
        val popularity = json.optNullableInt("popularity")
        val previewUrl = json.optNullableString("preview_url")
        val createdAt = json.optNullableString("created_at")
        val lyrics = json.optNullableString("lyrics")
        val lyricsSynced = json.optNullableBoolean("lyrics_synced")

        val albumId = json.optString("album_id")
        val albumTitle = json.optString("album_title", defaultAlbumTitle)

        val trackArtistName = json.optNullableString("artist_name") ?: defaultArtistName
        val rawArtistCover = json.optNullableString("artist_cover") ?: defaultArtistCover
        val trackArtistCover = if (!rawArtistCover.isNullOrBlank()) {
            if (rawArtistCover.startsWith("http")) rawArtistCover else ApiClient.coverUrl(rawArtistCover)
        } else null

        val rawCover = json.optNullableString("cover_path")
        val coverPath = ApiClient.coverUrl(rawCover, trackId = id)

        val artistRef = ArtistRef(
            id = json.optString("artist_id"),
            name = trackArtistName,
            coverPath = trackArtistCover
        )

        val albumRef = AlbumRef(
            id = albumId,
            title = albumTitle,
            artist = artistRef
        )

        return Track(
            id = id,
            title = title,
            filePath = filePath,
            trackNumber = trackNumber,
            duration = duration,
            fileSize = fileSize,
            bitrate = bitrate,
            spotifyId = spotifyId,
            deezerId = deezerId,
            isrc = isrc,
            popularity = popularity,
            previewUrl = previewUrl,
            createdAt = createdAt,
            coverPath = coverPath,
            album = albumRef,
            artist = artistRef,
            lyrics = lyrics,
            lyricsSynced = lyricsSynced
        )
    }

    suspend fun getAlbums(artistId: String? = null): List<Album> = withContext(Dispatchers.IO) {
        try {
            ensureArtists()
            val res = api.getAlbums(artistId = artistId)
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("albums") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) parseAlbum(it.asJsonObject) else null
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getAlbum(id: String): Album? = withContext(Dispatchers.IO) {
        try {
            ensureArtists()
            val res = api.getAlbum(id)
            if (res.isSuccessful && res.body() != null) {
                return@withContext parseAlbum(res.body()!!)
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun getAlbumTracks(albumId: String): List<Track> = withContext(Dispatchers.IO) {
        try {
            val album = getAlbum(albumId)
            val res = api.getAlbumTracks(albumId)
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("tracks") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) {
                        parseTrack(
                            it.asJsonObject,
                            defaultAlbumTitle = album?.title ?: "Álbum",
                            defaultArtistName = album?.artist?.name ?: "Desconhecido",
                            defaultArtistCover = album?.artist?.coverPath
                        )
                    } else null
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getAlbumWithTracks(albumId: String): Pair<Album?, List<Track>> = withContext(Dispatchers.IO) {
        coroutineScope {
            val albumDeferred = async { getAlbum(albumId) }
            val tracksResDeferred = async {
                try {
                    api.getAlbumTracks(albumId)
                } catch (e: Exception) {
                    e.printStackTrace()
                    null
                }
            }
            val album = albumDeferred.await()
            val tracksRes = tracksResDeferred.await()
            val tracks = if (tracksRes != null && tracksRes.isSuccessful && tracksRes.body() != null) {
                val array = tracksRes.body()?.getAsJsonArray("tracks")
                array?.mapNotNull {
                    if (it.isJsonObject) {
                        parseTrack(
                            it.asJsonObject,
                            defaultAlbumTitle = album?.title ?: "Álbum",
                            defaultArtistName = album?.artist?.name ?: "Desconhecido",
                            defaultArtistCover = album?.artist?.coverPath
                        )
                    } else null
                } ?: emptyList()
            } else {
                emptyList()
            }
            Pair(album, tracks)
        }
    }

    suspend fun deleteAlbum(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.deleteAlbum(id).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getArtists(): List<Artist> = withContext(Dispatchers.IO) {
        try {
            val res = api.getArtists(limit = 1000)
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("artists") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) {
                        val obj = it.asJsonObject
                        val id = obj.optString("id")
                        val name = obj.optString("name")
                        val rawCover = obj.optNullableString("cover_path")
                        val cover = if (!rawCover.isNullOrBlank()) ApiClient.coverUrl(rawCover) else null
                        Artist(id = id, name = name, coverPath = cover)
                    } else null
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getArtist(id: String): Artist? = withContext(Dispatchers.IO) {
        try {
            val res = api.getArtist(id)
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val name = obj.optString("name")
                val rawCover = obj.optNullableString("cover_path")
                val cover = if (!rawCover.isNullOrBlank()) ApiClient.coverUrl(rawCover) else null
                val albums = getAlbums(artistId = id)
                return@withContext Artist(id = id, name = name, coverPath = cover, albums = albums)
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun getTrack(id: String): Track? = withContext(Dispatchers.IO) {
        try {
            val res = api.getTrack(id)
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val albumId = obj.optString("album_id")
                val album = if (albumId.isNotBlank()) getAlbum(albumId) else null
                return@withContext parseTrack(
                    obj,
                    defaultAlbumTitle = album?.title ?: "Álbum",
                    defaultArtistName = album?.artist?.name ?: "Desconhecido",
                    defaultArtistCover = album?.artist?.coverPath
                )
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun getTracksBatch(ids: List<String>): List<Track> = withContext(Dispatchers.IO) {
        val cleanIds = ids.filter { it.isNotBlank() }.distinct()
        if (cleanIds.isEmpty()) return@withContext emptyList()
        val result = mutableListOf<Track>()
        for (chunk in cleanIds.chunked(100)) {
            try {
                val res = api.getTracksBatch(BatchTracksRequest(chunk))
                if (res.isSuccessful && res.body() != null) {
                    val array = res.body()?.getAsJsonArray("tracks")
                    array?.forEach { element ->
                        if (element.isJsonObject) {
                            result.add(parseTrack(element.asJsonObject))
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }
        result
    }

    suspend fun getLyrics(trackId: String): LyricsResponse? = withContext(Dispatchers.IO) {
        try {
            val res = api.getLyrics(trackId)
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val lyrics = obj.optNullableString("lyrics")
                val synced = obj.optNullableBoolean("lyricsSynced") ?: obj.optNullableBoolean("lyrics_synced")
                return@withContext LyricsResponse(lyrics = lyrics, lyricsSynced = synced)
            }
        } catch (_: Exception) {}
        null
    }

    suspend fun getFavorites(): List<Track> = withContext(Dispatchers.IO) {
        try {
            val res = api.getFavorites()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("favorites") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) {
                        val obj = it.asJsonObject
                        parseTrack(
                            obj,
                            defaultAlbumTitle = obj.optString("album_title", "Álbum"),
                            defaultArtistName = obj.optString("artist_name", "Desconhecido"),
                            defaultArtistCover = obj.optNullableString("artist_cover")
                        )
                    } else null
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun addToFavorites(trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.addToFavorites(mapOf("trackId" to trackId)).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun removeFromFavorites(trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.removeFromFavorites(trackId).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getUsers(): Result<List<UserProfile>> = withContext(Dispatchers.IO) {
        try {
            val res = api.getUsers()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("users") ?: return@withContext Result.success(emptyList())
                val list = array.mapNotNull { el ->
                    if (el.isJsonObject) {
                        val obj = el.asJsonObject
                        val id = obj.optString("id")
                        val name = obj.optString("name")
                        val color = obj.optNullableString("color")?.takeIf { it.isNotBlank() } ?: "#521A41"
                        if (id.isNotBlank() && name.isNotBlank()) {
                            UserProfile(
                                id = id,
                                name = name,
                                color = color,
                                avatarUrl = obj.optNullableString("avatar_url"),
                                createdAt = obj.optLong("created_at", 0L)
                            )
                        } else null
                    } else null
                }
                return@withContext Result.success(list)
            }
            Result.failure(Exception("HTTP ${res.code()}"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createUser(name: String): Result<UserProfile> = withContext(Dispatchers.IO) {
        try {
            val res = api.createUser(mapOf("name" to name.trim()))
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val profile = UserProfile(
                    id = obj.optString("id"),
                    name = obj.optString("name", name.trim()),
                    color = obj.optNullableString("color")?.takeIf { it.isNotBlank() } ?: "#521A41",
                    avatarUrl = obj.optNullableString("avatar_url"),
                    createdAt = obj.optLong("created_at", 0L)
                )
                return@withContext Result.success(profile)
            }
            Result.failure(Exception("HTTP ${res.code()}"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteUser(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.deleteUser(id).isSuccessful
        } catch (e: Exception) {
            e.printStackTrace()
            false
        }
    }

    suspend fun getPlaylists(): List<Playlist> = withContext(Dispatchers.IO) {
        try {
            val res = api.getPlaylists()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("playlists") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) {
                        val p = it.asJsonObject
                        val id = p.optString("id")
                        val name = p.optString("name", "Playlist")
                        val desc = p.optNullableString("description")
                        val rawCover = p.optNullableString("cover_path")
                        val cover = if (!rawCover.isNullOrBlank()) {
                            if (rawCover.startsWith("http")) rawCover else ApiClient.coverUrl(rawCover)
                        } else null
                        val rawCovers = if (p.has("covers") && p.get("covers").isJsonArray) p.getAsJsonArray("covers") else null
                        val coversList = rawCovers?.mapNotNull { c ->
                            if (c.isJsonPrimitive) {
                                val str = c.asString
                                if (str.startsWith("http")) str else ApiClient.coverUrl(str)
                            } else null
                        } ?: emptyList()
                        val count = p.optInt("track_count", 0)
                        val duration = p.optLong("total_duration", 0L)
                        val createdAt = p.optString("created_at")
                        val userId = p.optNullableString("user_id")
                        val isShared = p.optInt("is_shared", 0) == 1 || p.optBoolean("is_shared", false)
                        val ownerName = p.optNullableString("ownerName")
                        Playlist(
                            id = id,
                            name = name,
                            description = desc,
                            coverPath = cover,
                            covers = coversList,
                            trackCount = count,
                            totalDurationSeconds = duration,
                            createdAt = createdAt,
                            userId = userId,
                            isShared = isShared,
                            ownerName = ownerName
                        )
                    } else null
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getPlaylist(id: String): Playlist? = withContext(Dispatchers.IO) {
        try {
            val res = api.getPlaylist(id)
            if (res.isSuccessful && res.body() != null) {
                val p = res.body()!!
                val name = p.optString("name", "Playlist")
                val desc = p.optNullableString("description")
                val rawCover = p.optNullableString("cover_path")
                val cover = if (!rawCover.isNullOrBlank()) {
                    if (rawCover.startsWith("http")) rawCover else ApiClient.coverUrl(rawCover)
                } else null
                val rawCovers = if (p.has("covers") && p.get("covers").isJsonArray) p.getAsJsonArray("covers") else null
                val coversList = rawCovers?.mapNotNull { c ->
                    if (c.isJsonPrimitive) {
                        val str = c.asString
                        if (str.startsWith("http")) str else ApiClient.coverUrl(str)
                    } else null
                } ?: emptyList()
                val rawTracks = if (p.has("tracks") && p.get("tracks").isJsonArray) p.getAsJsonArray("tracks") else null
                val tracksList = rawTracks?.mapNotNull { t ->
                    if (t.isJsonObject) {
                        val obj = t.asJsonObject
                        parseTrack(
                            obj,
                            defaultAlbumTitle = obj.optString("album_title", "Álbum"),
                            defaultArtistName = obj.optString("artist_name", "Desconhecido"),
                            defaultArtistCover = obj.optNullableString("artist_cover")
                        )
                    } else null
                } ?: emptyList()
                val count = p.optInt("track_count", tracksList.size)
                val duration = if (p.has("total_duration") && !p.get("total_duration").isJsonNull) {
                    p.optLong("total_duration", 0L)
                } else {
                    tracksList.sumOf { (it.duration ?: 0.0).toLong() }
                }
                return@withContext Playlist(
                    id = id,
                    name = name,
                    description = desc,
                    coverPath = cover,
                    covers = coversList,
                    trackCount = count,
                    totalDurationSeconds = duration,
                    userId = p.optNullableString("user_id"),
                    isShared = p.optInt("is_shared", 0) == 1 || p.optBoolean("is_shared", false),
                    ownerName = p.optNullableString("ownerName"),
                    tracks = tracksList
                )
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun createPlaylist(name: String, description: String? = null): Playlist? = withContext(Dispatchers.IO) {
        try {
            val map = mutableMapOf("name" to name)
            if (description != null) map["description"] = description
            val res = api.createPlaylist(map)
            if (res.isSuccessful && res.body() != null) {
                val p = res.body()!!
                return@withContext Playlist(
                    id = p.optString("id"),
                    name = p.optString("name", name),
                    description = p.optNullableString("description") ?: description,
                    trackCount = 0,
                    totalDurationSeconds = 0L,
                    userId = p.optNullableString("user_id"),
                    isShared = p.optInt("is_shared", 0) == 1 || p.optBoolean("is_shared", false),
                    ownerName = p.optNullableString("ownerName")
                )
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun updatePlaylistSharing(id: String, isShared: Boolean): Boolean = withContext(Dispatchers.IO) {
        try {
            val body = JsonObject().apply {
                addProperty("is_shared", isShared)
            }
            api.updatePlaylist(id, body).isSuccessful
        } catch (e: Exception) {
            e.printStackTrace()
            false
        }
    }

    suspend fun deletePlaylist(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.deletePlaylist(id).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun addTrackToPlaylist(playlistId: String, trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.addTrackToPlaylist(playlistId, mapOf("trackId" to trackId)).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun removeTrackFromPlaylist(playlistId: String, trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.removeTrackFromPlaylist(playlistId, trackId).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getRecentlyPlayed(): List<HomeActivityItem> = withContext(Dispatchers.IO) {
        try {
            val res = api.getRecentlyPlayed()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("items") ?: return@withContext emptyList()
                return@withContext array.mapNotNull { parseHomeItem(it.asJsonObject) }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getFrequentlyPlayed(): List<HomeActivityItem> = withContext(Dispatchers.IO) {
        try {
            val res = api.getFrequentlyPlayed()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("items") ?: return@withContext emptyList()
                return@withContext array.mapNotNull { parseHomeItem(it.asJsonObject) }
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getHomeDiscover(): Triple<List<HomeActivityItem>, List<HomeActivityItem>, List<HomeActivityItem>> = withContext(Dispatchers.IO) {
        try {
            val res = api.getHomeDiscover()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val recentAlbums = body.getAsJsonArray("recentAlbums")
                    ?.mapNotNull { if (it.isJsonObject) parseHomeItem(it.asJsonObject) else null }
                    ?: emptyList()
                val artists = body.getAsJsonArray("artists")
                    ?.mapNotNull { if (it.isJsonObject) parseHomeItem(it.asJsonObject) else null }
                    ?: emptyList()
                val sharedPlaylists = body.getAsJsonArray("sharedPlaylists")
                    ?.mapNotNull { if (it.isJsonObject) parseHomeItem(it.asJsonObject) else null }
                    ?: emptyList()
                return@withContext Triple(recentAlbums, artists, sharedPlaylists)
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        Triple(emptyList(), emptyList(), emptyList())
    }

    private fun parseHomeItem(obj: JsonObject): HomeActivityItem {
        val id = obj.optString("id")
        val type = obj.optString("type", "album")
        val title = obj.optString("title")
        val subtitle = obj.optString("subtitle")
        val rawCover = obj.optNullableString("coverPath")
        val cover = if (!rawCover.isNullOrBlank()) {
            if (rawCover.startsWith("http")) rawCover else ApiClient.coverUrl(rawCover)
        } else null
        val rawCovers = if (obj.has("covers") && obj.get("covers").isJsonArray) obj.getAsJsonArray("covers") else null
        val coversList = rawCovers?.mapNotNull { c ->
            if (c.isJsonPrimitive) {
                val str = c.asString
                if (str.startsWith("http")) str else ApiClient.coverUrl(str)
            } else null
        } ?: emptyList()
        val artistId = obj.optNullableString("artistId")
        val artistName = obj.optNullableString("artistName")
        val albumId = obj.optNullableString("albumId")
        val trackCount = obj.optNullableInt("trackCount")
        val playCount = obj.optInt("playCount", 0)
        val lastPlayedAt = obj.optLong("lastPlayedAt", 0L)

        return HomeActivityItem(
            id = id,
            type = type,
            title = title,
            subtitle = subtitle,
            coverPath = cover,
            covers = coversList,
            artistId = artistId,
            artistName = artistName,
            albumId = albumId,
            trackCount = trackCount,
            playCount = playCount,
            lastPlayedAt = lastPlayedAt
        )
    }

    suspend fun recordPlayback(itemType: String, itemId: String, trackId: String) = withContext(Dispatchers.IO) {
        try {
            api.recordPlayback(
                mapOf(
                    "itemType" to itemType,
                    "itemId" to itemId,
                    "trackId" to trackId
                )
            )
        } catch (_: Exception) {}
    }

    suspend fun recordPlay(
        trackId: String,
        listenedSeconds: Int,
        completed: Boolean,
        sourceType: String?,
        deviceId: String?,
        playInstanceId: String?,
        clientEventId: String?
    ) = withContext(Dispatchers.IO) {
        try {
            val body = com.google.gson.JsonObject().apply {
                addProperty("trackId", trackId)
                addProperty("listenedSeconds", listenedSeconds)
                addProperty("completed", completed)
                if (!sourceType.isNullOrBlank()) addProperty("sourceType", sourceType)
                if (!deviceId.isNullOrBlank()) addProperty("deviceId", deviceId)
                if (!playInstanceId.isNullOrBlank()) addProperty("playInstanceId", playInstanceId)
                if (!clientEventId.isNullOrBlank()) addProperty("clientEventId", clientEventId)
            }
            api.recordPlay(body)
        } catch (_: Exception) {}
    }

    suspend fun search(query: String): Result<Pair<List<SearchItem>, List<SearchItem>>> = withContext(Dispatchers.IO) {
        try {
            val res = api.search(query)
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val localGroup = if (body.has("local") && body.get("local").isJsonObject) body.getAsJsonObject("local") else null
                val externalGroup = if (body.has("external") && body.get("external").isJsonObject) body.getAsJsonObject("external") else null
                val localItems = parseSearchGroup(localGroup, isLocal = true)
                val externalItems = parseSearchGroup(externalGroup, isLocal = false)
                return@withContext Result.success(Pair(localItems, externalItems))
            }
            Result.failure(IllegalStateException("Erro HTTP ${res.code()} na busca"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun parseSearchGroup(group: JsonObject?, isLocal: Boolean): List<SearchItem> {
        if (group == null) return emptyList()
        val items = mutableListOf<SearchItem>()

        val artists = if (group.has("artists") && group.get("artists").isJsonArray) group.getAsJsonArray("artists") else null
        artists?.forEach {
            if (it.isJsonObject) {
                val a = it.asJsonObject
                val id = a.optNullableString("id")
                val name = a.optString("name")
                val rawImg = a.optNullableString("cover_path") ?: a.optNullableString("image")
                val img = if (!rawImg.isNullOrBlank()) ApiClient.coverUrl(rawImg) else null
                items.add(SearchItem.ArtistItem(id = id, name = name, image = img, local = isLocal))
            }
        }

        val albums = if (group.has("albums") && group.get("albums").isJsonArray) group.getAsJsonArray("albums") else null
        albums?.forEach {
            if (it.isJsonObject) {
                val al = it.asJsonObject
                val id = al.optNullableString("id")
                val title = al.optString("title")
                val artist = al.optNullableString("artist_name") ?: al.optString("artist")
                val rawCover = al.optNullableString("cover_path") ?: al.optNullableString("image")
                val cover = ApiClient.coverUrl(rawCover, albumId = id)
                val spotifyId = al.optNullableString("spotifyId")
                val downloadStatus = al.optNullableString("downloadStatus")
                val localAlbumId = al.optNullableString("localAlbumId")
                items.add(
                    SearchItem.AlbumItem(
                        id = id,
                        title = title,
                        artist = artist,
                        cover = cover,
                        spotifyId = spotifyId,
                        local = isLocal,
                        downloadStatus = downloadStatus,
                        localAlbumId = localAlbumId
                    )
                )
            }
        }

        val tracks = if (group.has("tracks") && group.get("tracks").isJsonArray) group.getAsJsonArray("tracks") else null
        tracks?.forEach {
            if (it.isJsonObject) {
                val t = it.asJsonObject
                val id = t.optNullableString("id")
                val title = t.optString("title")
                val artist = t.optNullableString("artist_name") ?: t.optString("artist")
                val album = t.optNullableString("album_title") ?: t.optNullableString("album")
                val rawCover = t.optNullableString("cover_path") ?: t.optNullableString("image") ?: t.optNullableString("albumImage")
                val cover = ApiClient.coverUrl(rawCover, trackId = id)
                val spotifyId = t.optNullableString("spotifyId") ?: id
                val isrc = t.optNullableString("isrc")
                val duration = t.optNullableDouble("duration")
                val albumId = t.optNullableString("album_id")
                val downloadStatus = t.optNullableString("downloadStatus")
                val localAlbumId = t.optNullableString("localAlbumId")
                val localTrackId = t.optNullableString("localTrackId")
                items.add(SearchItem.TrackItem(
                    id = id,
                    title = title,
                    artist = artist,
                    album = album,
                    cover = cover,
                    spotifyId = spotifyId,
                    isrc = isrc,
                    duration = duration,
                    albumId = albumId,
                    local = isLocal,
                    downloadStatus = downloadStatus,
                    localAlbumId = localAlbumId,
                    localTrackId = localTrackId
                ))
            }
        }

        return items
    }

    suspend fun getDownloadSessions(): List<DownloadSession> =
        getDownloadSessionsResult().getOrDefault(emptyList())

    suspend fun getDownloadSessionsResult(): Result<List<DownloadSession>> = withContext(Dispatchers.IO) {
        try {
            val res = api.getDownloadSessions()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("sessions")
                    ?: return@withContext Result.success(emptyList())
                val list = array.mapNotNull {
                    if (it.isJsonObject) {
                        val s = it.asJsonObject
                        val key = s.optString("key")
                        val title = s.optString("title")
                        val artist = s.optString("artist")
                        val albumId = s.optNullableString("albumId")
                        val rawCover = s.optNullableString("coverPath")
                        val cover = if (!rawCover.isNullOrBlank()) ApiClient.coverUrl(rawCover) else null
                        val total = s.optInt("total", 0)
                        val failed = s.optInt("failed", 0)
                        val pending = s.optInt("pending", 0)
                        val running = s.optInt("running", 0)
                        val completed = s.optInt("completed", 0)
                        val tracksArray = if (s.has("tracks") && s.get("tracks").isJsonArray) s.getAsJsonArray("tracks") else null
                        val tracks = tracksArray?.mapNotNull { item ->
                            if (item.isJsonObject) {
                                val t = item.asJsonObject
                                val queryObj = if (t.has("query") && t.get("query").isJsonObject) {
                                    t.getAsJsonObject("query")
                                } else null
                                val sourceUrl = t.optNullableString("sourceUrl")
                                    ?: queryObj?.optNullableString("sourceUrl")
                                DownloadTrackItem(
                                    jobId = t.optString("jobId"),
                                    status = t.optString("status", "pending"),
                                    error = t.optNullableString("error"),
                                    title = t.optString("title"),
                                    artist = t.optString("artist"),
                                    album = t.optNullableString("album"),
                                    isrc = t.optNullableString("isrc"),
                                    duration = t.optNullableDouble("duration"),
                                    retryCount = t.optInt("retryCount", 0),
                                    query = queryObj,
                                    sourceUrl = sourceUrl
                                )
                            } else null
                        } ?: emptyList()

                        DownloadSession(
                            key = key,
                            title = title,
                            artist = artist,
                            albumId = albumId,
                            coverPath = cover,
                            tracks = tracks,
                            total = total,
                            failed = failed,
                            pending = pending,
                            running = running,
                            completed = completed
                        )
                    } else null
                }
                return@withContext Result.success(list)
            }
            Result.failure(IllegalStateException("Erro HTTP ${res.code()} ao carregar downloads"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun downloadTrack(query: Map<String, Any>): Boolean = withContext(Dispatchers.IO) {
        try {
            val json = JsonObject().apply {
                addProperty("type", "track")
                val queryObj = JsonObject()
                query.forEach { (k, v) ->
                    when (v) {
                        is String -> queryObj.addProperty(k, v)
                        is Number -> queryObj.addProperty(k, v)
                        is Boolean -> queryObj.addProperty(k, v)
                    }
                }
                add("query", queryObj)
            }
            api.downloadTrack(json).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun downloadAlbum(spotifyAlbumId: String?, query: String? = null): Boolean = withContext(Dispatchers.IO) {
        try {
            val body = buildMap {
                if (!spotifyAlbumId.isNullOrBlank()) put("spotifyAlbumId", spotifyAlbumId)
                if (!query.isNullOrBlank()) put("query", query)
            }
            if (body.isEmpty()) return@withContext false
            api.downloadAlbum(body).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getDownloadWorkerStatus(): DownloadWorkerStatus = withContext(Dispatchers.IO) {
        try {
            val res = api.getDownloadWorkerStatus()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                return@withContext DownloadWorkerStatus(
                    running = obj.optBoolean("running", false),
                    currentJobId = obj.optNullableString("currentJobId"),
                    progress = obj.optInt("progress", 0),
                    currentTitle = obj.optNullableString("currentTitle")
                )
            }
        } catch (_: Exception) {}
        DownloadWorkerStatus()
    }

    suspend fun retryJob(jobId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.retryJob(jobId).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun retryWithLink(jobId: String, query: JsonObject?, sourceUrl: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val item = JsonObject().apply {
                addProperty("jobId", jobId)
                addProperty("sourceUrl", sourceUrl)
                add("query", query ?: JsonObject())
            }
            val body = JsonObject().apply {
                val items = com.google.gson.JsonArray()
                items.add(item)
                add("items", items)
            }
            api.retryWithLink(body).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun cancelJob(jobId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            api.cancelJob(jobId).isSuccessful
        } catch (_: Exception) {
            false
        }
    }

    suspend fun syncPlaybackQueue(currentIndex: Int, queueTrackIds: List<String>) = withContext(Dispatchers.IO) {
        if (queueTrackIds.isEmpty()) return@withContext
        try {
            val json = JsonObject().apply {
                addProperty("currentIndex", currentIndex)
                val array = com.google.gson.JsonArray()
                queueTrackIds.forEach { tid ->
                    val obj = JsonObject()
                    obj.addProperty("trackId", tid)
                    array.add(obj)
                }
                add("queue", array)
            }
            api.syncPlaybackQueue(json)
        } catch (_: Exception) {}
    }

    suspend fun getAvailableRetrospectives(): com.nocturnus.app.data.model.RetrospectiveAvailableResponse =
        withContext(Dispatchers.IO) {
            try {
                val res = api.getAvailableRetrospectives()
                if (res.isSuccessful && res.body() != null) {
                    return@withContext res.body()!!
                }
            } catch (e: Exception) {
                e.printStackTrace()
            }
            com.nocturnus.app.data.model.RetrospectiveAvailableResponse()
        }

    suspend fun getRetrospective(
        type: String,
        key: String,
    ): com.nocturnus.app.data.model.RetrospectivePayload? = withContext(Dispatchers.IO) {
        try {
            val res = api.getRetrospective(type, key)
            if (res.isSuccessful) {
                return@withContext res.body()?.payload
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    suspend fun markRetrospectiveSeen(type: String, key: String): Boolean =
        withContext(Dispatchers.IO) {
            try {
                api.markRetrospectiveSeen(type, key).isSuccessful
            } catch (_: Exception) {
                false
            }
        }

    suspend fun getDebugMockRetrospective(
        type: String,
    ): com.nocturnus.app.data.model.RetrospectivePayload? = withContext(Dispatchers.IO) {
        try {
            val res = api.getDebugMockRetrospective(type)
            if (res.isSuccessful) {
                return@withContext res.body()
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
        null
    }

    companion object {
        fun parseLrc(lrcContent: String): List<ParsedLyricLine> {
            val lines = lrcContent.lines()
            val parsed = mutableListOf<ParsedLyricLine>()
            val pattern = Pattern.compile("\\[(\\d{2}):(\\d{2})\\.(\\d{2,3})\\](.*)")

            for (line in lines) {
                val matcher = pattern.matcher(line.trim())
                if (matcher.matches()) {
                    val min = matcher.group(1)?.toLongOrNull() ?: 0L
                    val sec = matcher.group(2)?.toLongOrNull() ?: 0L
                    val msPart = matcher.group(3) ?: "00"
                    val ms = if (msPart.length == 2) msPart.toLong() * 10 else msPart.toLong()
                    val totalMs = (min * 60 + sec) * 1000 + ms
                    val text = matcher.group(4)?.trim() ?: ""
                    parsed.add(ParsedLyricLine(timeMs = totalMs, text = text))
                } else if (line.isNotBlank() && !line.startsWith("[")) {
                    parsed.add(ParsedLyricLine(timeMs = -1L, text = line.trim()))
                }
            }
            return parsed.sortedBy { if (it.timeMs >= 0) it.timeMs else 0L }
        }
    }
}
