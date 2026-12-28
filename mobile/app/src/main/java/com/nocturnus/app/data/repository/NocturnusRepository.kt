package com.nocturnus.app.data.repository

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.api.BatchTracksRequest
import com.nocturnus.app.data.model.*
import com.nocturnus.app.data.offline.OfflineDatabase
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.data.offline.OfflineTrackRecord
import com.nocturnus.app.data.offline.RetrospectiveStateRecord
import com.nocturnus.app.data.sync.DataDomain
import com.nocturnus.app.ui.AppDependencies
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.io.IOException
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

    private fun invalidate(vararg domains: DataDomain) {
        AppDependencies.dataInvalidationBus.invalidate(*domains)
    }

    private fun cacheArtistMetadata(id: String, name: String?, rawCover: String?) {
        if (id.isBlank()) return
        if (!name.isNullOrBlank()) artistMap[id] = name
        if (!rawCover.isNullOrBlank()) artistCoverMap[id] = rawCover
    }

    private fun cachedArtistCoverUrl(artistId: String): String? {
        val raw = artistCoverMap[artistId]?.takeIf { it.isNotBlank() } ?: return null
        return if (raw.startsWith("http")) raw else ApiClient.coverUrl(raw)
    }

    private fun isReachable(): Boolean =
        !AppDependencies.isOfflineInitialized || AppDependencies.reachabilityMonitor.isServerReachable.value

    private fun markSuccess() {
        if (AppDependencies.isOfflineInitialized) {
            AppDependencies.reachabilityMonitor.reportNetworkSuccess()
        }
    }

    private fun markFailureIfNetwork(e: Exception) {
        if (e is IOException && AppDependencies.isOfflineInitialized) {
            AppDependencies.reachabilityMonitor.reportNetworkFailure()
        }
    }
    private suspend fun ensureArtists() = withContext(Dispatchers.IO) {
        if (artistMap.isNotEmpty() || !isReachable()) return@withContext
        try {
            val res = api.getArtists(limit = 1000)
            markSuccess()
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
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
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

        val coverPath = when {
            !coverPathRaw.isNullOrBlank() -> ApiClient.coverUrl(coverPathRaw)
            !json.optNullableString("image").isNullOrBlank() -> json.optNullableString("image")
            !id.startsWith("td:") && !id.startsWith("dz:") -> ApiClient.coverUrl(albumId = id)
            else -> null
        }

        val isSaved = json.optBoolean("is_saved", false) ||
            json.optBoolean("isSaved", false) ||
            json.optInt("is_saved", 0) == 1

        val externalId = json.optNullableString("external_id") ?: json.optNullableString("externalId")
        val localAlbumId = json.optNullableString("local_album_id") ?: json.optNullableString("localAlbumId")
        val albumType = json.optNullableString("album_type") ?: json.optNullableString("albumType")
        val availability = json.optNullableString("availability")
        val downloadStatus = json.optNullableString("downloadStatus")
        val missingTracksCount = json.optNullableInt("missing_tracks_count")
        val releaseDate = json.optNullableString("release_date") ?: json.optNullableString("releaseDate")
        val totalTracks = json.optNullableInt("total_tracks")
        val downloadedTracks = json.optNullableInt("downloaded_tracks")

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
                coverPath = artistCover ?: json.optNullableString("artist_image")
            ),
            isSaved = isSaved,
            externalId = externalId,
            localAlbumId = localAlbumId,
            albumType = albumType,
            availability = availability,
            downloadStatus = downloadStatus,
            missingTracksCount = missingTracksCount,
            releaseDate = releaseDate,
            totalTracks = totalTracks,
            downloadedTracks = downloadedTracks,
        )
    }

    private fun parseTrack(
        json: JsonObject,
        defaultAlbumTitle: String = "Álbum",
        defaultArtistName: String = "Desconhecido",
        defaultArtistCover: String? = null,
        defaultArtistId: String = "",
        defaultAlbumYear: Int? = null
    ): Track {
        val id = json.optString("id")
        val title = json.optString("title", "Faixa")
        val filePath = json.optNullableString("file_path")
        val discNumber = (json.optNullableInt("disc_number") ?: 1).coerceAtLeast(1)
        val downloadStatus = json.optNullableString("download_status")
            ?: if (!filePath.isNullOrBlank()) "completed" else "none"
        val trackNumber = json.optNullableInt("track_number")
        val duration = json.optDouble("duration", 0.0)
        val fileSize = json.optNullableLong("file_size")
        val bitrate = json.optNullableInt("bitrate")
        val deezerId = json.optNullableString("deezer_id")
        val isrc = json.optNullableString("isrc")
        val popularity = json.optNullableInt("popularity")
        val previewUrl = json.optNullableString("preview_url")
        val createdAt = json.optNullableString("created_at")
        val lyrics = json.optNullableString("lyrics")
        val lyricsSynced = json.optNullableBoolean("lyrics_synced")

        val albumId = json.optString("album_id")
        val albumTitle = json.optString("album_title", defaultAlbumTitle)
        val albumYear = json.optNullableInt("album_year") ?: defaultAlbumYear
        val rawAlbumCover = json.optNullableString("album_cover")
        val albumCoverPath = when {
            !rawAlbumCover.isNullOrBlank() -> ApiClient.coverUrl(rawAlbumCover)
            albumId.isNotBlank() -> ApiClient.coverUrl(albumId = albumId)
            else -> null
        }

        val trackArtistName = json.optNullableString("artist_name") ?: defaultArtistName
        val rawArtistCover = json.optNullableString("artist_cover") ?: defaultArtistCover
        val trackArtistCover = if (!rawArtistCover.isNullOrBlank()) {
            if (rawArtistCover.startsWith("http")) rawArtistCover else ApiClient.coverUrl(rawArtistCover)
        } else null

        val rawCover = json.optNullableString("cover_path")
        val coverPath = ApiClient.coverUrl(rawCover, trackId = id)

        val artistRef = ArtistRef(
            id = json.optNullableString("artist_id")?.takeIf { it.isNotBlank() } ?: defaultArtistId,
            name = trackArtistName,
            coverPath = trackArtistCover
        )

        val albumRef = AlbumRef(
            id = albumId,
            title = albumTitle,
            coverPath = albumCoverPath,
            year = albumYear,
            artist = artistRef
        )

        return Track(
            id = id,
            title = title,
            filePath = filePath,
            discNumber = discNumber,
            downloadStatus = downloadStatus,
            trackNumber = trackNumber,
            duration = duration,
            fileSize = fileSize,
            bitrate = bitrate,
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

    private fun getOfflineAlbums(artistId: String? = null): List<Album> {
        if (!AppDependencies.isOfflineInitialized) return emptyList()
        val uid = ApiClient.userId
        if (uid.isBlank()) return emptyList()
        val db = AppDependencies.offlineDb
        val dm = AppDependencies.offlineDownloadManager
        val cols = db.getCollectionsForProfile(uid, OfflineTargetType.ALBUM.name)
        val albumsById = linkedMapOf<String, Album>()
        cols
            .filter { artistId.isNullOrBlank() || it.artistId == artistId }
            .forEach { col ->
                val artistCover = col.artistId?.takeIf { it.isNotBlank() }?.let { dm.localCoverUri(artistId = it) }
                albumsById[col.collectionId] = col.toAlbum(artistCoverPath = artistCover)
            }
        val downloadedIds = db.getDownloadedTrackIds()
        val artistFavDownloads = db.getProfileDownloads(uid)
            .filter { it.targetType == OfflineTargetType.ARTIST_FAVORITES.name }
        for (dl in artistFavDownloads) {
            val trackIds = db.getCollectionTrackIds(dl.targetType, dl.targetId)
                .filter { downloadedIds.contains(it) }
            for (tr in db.getTracksByIds(trackIds)) {
                val aid = tr.albumId?.takeIf { it.isNotBlank() } ?: continue
                if (albumsById.containsKey(aid)) continue
                val col = db.getCollection(OfflineTargetType.ALBUM.name, aid) ?: continue
                if (!artistId.isNullOrBlank() && col.artistId != artistId && tr.artistId != artistId) continue
                val artistCover = col.artistId?.takeIf { it.isNotBlank() }?.let { dm.localCoverUri(artistId = it) }
                albumsById[aid] = col.toAlbum(artistCoverPath = artistCover)
            }
        }
        return albumsById.values.sortedWith(
            compareByDescending<Album> { it.year ?: 0 }.thenBy { it.title.lowercase() }
        )
    }

    suspend fun getAlbums(artistId: String? = null): List<Album> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineAlbums(artistId)
        }
        try {
            ensureArtists()
            val res = api.getAlbums(artistId = artistId)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("albums") ?: return@withContext emptyList()
                val parsed = array.mapNotNull {
                    if (it.isJsonObject) parseAlbum(it.asJsonObject) else null
                }
                if (artistId == null && AppDependencies.isOfflineInitialized && ApiClient.userId.isNotBlank()) {
                    AppDependencies.offlineDb.replaceSavedAlbumsCache(ApiClient.userId, parsed.map { it.id })
                }
                return@withContext parsed
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineAlbums(artistId)
        }
        emptyList()
    }

    private fun getOfflineAlbum(id: String): Album? {
        if (!AppDependencies.isOfflineInitialized) return null
        val col = AppDependencies.offlineDb.getCollection(OfflineTargetType.ALBUM.name, id) ?: return null
        val artistCover = col.artistId?.takeIf { it.isNotBlank() }
            ?.let { AppDependencies.offlineDownloadManager.localCoverUri(artistId = it) }
        val isSaved = AppDependencies.offlineDb.getSavedAlbumIds(ApiClient.userId).contains(id)
        return col.toAlbum(artistCoverPath = artistCover).copy(isSaved = isSaved)
    }

    suspend fun getAlbum(id: String, refresh: Boolean = false): Album? = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineAlbum(id)
        }
        try {
            ensureArtists()
            val res = api.getAlbum(id, refresh = if (refresh) true else null)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                return@withContext parseAlbum(res.body()!!)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineAlbum(id)
        }
        null
    }

    private fun getOfflineAlbumTracks(albumId: String): List<Track> {
        if (!AppDependencies.isOfflineInitialized) return emptyList()
        return AppDependencies.offlineDb.getCollectionTracks(OfflineTargetType.ALBUM.name, albumId)
            .map { it.toTrack() }
            .sortedWith(
                compareBy<Track>(
                    { it.discNumber.coerceAtLeast(1) },
                    { it.trackNumber ?: 9999 },
                    { it.title.lowercase() }
                )
            )
    }

    suspend fun getAlbumTracks(albumId: String, refresh: Boolean = false): List<Track> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineAlbumTracks(albumId)
        }
        try {
            val album = getAlbum(albumId, refresh = refresh)
            val res = api.getAlbumTracks(albumId, refresh = if (refresh) true else null)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("tracks") ?: return@withContext emptyList()
                return@withContext array.mapNotNull {
                    if (it.isJsonObject) {
                        parseTrack(
                            it.asJsonObject,
                            defaultAlbumTitle = album?.title ?: "Álbum",
                            defaultArtistName = album?.artist?.name ?: "Desconhecido",
                            defaultArtistCover = album?.artist?.coverPath,
                            defaultArtistId = album?.artist?.id.orEmpty(),
                            defaultAlbumYear = album?.year
                        )
                    } else null
                }
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineAlbumTracks(albumId)
        }
        emptyList()
    }

    suspend fun getAlbumWithTracks(albumId: String, refresh: Boolean = false): Pair<Album?, List<Track>> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext Pair(getOfflineAlbum(albumId), getOfflineAlbumTracks(albumId))
        }
        coroutineScope {
            val albumDeferred = async { getAlbum(albumId, refresh = refresh) }
            val tracksResDeferred = async {
                try {
                    val r = api.getAlbumTracks(albumId, refresh = if (refresh) true else null)
                    markSuccess()
                    r
                } catch (e: Exception) {
                    markFailureIfNetwork(e)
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
                            defaultArtistCover = album?.artist?.coverPath,
                            defaultArtistId = album?.artist?.id.orEmpty(),
                            defaultAlbumYear = album?.year
                        )
                    } else null
                } ?: emptyList()
            } else {
                getOfflineAlbumTracks(albumId)
            }
            Pair(album ?: getOfflineAlbum(albumId), tracks)
        }
    }

    suspend fun deleteAlbum(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.deleteAlbum(id)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY, DataDomain.HOME, DataDomain.RELEASES, DataDomain.FAVORITES)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    fun getOfflineArtistsForProfile(userId: String): List<Artist> {
        if (!AppDependencies.isOfflineInitialized || userId.isBlank()) return emptyList()
        val db = AppDependencies.offlineDb
        val dm = AppDependencies.offlineDownloadManager
        val downloadedIds = db.getDownloadedTrackIds()
        if (downloadedIds.isEmpty()) return emptyList()

        val profileTrackIds = linkedSetOf<String>()
        for (dl in db.getProfileDownloads(userId)) {
            when (dl.targetType) {
                OfflineTargetType.TRACK.name -> {
                    if (downloadedIds.contains(dl.targetId)) {
                        profileTrackIds.add(dl.targetId)
                    }
                }
                OfflineTargetType.ALBUM.name,
                OfflineTargetType.PLAYLIST.name,
                OfflineTargetType.FAVORITES.name,
                OfflineTargetType.ARTIST_FAVORITES.name -> {
                    db.getCollectionTrackIds(dl.targetType, dl.targetId).forEach { tid ->
                        if (downloadedIds.contains(tid)) {
                            profileTrackIds.add(tid)
                        }
                    }
                }
            }
        }
        db.getFavoriteTrackIds(userId).forEach { tid ->
            if (downloadedIds.contains(tid)) {
                profileTrackIds.add(tid)
            }
        }

        if (profileTrackIds.isEmpty()) return emptyList()
        val tracks = db.getTracksByIds(profileTrackIds.toList())
            .filter { downloadedIds.contains(it.trackId) }

        val realArtists = linkedMapOf<String, String>()
        val realNamesLower = mutableSetOf<String>()
        for (tr in tracks) {
            val realId = tr.artistId?.takeIf { it.isNotBlank() } ?: continue
            val name = tr.artistName?.takeIf { it.isNotBlank() } ?: "Desconhecido"
            realArtists.putIfAbsent(realId, name)
            realNamesLower.add(name.trim().lowercase())
        }

        val fallbackByName = linkedMapOf<String, String>()
        for (tr in tracks) {
            if (!tr.artistId.isNullOrBlank()) continue
            val name = tr.artistName?.takeIf { it.isNotBlank() && it != "Desconhecido" } ?: continue
            val lower = name.trim().lowercase()
            if (!realNamesLower.contains(lower)) {
                fallbackByName.putIfAbsent("name:$lower", name)
            }
        }

        val result = mutableListOf<Artist>()
        for ((realId, fallbackName) in realArtists) {
            val artistRec = db.getArtist(realId)
            val resolvedName = artistRec?.name?.takeIf { it.isNotBlank() && it != "Desconhecido" } ?: fallbackName
            val cover = dm.localCoverUri(artistId = realId) ?: artistRec?.resolvedCover()
            result.add(Artist(id = realId, name = resolvedName, coverPath = cover))
        }
        for ((key, name) in fallbackByName) {
            result.add(Artist(id = key, name = name, coverPath = null))
        }
        return result.sortedBy { it.name.lowercase() }
    }

    suspend fun getArtists(): List<Artist> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext getOfflineArtistsForProfile(ApiClient.userId)
        try {
            val res = api.getArtists(limit = 1000)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("artists") ?: return@withContext emptyList()
                val parsed = array.mapNotNull {
                    if (it.isJsonObject) {
                        val obj = it.asJsonObject
                        val id = obj.optString("id")
                        val name = obj.optString("name")
                        val rawCover = obj.optNullableString("cover_path")
                        cacheArtistMetadata(id, name, rawCover)
                        val cover = if (!rawCover.isNullOrBlank()) ApiClient.coverUrl(rawCover) else null
                        val isFollowed = obj.optBoolean("is_followed", true) ||
                            obj.optBoolean("isFollowed", true)
                        Artist(id = id, name = name, coverPath = cover, isFollowed = isFollowed)
                    } else null
                }
                if (AppDependencies.isOfflineInitialized && ApiClient.userId.isNotBlank()) {
                    AppDependencies.offlineDb.replaceFollowedArtistsCache(ApiClient.userId, parsed.map { it.id })
                }
                return@withContext parsed
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineArtistsForProfile(ApiClient.userId)
        }
        emptyList()
    }

    suspend fun getArtistAlbumsPage(
        artistId: String,
        refresh: Boolean = false,
        cursor: String? = null,
    ): ArtistAlbumsPage = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext ArtistAlbumsPage(getOfflineAlbums(artistId))
        try {
            val res = api.getArtistAlbums(
                artistId = artistId,
                refresh = if (refresh) true else null,
                cursor = cursor,
            )
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val array = body.getAsJsonArray("albums")
                val albums = array?.mapNotNull {
                    if (it.isJsonObject) parseAlbum(it.asJsonObject) else null
                } ?: emptyList()
                val nextCursor = body.optNullableString("nextCursor")
                val hasMore = body.optBoolean("hasMore", false)
                return@withContext ArtistAlbumsPage(albums, nextCursor, hasMore)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            return@withContext ArtistAlbumsPage(getOfflineAlbums(artistId))
        }
        ArtistAlbumsPage(emptyList())
    }

    suspend fun getArtistAlbums(artistId: String): List<Album> =
        getArtistAlbumsPage(artistId).albums

    suspend fun getArtist(id: String, refresh: Boolean = false): Artist? = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext getOfflineArtist(id)
        try {
            val res = api.getArtist(id, refresh = if (refresh) true else null)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val resolvedId = obj.optString("id").ifBlank { id }
                val name = obj.optString("name")
                val rawCover = obj.optNullableString("cover_path")
                val externalImage = obj.optNullableString("image")
                val isLocal = obj.optBoolean("is_local", true)
                if (isLocal) {
                    cacheArtistMetadata(resolvedId, name, rawCover)
                }
                val cover = when {
                    !externalImage.isNullOrBlank() -> externalImage
                    !rawCover.isNullOrBlank() -> ApiClient.coverUrl(rawCover)
                    else -> null
                }
                val isFollowed = obj.optBoolean("is_followed", false) ||
                    obj.optBoolean("isFollowed", false) ||
                    obj.optInt("is_followed", 0) == 1
                val externalId = obj.optNullableString("externalId")
                val nextCursor = obj.optNullableString("nextCursor")
                val hasMore = obj.optBoolean("hasMore", false)
                val albumsPage = getArtistAlbumsPage(resolvedId, refresh = refresh)
                return@withContext Artist(
                    id = resolvedId,
                    name = name,
                    coverPath = cover,
                    albums = albumsPage.albums,
                    isFollowed = isFollowed,
                    externalId = externalId,
                    isLocal = isLocal,
                    nextCursor = albumsPage.nextCursor ?: nextCursor,
                    hasMore = albumsPage.hasMore || hasMore,
                )
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }
        getOfflineArtist(id)
    }

    private fun getOfflineArtist(id: String): Artist? {
        if (!AppDependencies.isOfflineInitialized) return null
        val db = AppDependencies.offlineDb
        val dm = AppDependencies.offlineDownloadManager
        val userId = ApiClient.userId
        val isNameFallback = id.startsWith("name:")
        val targetName = if (isNameFallback) id.removePrefix("name:") else null
        val downloadedIds = db.getDownloadedTrackIds()

        val profileTrackIds = linkedSetOf<String>()
        for (dl in db.getProfileDownloads(userId)) {
            when (dl.targetType) {
                OfflineTargetType.TRACK.name -> {
                    if (downloadedIds.contains(dl.targetId)) profileTrackIds.add(dl.targetId)
                }
                OfflineTargetType.ALBUM.name,
                OfflineTargetType.PLAYLIST.name,
                OfflineTargetType.FAVORITES.name,
                OfflineTargetType.ARTIST_FAVORITES.name -> {
                    db.getCollectionTrackIds(dl.targetType, dl.targetId).forEach { tid ->
                        if (downloadedIds.contains(tid)) profileTrackIds.add(tid)
                    }
                }
            }
        }
        db.getFavoriteTrackIds(userId).forEach { tid ->
            if (downloadedIds.contains(tid)) profileTrackIds.add(tid)
        }

        val matchingTracks = db.getTracksByIds(profileTrackIds.toList()).filter { tr ->
            downloadedIds.contains(tr.trackId) && if (isNameFallback) {
                tr.artistName?.equals(targetName, ignoreCase = true) == true
            } else {
                tr.artistId == id
            }
        }

        val artistRecord = if (!isNameFallback) db.getArtist(id) else null
        val localCover = if (!isNameFallback) {
            dm.localCoverUri(artistId = id) ?: artistRecord?.resolvedCover()
        } else null

        val albumsById = linkedMapOf<String, Album>()
        val downloadedAlbumIds = db.getProfileDownloads(userId)
            .filter { it.targetType == OfflineTargetType.ALBUM.name }
            .map { it.targetId }
            .toSet()

        for (albumId in downloadedAlbumIds) {
            val col = db.getCollection(OfflineTargetType.ALBUM.name, albumId) ?: continue
            val colTracks = db.getCollectionTracks(OfflineTargetType.ALBUM.name, albumId)
                .filter { downloadedIds.contains(it.trackId) }
            if (colTracks.isEmpty()) continue
            val matches = if (isNameFallback) {
                col.artistName?.equals(targetName, ignoreCase = true) == true ||
                    colTracks.any { it.artistName?.equals(targetName, ignoreCase = true) == true }
            } else {
                col.artistId == id || colTracks.any { it.artistId == id }
            }
            if (matches) {
                albumsById[albumId] = col.toAlbum(
                    tracks = colTracks.map { it.toTrack() },
                    artistCoverPath = localCover
                )
            }
        }

        val groupedByAlbum = matchingTracks
            .filter { !it.albumId.isNullOrBlank() }
            .groupBy { it.albumId!! }
        for ((albumId, recs) in groupedByAlbum) {
            if (albumsById.containsKey(albumId)) continue
            val existingCol = db.getCollection(OfflineTargetType.ALBUM.name, albumId)
            if (existingCol != null) {
                val fullColTracks = db.getCollectionTracks(OfflineTargetType.ALBUM.name, albumId)
                    .ifEmpty { recs }
                albumsById[albumId] = existingCol.toAlbum(
                    tracks = fullColTracks.map { it.toTrack() },
                    artistCoverPath = localCover
                )
            } else {
                val first = recs.first()
                albumsById[albumId] = Album(
                    id = albumId,
                    title = first.albumTitle?.takeIf { it.isNotBlank() } ?: "Álbum",
                    coverPath = dm.localCoverUri(albumId = albumId, trackId = first.trackId),
                    year = first.albumYear,
                    artist = ArtistRef(
                        id = if (isNameFallback) id else id,
                        name = artistRecord?.name ?: first.artistName ?: "Desconhecido",
                        coverPath = localCover
                    ),
                    tracks = recs.map { it.toTrack() }
                )
            }
        }

        val savedAlbumIds = db.getSavedAlbumIds(userId)
        val offlineAlbums = albumsById.values
            .map { it.copy(isSaved = savedAlbumIds.contains(it.id)) }
            .sortedWith(
                compareByDescending<Album> { it.year ?: 0 }.thenBy { it.title.lowercase() }
            )
        val artistName = artistRecord?.name?.takeIf { it.isNotBlank() && it != "Desconhecido" }
            ?: matchingTracks.firstOrNull()?.artistName?.takeIf { it.isNotBlank() }
            ?: offlineAlbums.firstOrNull()?.artist?.name
            ?: return null

        val isFollowed = db.getFollowedArtistIds(userId).contains(id)
        return Artist(
            id = id,
            name = artistName,
            coverPath = localCover,
            albums = offlineAlbums,
            isFollowed = isFollowed,
        )
    }

    private fun getOfflineArtistFavorites(artistId: String): Pair<Artist?, List<Track>> {
        if (!AppDependencies.isOfflineInitialized) return Pair(null, emptyList())
        val db = AppDependencies.offlineDb
        val dm = AppDependencies.offlineDownloadManager
        val uid = ApiClient.userId
        val isNameFallback = artistId.startsWith("name:")
        val targetName = if (isNameFallback) artistId.removePrefix("name:") else null

        val collectionIds = db.getCollectionTrackIds(OfflineTargetType.ARTIST_FAVORITES.name, artistId)
        val cachedFavIds = if (uid.isNotBlank()) db.getFavoriteTrackIds(uid) else emptyList()
        val cachedFavSet = cachedFavIds.toSet()

        val candidateIds = linkedSetOf<String>()
        candidateIds.addAll(collectionIds)
        candidateIds.addAll(cachedFavIds)

        val records = if (candidateIds.isEmpty()) {
            emptyList()
        } else {
            db.getTracksByIds(candidateIds.toList())
                .filter { tr ->
                    val matchesArtist = if (isNameFallback) {
                        tr.artistName?.equals(targetName, ignoreCase = true) == true
                    } else {
                        tr.artistId == artistId
                    }
                    if (!matchesArtist) return@filter false
                    if (cachedFavSet.isNotEmpty()) {
                        cachedFavSet.contains(tr.trackId)
                    } else {
                        true
                    }
                }
                .sortedWith(
                    compareByDescending<OfflineTrackRecord> { it.albumYear ?: 0 }
                        .thenBy { it.albumTitle?.lowercase().orEmpty() }
                        .thenBy { it.trackNumber ?: Int.MAX_VALUE }
                        .thenBy { it.title.lowercase() }
                )
        }

        val dbArtist = if (!isNameFallback) db.getArtist(artistId) else null
        val dbArtistCover = if (!isNameFallback) {
            dm.localCoverUri(artistId = artistId)
                ?: dbArtist?.resolvedCover()
                ?: dbArtist?.remoteCoverUrl
        } else null

        val resolvedArtist = ArtistFavoritesFallbackResolver.resolveFallbackArtist(
            artistId = artistId,
            offlineArtist = getOfflineArtist(artistId),
            dbArtistName = dbArtist?.name,
            dbArtistCover = dbArtistCover,
            cachedArtistName = if (!isNameFallback) artistMap[artistId] else null,
            cachedArtistCover = if (!isNameFallback) cachedArtistCoverUrl(artistId) else null,
            firstTrackArtistName = records.firstOrNull()?.artistName,
            firstTrackArtistCover = null,
            hasTracks = records.isNotEmpty(),
        )

        return Pair(resolvedArtist, records.map { it.toTrack() })
    }

    suspend fun getArtistFavorites(artistId: String): Pair<Artist?, List<Track>> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineArtistFavorites(artistId)
        }
        var responseCode: Int? = null
        try {
            val res = api.getArtistFavorites(artistId)
            responseCode = res.code()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val artistObj = if (body.has("artist") && body.get("artist").isJsonObject) {
                    body.getAsJsonObject("artist")
                } else null
                val parsedArtist = artistObj?.let { obj ->
                    val resolvedId = obj.optString("id", artistId)
                    val resolvedName = obj.optString("name", "Artista")
                    val rawCover = obj.optNullableString("cover_path")
                    cacheArtistMetadata(resolvedId, resolvedName, rawCover)
                    val cover = if (!rawCover.isNullOrBlank()) ApiClient.coverUrl(rawCover) else null
                    Artist(
                        id = resolvedId,
                        name = resolvedName,
                        coverPath = cover,
                    )
                }
                val array = body.getAsJsonArray("tracks")
                val tracks = array?.mapNotNull { el ->
                    if (el.isJsonObject) {
                        val obj = el.asJsonObject
                        parseTrack(
                            obj,
                            defaultAlbumTitle = obj.optString("album_title", "Álbum"),
                            defaultArtistName = parsedArtist?.name ?: "Desconhecido",
                            defaultArtistCover = parsedArtist?.coverPath,
                            defaultArtistId = parsedArtist?.id ?: artistId,
                            defaultAlbumYear = obj.optNullableInt("album_year")
                        )
                    } else null
                } ?: emptyList()

                val isNameFallback = artistId.startsWith("name:")
                val resolvedArtist = parsedArtist ?: ArtistFavoritesFallbackResolver.resolveFallbackArtist(
                    artistId = artistId,
                    offlineArtist = null,
                    dbArtistName = null,
                    dbArtistCover = null,
                    cachedArtistName = if (!isNameFallback) artistMap[artistId] else null,
                    cachedArtistCover = if (!isNameFallback) cachedArtistCoverUrl(artistId) else null,
                    firstTrackArtistName = tracks.firstOrNull()?.artist?.name
                        ?: tracks.firstOrNull()?.displayArtist,
                    firstTrackArtistCover = null,
                    hasTracks = tracks.isNotEmpty(),
                )

                if (AppDependencies.isOfflineInitialized) {
                    tracks.forEach { track ->
                        AppDependencies.offlineDb.upsertTrackMetadataOnly(
                            track = track,
                            defaultStatus = OfflineDatabase.STATUS_NOT_DOWNLOADED
                        )
                    }
                }
                return@withContext Pair(resolvedArtist, tracks)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }

        val (offlineArtist, offlineTracks) = getOfflineArtistFavorites(artistId)
        if (offlineArtist != null && (offlineTracks.isNotEmpty() || !isReachable())) {
            return@withContext Pair(offlineArtist, offlineTracks)
        }
        if (isReachable() && (offlineArtist == null || (responseCode == 404 && offlineTracks.isEmpty()))) {
            val onlineArtist = offlineArtist ?: getArtist(artistId)
            val resolvedTracks = if (onlineArtist != null && offlineTracks.isEmpty() && responseCode == 404) {
                getFavorites()
                    .filter { it.artist?.id == artistId || it.album?.artist?.id == artistId }
                    .sortedWith(
                        compareByDescending<Track> { it.album?.year ?: 0 }
                            .thenBy { it.displayAlbum.lowercase() }
                            .thenBy { it.trackNumber ?: Int.MAX_VALUE }
                            .thenBy { it.title.lowercase() }
                    )
            } else {
                offlineTracks
            }
            return@withContext Pair(onlineArtist, resolvedTracks)
        }
        Pair(offlineArtist, offlineTracks)
    }

    private fun getOfflineTrack(id: String): Track? {
        if (!AppDependencies.isOfflineInitialized) return null
        return AppDependencies.offlineDb.getTrack(id)?.toTrack()
    }

    suspend fun getTrack(id: String): Track? = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineTrack(id)
        }
        try {
            val res = api.getTrack(id)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val albumId = obj.optString("album_id")
                val album = if (albumId.isNotBlank()) getAlbum(albumId) else null
                return@withContext parseTrack(
                    obj,
                    defaultAlbumTitle = album?.title ?: "Álbum",
                    defaultArtistName = album?.artist?.name ?: "Desconhecido",
                    defaultArtistCover = album?.artist?.coverPath,
                    defaultArtistId = album?.artist?.id.orEmpty(),
                    defaultAlbumYear = album?.year
                )
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineTrack(id)
        }
        getOfflineTrack(id)
    }

    suspend fun getTracksBatch(ids: List<String>): List<Track> = withContext(Dispatchers.IO) {
        val cleanIds = ids.filter { it.isNotBlank() }.distinct()
        if (cleanIds.isEmpty()) return@withContext emptyList()
        if (!isReachable()) {
            return@withContext if (AppDependencies.isOfflineInitialized) {
                AppDependencies.offlineDb.getTracksByIds(cleanIds).map { it.toTrack() }
            } else emptyList()
        }
        val result = mutableListOf<Track>()
        for (chunk in cleanIds.chunked(100)) {
            try {
                val res = api.getTracksBatch(BatchTracksRequest(chunk))
                markSuccess()
                if (res.isSuccessful && res.body() != null) {
                    val array = res.body()?.getAsJsonArray("tracks")
                    array?.forEach { element ->
                        if (element.isJsonObject) {
                            result.add(parseTrack(element.asJsonObject))
                        }
                    }
                }
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                if (AppDependencies.isOfflineInitialized) {
                    result.addAll(AppDependencies.offlineDb.getTracksByIds(chunk).map { it.toTrack() })
                }
            }
        }
        result
    }

    suspend fun getLyrics(trackId: String): LyricsResponse? = withContext(Dispatchers.IO) {
        if (AppDependencies.isOfflineInitialized) {
            val local = AppDependencies.offlineDownloadManager.localLyrics(trackId)
            if (local != null && !local.lyrics.isNullOrBlank()) {
                return@withContext local
            }
        }
        if (!isReachable()) return@withContext null
        try {
            val res = api.getLyrics(trackId)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val lyrics = obj.optNullableString("lyrics")
                val synced = obj.optNullableBoolean("lyricsSynced") ?: obj.optNullableBoolean("lyrics_synced")
                return@withContext LyricsResponse(lyrics = lyrics, lyricsSynced = synced)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        null
    }

    private fun getOfflineFavorites(): List<Track> {
        if (!AppDependencies.isOfflineInitialized) return emptyList()
        val uid = ApiClient.userId
        if (uid.isBlank()) return emptyList()
        val ids = AppDependencies.offlineDb.getFavoriteTrackIds(uid)
        if (ids.isNotEmpty()) {
            return AppDependencies.offlineDb.getTracksByIds(ids).map { it.toTrack() }
        }
        return AppDependencies.offlineDb
            .getCollectionTracks(OfflineTargetType.FAVORITES.name, "favorites")
            .map { it.toTrack() }
    }

    suspend fun getFavorites(): List<Track> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflineFavorites()
        }
        try {
            val res = api.getFavorites()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("favorites") ?: return@withContext emptyList()
                val tracks = array.mapNotNull {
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
                if (AppDependencies.isOfflineInitialized && ApiClient.userId.isNotBlank()) {
                    AppDependencies.offlineDb.replaceFavoritesCache(ApiClient.userId, tracks.map { it.id })
                    tracks.forEach { track ->
                        AppDependencies.offlineDb.upsertTrackMetadataOnly(
                            track = track,
                            defaultStatus = OfflineDatabase.STATUS_NOT_DOWNLOADED
                        )
                    }
                }
                return@withContext tracks
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflineFavorites()
        }
        emptyList()
    }

    suspend fun addToFavorites(trackId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            AppDependencies.offlineDb.addFavoriteToCache(uid, trackId)
        }
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = true)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.addToFavorites(mapOf("trackId" to trackId))
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = true)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = true)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            false
        }
    }

    suspend fun removeFromFavorites(trackId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            AppDependencies.offlineDb.removeFavoriteFromCache(uid, trackId)
            val trackArtistId = AppDependencies.offlineDb.getTrack(trackId)
                ?.artistId
                ?.takeIf { it.isNotBlank() }
            if (trackArtistId != null) {
                AppDependencies.offlineDb.removeTrackFromCollection(
                    OfflineTargetType.ARTIST_FAVORITES.name,
                    trackArtistId,
                    trackId,
                )
            }
        }
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = false)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.removeFromFavorites(trackId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = false)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueFavorite(uid, trackId, add = false)
                invalidate(DataDomain.FAVORITES, DataDomain.LIBRARY, DataDomain.HOME)
                return@withContext true
            }
            false
        }
    }

    suspend fun getUsers(): Result<List<UserProfile>> = withContext(Dispatchers.IO) {
        try {
            val res = api.getUsers()
            markSuccess()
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
            markFailureIfNetwork(e)
            Result.failure(e)
        }
    }

    suspend fun createUser(name: String): Result<UserProfile> = withContext(Dispatchers.IO) {
        try {
            val res = api.createUser(mapOf("name" to name.trim()))
            markSuccess()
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
            markFailureIfNetwork(e)
            Result.failure(e)
        }
    }

    suspend fun deleteUser(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.deleteUser(id)
            markSuccess()
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            false
        }
    }

    private fun getOfflinePlaylists(): List<Playlist> {
        if (!AppDependencies.isOfflineInitialized) return emptyList()
        val uid = ApiClient.userId
        if (uid.isBlank()) return emptyList()
        val cols = AppDependencies.offlineDb.getCollectionsForProfile(uid, OfflineTargetType.PLAYLIST.name)
        return cols.map { col ->
            val tracks = AppDependencies.offlineDb
                .getCollectionTracks(OfflineTargetType.PLAYLIST.name, col.collectionId)
                .map { it.toTrack() }
            col.toPlaylist(tracks)
        }
    }

    suspend fun getPlaylists(): List<Playlist> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext getOfflinePlaylists()
        }
        try {
            val res = api.getPlaylists()
            markSuccess()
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
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflinePlaylists()
        }
        emptyList()
    }

    private fun getOfflinePlaylist(id: String): Playlist? {
        if (!AppDependencies.isOfflineInitialized) return null
        val col = AppDependencies.offlineDb.getCollection(OfflineTargetType.PLAYLIST.name, id) ?: return null
        val tracks = AppDependencies.offlineDb
            .getCollectionTracks(OfflineTargetType.PLAYLIST.name, id)
            .map { it.toTrack() }
        return col.toPlaylist(tracks)
    }

    suspend fun getPlaylist(id: String): Playlist? = withContext(Dispatchers.IO) {
        if (id.startsWith("local_") || !isReachable()) {
            return@withContext getOfflinePlaylist(id)
        }
        try {
            val res = api.getPlaylist(id)
            markSuccess()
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
            markFailureIfNetwork(e)
            e.printStackTrace()
            return@withContext getOfflinePlaylist(id)
        }
        null
    }

    suspend fun createPlaylist(name: String, description: String? = null): Playlist? = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (!isReachable()) {
            return@withContext if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistCreate(uid, name, description).also {
                    invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
                }
            } else null
        }
        try {
            val map = mutableMapOf("name" to name)
            if (description != null) map["description"] = description
            val res = api.createPlaylist(map)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val p = res.body()!!
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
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
            markFailureIfNetwork(e)
            e.printStackTrace()
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                return@withContext AppDependencies.outboxManager.enqueuePlaylistCreate(uid, name, description).also {
                    invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
                }
            }
        }
        null
    }

    suspend fun updatePlaylistSharing(id: String, isShared: Boolean): Boolean = withContext(Dispatchers.IO) {
        try {
            val body = JsonObject().apply {
                addProperty("is_shared", isShared)
            }
            val res = api.updatePlaylist(id, body)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
            false
        }
    }

    suspend fun deletePlaylist(id: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.deletePlaylist(id)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun addTrackToPlaylist(playlistId: String, trackId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized) {
            AppDependencies.offlineDb.addTrackToCollection(OfflineTargetType.PLAYLIST.name, playlistId, trackId)
        }
        if (playlistId.startsWith("local_") || !isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = true)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.addTrackToPlaylist(playlistId, mapOf("trackId" to trackId))
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = true)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = true)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            false
        }
    }

    suspend fun removeTrackFromPlaylist(playlistId: String, trackId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized) {
            AppDependencies.offlineDb.removeTrackFromCollection(OfflineTargetType.PLAYLIST.name, playlistId, trackId)
        }
        if (playlistId.startsWith("local_") || !isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = false)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.removeTrackFromPlaylist(playlistId, trackId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = false)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlaylistTrackChange(uid, playlistId, trackId, add = false)
                invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY)
                return@withContext true
            }
            false
        }
    }

    suspend fun getRecentlyPlayed(): List<HomeActivityItem> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext emptyList()
        try {
            val res = api.getRecentlyPlayed()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("items") ?: return@withContext emptyList()
                return@withContext array.mapNotNull { parseHomeItem(it.asJsonObject) }
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getFrequentlyPlayed(): List<HomeActivityItem> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext emptyList()
        try {
            val res = api.getFrequentlyPlayed()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("items") ?: return@withContext emptyList()
                return@withContext array.mapNotNull { parseHomeItem(it.asJsonObject) }
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }
        emptyList()
    }

    suspend fun getHomeDiscover(): Triple<List<HomeActivityItem>, List<HomeActivityItem>, List<HomeActivityItem>> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext Triple(emptyList(), emptyList(), emptyList())
        try {
            val res = api.getHomeDiscover()
            markSuccess()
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
            markFailureIfNetwork(e)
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

    suspend fun recordPlayback(
        itemType: String,
        itemId: String,
        trackId: String,
        playedAt: Long = System.currentTimeMillis() / 1000L
    ) = withContext(Dispatchers.IO) {
        val isSupportedHomeType = itemType in listOf("album", "playlist", "artist")
        val uid = ApiClient.userId

        if (!isReachable()) {
            if (isSupportedHomeType && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueHomeRecord(uid, itemType, itemId, trackId, playedAt)
            }
            return@withContext
        }

        try {
            val body = JsonObject().apply {
                addProperty("itemType", itemType)
                addProperty("itemId", itemId)
                addProperty("trackId", trackId)
                addProperty("playedAt", playedAt)
            }
            val res = api.recordPlayback(body)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.HOME)
            } else if (res.code() >= 500 && isSupportedHomeType && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueHomeRecord(uid, itemType, itemId, trackId, playedAt)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (isSupportedHomeType && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueHomeRecord(uid, itemType, itemId, trackId, playedAt)
            }
        }
    }

    suspend fun recordPlay(
        trackId: String,
        listenedSeconds: Int,
        completed: Boolean,
        sourceType: String?,
        deviceId: String?,
        playInstanceId: String?,
        clientEventId: String?,
        playedAt: Long = System.currentTimeMillis() / 1000L
    ) = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlayRecord(
                    userId = uid,
                    trackId = trackId,
                    listenedSeconds = listenedSeconds,
                    completed = completed,
                    sourceType = sourceType,
                    deviceId = deviceId,
                    playInstanceId = playInstanceId,
                    clientEventId = clientEventId,
                    playedAt = playedAt
                )
            }
            return@withContext
        }

        try {
            val body = JsonObject().apply {
                addProperty("trackId", trackId)
                addProperty("listenedSeconds", listenedSeconds)
                addProperty("completed", completed)
                addProperty("playedAt", playedAt)
                if (!sourceType.isNullOrBlank()) addProperty("sourceType", sourceType)
                if (!deviceId.isNullOrBlank()) addProperty("deviceId", deviceId)
                if (!playInstanceId.isNullOrBlank()) addProperty("playInstanceId", playInstanceId)
                if (!clientEventId.isNullOrBlank()) addProperty("clientEventId", clientEventId)
            }
            val res = api.recordPlay(body)
            markSuccess()
            if (!res.isSuccessful && res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlayRecord(
                    userId = uid,
                    trackId = trackId,
                    listenedSeconds = listenedSeconds,
                    completed = completed,
                    sourceType = sourceType,
                    deviceId = deviceId,
                    playInstanceId = playInstanceId,
                    clientEventId = clientEventId,
                    playedAt = playedAt
                )
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueuePlayRecord(
                    userId = uid,
                    trackId = trackId,
                    listenedSeconds = listenedSeconds,
                    completed = completed,
                    sourceType = sourceType,
                    deviceId = deviceId,
                    playInstanceId = playInstanceId,
                    clientEventId = clientEventId,
                    playedAt = playedAt
                )
            }
        }
    }

    private fun searchOffline(query: String): Result<SearchResponsePayload> {
        val q = query.trim().lowercase()
        if (!AppDependencies.isOfflineInitialized || q.isBlank()) {
            return Result.success(
                SearchResponsePayload(
                    local = SearchGroupPayload(emptyList()),
                    external = SearchGroupPayload(emptyList()),
                )
            )
        }
        val db = AppDependencies.offlineDb
        val dm = AppDependencies.offlineDownloadManager
        val uid = ApiClient.userId
        val downloadedIds = db.getDownloadedTrackIds()
        if (downloadedIds.isEmpty()) {
            return Result.success(
                SearchResponsePayload(
                    local = SearchGroupPayload(emptyList()),
                    external = SearchGroupPayload(emptyList()),
                )
            )
        }

        val allDownloadedTracks = db.getAllTracks()
            .filter { downloadedIds.contains(it.trackId) }

        data class RankedTrack(val priority: Int, val record: com.nocturnus.app.data.offline.OfflineTrackRecord)
        val matchedTracks = allDownloadedTracks.mapNotNull { tr ->
            val titleMatch = tr.title.lowercase().contains(q)
            val albumMatch = tr.albumTitle?.lowercase()?.contains(q) == true
            val artistMatch = tr.artistName?.lowercase()?.contains(q) == true
            val priority = when {
                tr.title.lowercase().startsWith(q) -> 0
                titleMatch -> 1
                albumMatch -> 2
                artistMatch -> 3
                else -> return@mapNotNull null
            }
            RankedTrack(priority, tr)
        }.sortedWith(
            compareBy<RankedTrack> { it.priority }
                .thenBy { it.record.trackNumber ?: Int.MAX_VALUE }
                .thenBy { it.record.title.lowercase() }
        )

        val albumsMap = linkedMapOf<String, Pair<Int, SearchItem.AlbumItem>>()
        if (uid.isNotBlank()) {
            db.getCollectionsForProfile(uid, OfflineTargetType.ALBUM.name).forEach { col ->
                val colTrackIds = db.getCollectionTrackIds(OfflineTargetType.ALBUM.name, col.collectionId)
                if (colTrackIds.none { downloadedIds.contains(it) }) return@forEach
                val titleLower = col.title.lowercase()
                val artistLower = col.artistName?.lowercase().orEmpty()
                val priority = when {
                    titleLower.startsWith(q) -> 0
                    titleLower.contains(q) -> 1
                    artistLower.contains(q) -> 2
                    else -> return@forEach
                }
                val cover = dm.localCoverUri(albumId = col.collectionId) ?: col.resolvedCover()
                albumsMap[col.collectionId] = priority to SearchItem.AlbumItem(
                    id = col.collectionId,
                    title = col.title,
                    artist = col.artistName ?: col.subtitle ?: "Desconhecido",
                    cover = cover,
                    local = true,
                    localAlbumId = col.collectionId
                )
            }
        }
        matchedTracks.forEach { ranked ->
            val tr = ranked.record
            val albumId = tr.albumId?.takeIf { it.isNotBlank() } ?: return@forEach
            if (!albumsMap.containsKey(albumId)) {
                val col = db.getCollection(OfflineTargetType.ALBUM.name, albumId)
                val cover = dm.localCoverUri(albumId = albumId, trackId = tr.trackId) ?: col?.resolvedCover()
                albumsMap[albumId] = 3 to SearchItem.AlbumItem(
                    id = albumId,
                    title = col?.title ?: tr.albumTitle?.takeIf { it.isNotBlank() } ?: "Álbum",
                    artist = col?.artistName ?: tr.artistName?.takeIf { it.isNotBlank() } ?: "Desconhecido",
                    cover = cover,
                    local = true,
                    localAlbumId = albumId
                )
            }
        }

        val artistsMap = linkedMapOf<String, Pair<Int, SearchItem.ArtistItem>>()
        val profileArtists = if (uid.isNotBlank()) getOfflineArtistsForProfile(uid) else emptyList()
        val profileArtistsById = profileArtists.associateBy { it.id }

        profileArtists.forEach { artist ->
            val nameLower = artist.name.lowercase()
            val priority = when {
                nameLower == q -> 0
                nameLower.startsWith(q) -> 1
                nameLower.contains(q) -> 2
                else -> return@forEach
            }
            val cover = if (!artist.id.startsWith("name:")) {
                dm.localCoverUri(artistId = artist.id) ?: artist.coverPath
            } else null
            artistsMap[artist.id] = priority to SearchItem.ArtistItem(
                id = artist.id,
                name = artist.name,
                image = cover,
                local = true
            )
        }

        fun addRelatedArtist(artistId: String?, artistName: String?, priority: Int) {
            val realId = artistId?.takeIf { it.isNotBlank() } ?: return
            if (artistsMap.containsKey(realId)) return
            val existing = profileArtistsById[realId]
            val artistRec = db.getArtist(realId)
            val resolvedName = existing?.name
                ?: artistRec?.name?.takeIf { it.isNotBlank() && it != "Desconhecido" }
                ?: artistName?.takeIf { it.isNotBlank() }
                ?: return
            val cover = dm.localCoverUri(artistId = realId) ?: artistRec?.resolvedCover()
            artistsMap[realId] = priority to SearchItem.ArtistItem(
                id = realId,
                name = resolvedName,
                image = cover,
                local = true
            )
        }

        if (uid.isNotBlank()) {
            db.getCollectionsForProfile(uid, OfflineTargetType.ALBUM.name).forEach { col ->
                if (albumsMap.containsKey(col.collectionId)) {
                    addRelatedArtist(col.artistId, col.artistName, 3)
                }
            }
        }
        matchedTracks.forEach { ranked ->
            addRelatedArtist(ranked.record.artistId, ranked.record.artistName, 4)
        }

        val artistItems = artistsMap.values
            .sortedWith(compareBy<Pair<Int, SearchItem.ArtistItem>> { it.first }.thenBy { it.second.name.lowercase() })
            .map { it.second }
        val albumItems = albumsMap.values
            .sortedWith(compareBy<Pair<Int, SearchItem.AlbumItem>> { it.first }.thenBy { it.second.title.lowercase() })
            .map { it.second }
        val trackItems = matchedTracks.map { ranked ->
            val t = ranked.record.toTrack()
            SearchItem.TrackItem(
                id = t.id,
                title = t.title,
                artist = t.displayArtist,
                album = t.displayAlbum,
                cover = t.coverPath,
                isrc = null,
                duration = t.duration,
                albumId = t.album?.id,
                local = true,
                localAlbumId = t.album?.id,
                localTrackId = t.id
            )
        }

        val ranked = com.nocturnus.app.ui.screens.search.SearchRanking.rankOfflineResults(
            query = query,
            artists = artistItems,
            albums = albumItems,
            tracks = trackItems,
        )
        val items = mutableListOf<SearchItem>().apply {
            addAll(ranked.artists)
            addAll(ranked.albums)
            addAll(ranked.tracks)
        }

        return Result.success(
            SearchResponsePayload(
                local = SearchGroupPayload(
                    items = items,
                    sectionOrder = ranked.sectionOrder.map { it.wireKey },
                ),
                external = SearchGroupPayload(items = emptyList()),
            )
        )
    }

    suspend fun search(query: String): Result<SearchResponsePayload> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext searchOffline(query)
        }
        try {
            val res = api.search(query)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val localGroup = if (body.has("local") && body.get("local").isJsonObject) body.getAsJsonObject("local") else null
                val externalGroup = if (body.has("external") && body.get("external").isJsonObject) body.getAsJsonObject("external") else null
                val localPayload = parseSearchGroup(localGroup, isLocal = true)
                val externalPayload = parseSearchGroup(externalGroup, isLocal = false)
                return@withContext Result.success(SearchResponsePayload(localPayload, externalPayload))
            }
            Result.failure(IllegalStateException("Erro HTTP ${res.code()} na busca"))
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (e is IOException && AppDependencies.isOfflineInitialized) {
                return@withContext searchOffline(query)
            }
            Result.failure(e)
        }
    }

    suspend fun searchLocal(query: String): Result<SearchGroupPayload> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext searchOffline(query).map { it.local }
        }
        try {
            val res = api.searchLocal(query)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val localGroup = if (body.has("local") && body.get("local").isJsonObject) body.getAsJsonObject("local") else null
                return@withContext Result.success(parseSearchGroup(localGroup, isLocal = true))
            }
            Result.failure(IllegalStateException("Erro HTTP ${res.code()} na busca local"))
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (e is IOException && AppDependencies.isOfflineInitialized) {
                return@withContext searchOffline(query).map { it.local }
            }
            Result.failure(e)
        }
    }

    suspend fun searchExternal(query: String): Result<SearchGroupPayload> = withContext(Dispatchers.IO) {
        if (!isReachable()) {
            return@withContext Result.success(SearchGroupPayload(emptyList()))
        }
        try {
            val res = api.searchExternal(query)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val body = res.body()!!
                val externalGroup = if (body.has("external") && body.get("external").isJsonObject) body.getAsJsonObject("external") else null
                return@withContext Result.success(parseSearchGroup(externalGroup, isLocal = false))
            }
            Result.failure(IllegalStateException("Erro HTTP ${res.code()} na busca externa"))
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            Result.failure(e)
        }
    }

    suspend fun downloadMissingAlbumTracks(albumId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.downloadMissingAlbumTracks(albumId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    private fun parseSearchGroup(group: JsonObject?, isLocal: Boolean): SearchGroupPayload {
        if (group == null) return SearchGroupPayload(emptyList())
        val items = mutableListOf<SearchItem>()

        val sectionOrder = if (group.has("sectionOrder") && group.get("sectionOrder").isJsonArray) {
            group.getAsJsonArray("sectionOrder").mapNotNull {
                if (it.isJsonPrimitive) it.asString else null
            }
        } else {
            listOf("artists", "albums", "tracks")
        }

        val artists = if (group.has("artists") && group.get("artists").isJsonArray) group.getAsJsonArray("artists") else null
        artists?.forEach {
            if (it.isJsonObject) {
                val a = it.asJsonObject
                val id = a.optNullableString("id")
                val externalId = a.optNullableString("externalId")
                val name = a.optString("name")
                val rawImg = a.optNullableString("image")?.takeIf { it.isNotBlank() } ?: a.optNullableString("cover_path")
                val img = if (!rawImg.isNullOrBlank()) ApiClient.coverUrl(rawImg) else null
                val isFollowed = a.optBoolean("is_followed", false) || a.optBoolean("isFollowed", false)
                items.add(
                    SearchItem.ArtistItem(
                        id = id,
                        externalId = externalId,
                        name = name,
                        image = img,
                        local = isLocal,
                        isFollowed = isFollowed,
                    )
                )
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
                val externalId = al.optNullableString("externalId")
                val albumType = al.optNullableString("albumType")
                val totalTracks = al.optNullableInt("totalTracks") ?: al.optNullableInt("trackCount")
                val releaseDate = al.optNullableString("releaseDate")
                val downloadStatus = al.optNullableString("downloadStatus")
                val localAlbumId = al.optNullableString("localAlbumId")
                val isSaved = al.optBoolean("is_saved", false) || al.optBoolean("isSaved", false)
                items.add(
                    SearchItem.AlbumItem(
                        id = id,
                        title = title,
                        artist = artist,
                        cover = cover,
                        externalId = externalId,
                        albumType = albumType,
                        totalTracks = totalTracks,
                        releaseDate = releaseDate,
                        local = isLocal,
                        downloadStatus = downloadStatus,
                        localAlbumId = localAlbumId,
                        isSaved = isSaved,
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
                val externalId = t.optNullableString("externalId") ?: id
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
                    externalId = externalId,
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

        return SearchGroupPayload(items = items, sectionOrder = sectionOrder)
    }

    suspend fun getDownloadSessions(): List<DownloadSession> =
        getDownloadSessionsResult().getOrDefault(emptyList())

    suspend fun getDownloadSessionsResult(): Result<List<DownloadSession>> = withContext(Dispatchers.IO) {
        try {
            val res = api.getDownloadSessions()
            markSuccess()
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
            markFailureIfNetwork(e)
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
            val res = api.downloadTrack(json)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun downloadAlbum(
        query: String? = null,
        externalId: String? = null,
    ): Boolean = withContext(Dispatchers.IO) {
        try {
            val body = buildMap {
                if (!externalId.isNullOrBlank()) put("externalId", externalId)
                if (!query.isNullOrBlank()) put("query", query)
            }
            if (body.isEmpty()) return@withContext false
            val res = api.downloadAlbum(body)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun getDownloadWorkerStatus(): DownloadWorkerStatus = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext DownloadWorkerStatus()
        try {
            val res = api.getDownloadWorkerStatus()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val activeJobsList = mutableListOf<ActiveDownloadJob>()
                val activeArray = obj.get("activeJobs")?.takeIf { it.isJsonArray }?.asJsonArray
                if (activeArray != null) {
                    for (el in activeArray) {
                        if (!el.isJsonObject) continue
                        val jObj = el.asJsonObject
                        val jId = jObj.optNullableString("jobId") ?: continue
                        activeJobsList.add(
                            ActiveDownloadJob(
                                jobId = jId,
                                title = jObj.optNullableString("title") ?: "",
                                artist = jObj.optNullableString("artist") ?: "",
                                album = jObj.optNullableString("album"),
                                type = jObj.optNullableString("type"),
                                progress = jObj.optInt("progress", 0),
                            ),
                        )
                    }
                }
                val runningCount = obj.optInt("runningCount", activeJobsList.size)
                return@withContext DownloadWorkerStatus(
                    running = obj.optBoolean("running", false),
                    currentJobId = obj.optNullableString("currentJobId"),
                    progress = obj.optInt("progress", 0),
                    currentTitle = obj.optNullableString("currentTitle"),
                    runningCount = runningCount,
                    concurrency = obj.optInt("concurrency", 1),
                    activeJobs = activeJobsList,
                )
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        DownloadWorkerStatus()
    }

    suspend fun retryJob(jobId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.retryJob(jobId)
            markSuccess()
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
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
            val res = api.retryWithLink(body)
            markSuccess()
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun cancelJob(jobId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.cancelJob(jobId)
            markSuccess()
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun syncPlaybackQueue(currentIndex: Int, queueTrackIds: List<String>) = withContext(Dispatchers.IO) {
        if (queueTrackIds.isEmpty() || !isReachable()) return@withContext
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
            markSuccess()
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
    }

    private fun getOfflineRetrospectiveAvailable(): RetrospectiveAvailableResponse {
        if (!AppDependencies.isOfflineInitialized || ApiClient.userId.isBlank()) {
            return RetrospectiveAvailableResponse()
        }
        val state = AppDependencies.offlineDb.getRetrospectiveState(ApiClient.userId)
        if (state == null || !state.hasAvailable || state.periodKey.isNullOrBlank()) {
            return RetrospectiveAvailableResponse()
        }
        val highlight = RetrospectiveHighlight(
            periodType = state.periodType ?: "monthly",
            periodKey = state.periodKey,
            periodLabel = state.title ?: state.periodKey,
            reason = "unseen"
        )
        return RetrospectiveAvailableResponse(
            available = listOf(
                RetrospectiveAvailableItem(
                    periodType = highlight.periodType,
                    periodKey = highlight.periodKey,
                    periodLabel = highlight.periodLabel
                )
            ),
            highlight = highlight
        )
    }

    suspend fun getAvailableRetrospectives(): RetrospectiveAvailableResponse =
        withContext(Dispatchers.IO) {
            if (!isReachable()) {
                return@withContext getOfflineRetrospectiveAvailable()
            }
            try {
                val res = api.getAvailableRetrospectives()
                markSuccess()
                if (res.isSuccessful && res.body() != null) {
                    val payload = res.body()!!
                    if (AppDependencies.isOfflineInitialized && ApiClient.userId.isNotBlank()) {
                        val hl = payload.highlight ?: payload.available.firstOrNull()?.let {
                            RetrospectiveHighlight(it.periodType, it.periodKey, it.periodLabel)
                        }
                        AppDependencies.offlineDb.saveRetrospectiveState(
                            RetrospectiveStateRecord(
                                userId = ApiClient.userId,
                                hasAvailable = payload.highlight != null || payload.available.isNotEmpty(),
                                periodType = hl?.periodType,
                                periodKey = hl?.periodKey,
                                title = hl?.periodLabel,
                                updatedAt = System.currentTimeMillis() / 1000L
                            )
                        )
                    }
                    return@withContext payload
                }
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                e.printStackTrace()
                return@withContext getOfflineRetrospectiveAvailable()
            }
            RetrospectiveAvailableResponse()
        }

    suspend fun getRetrospective(
        type: String,
        key: String,
    ): RetrospectivePayload? = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext null
        try {
            val res = api.getRetrospective(type, key)
            markSuccess()
            if (res.isSuccessful) {
                return@withContext res.body()?.payload
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }
        null
    }

    suspend fun markRetrospectiveSeen(type: String, key: String): Boolean =
        withContext(Dispatchers.IO) {
            if (!isReachable()) return@withContext false
            try {
                val res = api.markRetrospectiveSeen(type, key)
                markSuccess()
                if (res.isSuccessful) {
                    invalidate(DataDomain.RETROSPECTIVES, DataDomain.HOME)
                }
                res.isSuccessful
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                false
            }
        }

    suspend fun getDebugMockRetrospective(
        type: String,
    ): RetrospectivePayload? = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext null
        try {
            val res = api.getDebugMockRetrospective(type)
            markSuccess()
            if (res.isSuccessful) {
                return@withContext res.body()
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            e.printStackTrace()
        }
        null
    }

    private fun parseReleaseItem(obj: JsonObject): ReleaseItem {
        val rawArtistCover = obj.optNullableString("artistCover")
        val artistCover = if (!rawArtistCover.isNullOrBlank()) {
            ApiClient.coverUrl(rawArtistCover)
        } else null
        val rawCover = obj.optNullableString("coverUrl")
        val coverUrl = if (!rawCover.isNullOrBlank()) {
            ApiClient.coverUrl(rawCover)
        } else null

        return ReleaseItem(
            id = obj.optString("id"),
            artistId = obj.optString("artistId"),
            artistName = obj.optString("artistName", "Desconhecido"),
            artistCover = artistCover,
            title = obj.optString("title"),
            releaseType = obj.optString("releaseType", "album"),
            releaseDate = obj.optString("releaseDate"),
            year = obj.optInt("year", 0),
            coverUrl = coverUrl,
            trackCount = obj.optInt("trackCount", 0),
            status = obj.optString("status", "new"),
            downloadedAlbumId = obj.optNullableString("downloadedAlbumId"),
            isSeen = obj.optBoolean("isSeen", false),
            isDismissed = obj.optBoolean("isDismissed", false),
            detectedAt = obj.optLong("detectedAt", 0L),
        )
    }

    suspend fun getReleases(
        scope: String = "home",
        artistId: String? = null,
    ): List<ReleaseItem> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext emptyList()
        try {
            val res = api.getReleases(scope = scope, artistId = artistId)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val array = res.body()?.getAsJsonArray("releases") ?: return@withContext emptyList()
                return@withContext array.mapNotNull { el ->
                    if (el.isJsonObject) parseReleaseItem(el.asJsonObject) else null
                }
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        emptyList()
    }

    suspend fun getRelease(id: String): ReleaseDetail? = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext null
        try {
            val res = api.getRelease(id)
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                val obj = res.body()!!
                val item = parseReleaseItem(obj)
                val tracksArray = if (obj.has("tracks") && obj.get("tracks").isJsonArray) {
                    obj.getAsJsonArray("tracks")
                } else null
                val tracks = tracksArray?.mapNotNull { el ->
                    if (el.isJsonObject) {
                        val t = el.asJsonObject
                        ReleaseTrack(
                            id = t.optString("id"),
                            releaseId = t.optString("releaseId", item.id),
                            trackNumber = t.optInt("trackNumber", 0),
                            title = t.optString("title"),
                            artistName = t.optString("artistName", item.artistName),
                            duration = t.optInt("duration", 0),
                            isrc = t.optNullableString("isrc"),
                            downloadStatus = t.optString("downloadStatus", "idle"),
                        )
                    } else null
                } ?: emptyList()
                return@withContext ReleaseDetail(
                    id = item.id,
                    artistId = item.artistId,
                    artistName = item.artistName,
                    artistCover = item.artistCover,
                    title = item.title,
                    releaseType = item.releaseType,
                    releaseDate = item.releaseDate,
                    year = item.year,
                    coverUrl = item.coverUrl,
                    trackCount = item.trackCount,
                    status = item.status,
                    downloadedAlbumId = item.downloadedAlbumId,
                    isSeen = item.isSeen,
                    isDismissed = item.isDismissed,
                    detectedAt = item.detectedAt,
                    tracks = tracks,
                )
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        null
    }

    suspend fun markReleaseSeen(id: String): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val res = api.markReleaseSeen(id)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.RELEASES, DataDomain.HOME)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun markAllReleasesSeen(): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val res = api.markAllReleasesSeen()
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.RELEASES, DataDomain.HOME)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun dismissRelease(id: String): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val res = api.dismissRelease(id)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.RELEASES, DataDomain.HOME)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun downloadRelease(id: String): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val res = api.downloadRelease(id)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.RELEASES)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun downloadReleaseTrack(releaseId: String, trackId: String): Boolean =
        withContext(Dispatchers.IO) {
            if (!isReachable()) return@withContext false
            try {
                val res = api.downloadReleaseTrack(releaseId, trackId)
                markSuccess()
                if (res.isSuccessful) {
                    invalidate(DataDomain.RELEASES)
                }
                res.isSuccessful
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                false
            }
        }

    suspend fun syncArtistReleases(artistId: String): Result<com.nocturnus.app.data.model.ArtistReleaseSyncResponse> =
        withContext(Dispatchers.IO) {
            if (!isReachable()) {
                return@withContext Result.failure(IllegalStateException("Sem conexão com o servidor."))
            }
            try {
                val res = api.syncArtistReleases(artistId)
                markSuccess()
                val body = res.body()
                if (res.isSuccessful && body != null) {
                    invalidate(DataDomain.RELEASES, DataDomain.HOME, DataDomain.LIBRARY)
                    Result.success(body)
                } else if (res.code() == 429) {
                    Result.failure(IllegalStateException("Limite temporário da API atingido. Tente novamente em instantes."))
                } else {
                    Result.failure(IllegalStateException("Não foi possível verificar lançamentos agora."))
                }
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                Result.failure(IllegalStateException("Não foi possível verificar lançamentos agora."))
            }
        }

    suspend fun downloadLibraryTrack(trackId: String): Boolean =
        withContext(Dispatchers.IO) {
            if (!isReachable()) return@withContext false
            try {
                val res = api.downloadLibraryTrack(trackId)
                markSuccess()
                if (res.isSuccessful) {
                    invalidate(DataDomain.LIBRARY)
                }
                res.isSuccessful
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                false
            }
        }

    private fun parseArtistRadioResponse(body: JsonObject): ArtistRadioResponse {
        val rawRadio = if (body.has("radio") && body.get("radio").isJsonObject) {
            body.getAsJsonObject("radio")
        } else {
            null
        }
        val radio = rawRadio?.let { r ->
            val featured = mutableListOf<String>()
            if (r.has("featuredArtists") && r.get("featuredArtists").isJsonArray) {
                r.getAsJsonArray("featuredArtists").forEach { el ->
                    if (!el.isJsonNull) featured.add(el.asString)
                }
            }
            ArtistRadio(
                id = r.optString("id"),
                userId = r.optString("userId"),
                artistId = r.optString("artistId"),
                artistName = r.optString("artistName"),
                artistCover = r.optNullableString("artistCover")?.let { ApiClient.coverUrl(it) },
                status = r.optString("status", "idle"),
                targetCount = r.optInt("targetCount", 50),
                readyCount = r.optInt("readyCount", 0),
                failedCount = r.optInt("failedCount", 0),
                featuredArtists = featured,
                generatedAt = r.optNullableLong("generatedAt"),
                updatedAt = r.optLong("updatedAt", 0L),
            )
        }

        val tracks = mutableListOf<Track>()
        if (body.has("tracks") && body.get("tracks").isJsonArray) {
            body.getAsJsonArray("tracks").forEach { el ->
                if (el.isJsonObject) {
                    tracks.add(
                        parseTrack(
                            json = el.asJsonObject,
                            defaultArtistName = radio?.artistName ?: "Desconhecido",
                        ),
                    )
                }
            }
        }
        return ArtistRadioResponse(radio = radio, tracks = tracks)
    }

    suspend fun getArtistRadio(artistId: String): ArtistRadioResponse = withContext(Dispatchers.IO) {
        try {
            val res = api.getArtistRadio(artistId)
            val body = res.body()
            if (res.isSuccessful && body != null) {
                markSuccess()
                return@withContext parseArtistRadioResponse(body)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        ArtistRadioResponse()
    }

    suspend fun getAutoplayTracks(
        seedTrackIds: List<String>,
        excludeIds: List<String> = emptyList(),
        limit: Int = 10,
    ): List<Track>? = withContext(Dispatchers.IO) {
        val cleanSeeds = seedTrackIds
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
            .take(100)
        if (cleanSeeds.isEmpty() || !isReachable()) {
            return@withContext null
        }

        val cleanExclude = excludeIds
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
            .takeLast(5000)

        try {
            val res = api.getAutoplayTracksPost(
                com.nocturnus.app.data.api.AutoplayRequest(
                    seedTrackIds = cleanSeeds,
                    excludeIds = cleanExclude,
                    limit = limit,
                ),
            )
            val body = res.body()
            if (res.isSuccessful && body != null) {
                markSuccess()
                val tracks = mutableListOf<Track>()
                if (body.has("tracks") && body.get("tracks").isJsonArray) {
                    body.getAsJsonArray("tracks").forEach { el ->
                        if (el.isJsonObject) {
                            tracks.add(
                                parseTrack(
                                    json = el.asJsonObject,
                                    defaultArtistName = "Desconhecido",
                                ),
                            )
                        }
                    }
                }
                return@withContext tracks
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        null
    }

    suspend fun generateArtistRadio(artistId: String): Result<ArtistRadioResponse> =
        withContext(Dispatchers.IO) {
            if (!isReachable()) {
                return@withContext Result.failure(IllegalStateException("Servidor indisponível offline"))
            }
            try {
                val res = api.generateArtistRadio(artistId)
                val body = res.body()
                if (res.isSuccessful && body != null) {
                    markSuccess()
                    invalidate(DataDomain.RADIO)
                    return@withContext Result.success(parseArtistRadioResponse(body))
                }
                if (res.code() == 409) {
                    return@withContext Result.failure(IllegalStateException("CONFLICT_409"))
                }
                Result.failure(IllegalStateException("Erro HTTP ${res.code()}"))
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                Result.failure(e)
            }
        }

    suspend fun saveRadioAsPlaylist(artistId: String, name: String? = null): Result<String> =
        withContext(Dispatchers.IO) {
            if (!isReachable()) {
                return@withContext Result.failure(IllegalStateException("Servidor indisponível offline"))
            }
            try {
                val bodyMap = if (!name.isNullOrBlank()) mapOf("name" to name) else emptyMap()
                val res = api.saveRadioAsPlaylist(artistId, bodyMap)
                val body = res.body()
                if (res.isSuccessful && body != null) {
                    markSuccess()
                    invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
                    val playlistName = if (body.has("playlist") && body.get("playlist").isJsonObject) {
                        body.getAsJsonObject("playlist").optString("name", "Playlist salva")
                    } else {
                        "Playlist salva"
                    }
                    return@withContext Result.success(playlistName)
                }
                Result.failure(IllegalStateException("Erro HTTP ${res.code()}"))
            } catch (e: Exception) {
                markFailureIfNetwork(e)
                Result.failure(e)
            }
        }

    suspend fun getBlockedArtists(): List<BlockedArtist> = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext emptyList()
        try {
            val res = api.getBlockedArtists()
            val body = res.body()
            if (res.isSuccessful && body != null) {
                markSuccess()
                val list = mutableListOf<BlockedArtist>()
                if (body.has("blockedArtists") && body.get("blockedArtists").isJsonArray) {
                    body.getAsJsonArray("blockedArtists").forEach { el ->
                        if (el.isJsonObject) {
                            val obj = el.asJsonObject
                            list.add(
                                BlockedArtist(
                                    artistNameNorm = obj.optString("artistNameNorm"),
                                    artistName = obj.optString("artistName"),
                                    mbid = obj.optNullableString("mbid"),
                                    deezerId = obj.optNullableInt("deezerId"),
                                    createdAt = obj.optLong("createdAt", 0L),
                                ),
                            )
                        }
                    }
                }
                return@withContext list
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
        }
        emptyList()
    }

    suspend fun blockArtist(
        artistName: String,
        mbid: String? = null,
        deezerId: Int? = null,
    ): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val payload = mutableMapOf<String, Any>("artistName" to artistName)
            if (!mbid.isNullOrBlank()) payload["mbid"] = mbid
            if (deezerId != null) payload["deezerId"] = deezerId
            val res = api.blockArtist(payload)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.BLOCKED_ARTISTS, DataDomain.RADIO, DataDomain.DISCOVER_WEEKLY)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    suspend fun unblockArtist(artistNameNorm: String): Boolean = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext false
        try {
            val res = api.unblockArtist(artistNameNorm)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.BLOCKED_ARTISTS, DataDomain.RADIO, DataDomain.DISCOVER_WEEKLY)
            }
            res.isSuccessful
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            false
        }
    }

    private fun parseWeeklyDiscoveryResponse(body: JsonObject): WeeklyDiscoveryResponse {
        val discJson = if (body.has("discovery") && body.get("discovery").isJsonObject) {
            body.getAsJsonObject("discovery")
        } else null

        val tracks = body.getAsJsonArray("tracks")?.mapNotNull { el ->
            if (el.isJsonObject) parseTrack(el.asJsonObject) else null
        }.orEmpty()

        val discovery = discJson?.let { d ->
            val seeds = d.getAsJsonArray("seedArtists")?.mapNotNull {
                if (!it.isJsonNull) it.asString else null
            }.orEmpty()
            val covers = d.getAsJsonArray("covers")?.mapNotNull {
                if (!it.isJsonNull) ApiClient.coverUrl(it.asString) else null
            }.orEmpty()
            WeeklyDiscovery(
                id = d.optString("id"),
                userId = d.optString("userId"),
                weekKey = d.optString("weekKey"),
                status = d.optString("status", "ready"),
                targetCount = d.optInt("targetCount", 30),
                readyCount = d.optInt("readyCount", tracks.size),
                failedCount = d.optInt("failedCount", 0),
                seedArtists = seeds,
                covers = covers,
                generatedAt = d.optLong("generatedAt", 0L),
                updatedAt = d.optLong("updatedAt", 0L),
            )
        }
        return WeeklyDiscoveryResponse(discovery = discovery, tracks = tracks)
    }

    fun getOfflineDiscoverWeekly(): WeeklyDiscoveryResponse {
        if (!AppDependencies.isOfflineInitialized) {
            return WeeklyDiscoveryResponse(null, emptyList())
        }
        val userId = ApiClient.userId
        val db = AppDependencies.offlineDb
        val hasDownload = db.getProfileDownloads(userId).any {
            it.targetType == OfflineTargetType.RADIO.name && it.targetId == "discover-weekly"
        }
        if (!hasDownload) return WeeklyDiscoveryResponse(null, emptyList())

        val downloadedIds = db.getDownloadedTrackIds()
        val trackRecords = db.getCollectionTracks(OfflineTargetType.RADIO.name, "discover-weekly")
        val tracks = trackRecords.map { rec -> rec.toTrack() }
        val readyCount = trackRecords.count { downloadedIds.contains(it.trackId) }
        if (readyCount == 0) return WeeklyDiscoveryResponse(null, emptyList())

        val covers = tracks.mapNotNull { it.coverPath }.distinct().take(4)
        return WeeklyDiscoveryResponse(
            discovery = WeeklyDiscovery(
                id = "discover-weekly",
                userId = userId,
                weekKey = "offline",
                status = "ready",
                targetCount = tracks.size,
                readyCount = readyCount,
                failedCount = 0,
                covers = covers,
            ),
            tracks = tracks,
        )
    }

    suspend fun getDiscoverWeekly(): WeeklyDiscoveryResponse = withContext(Dispatchers.IO) {
        if (!isReachable()) return@withContext getOfflineDiscoverWeekly()
        try {
            val res = api.getDiscoverWeekly()
            markSuccess()
            if (res.isSuccessful && res.body() != null) {
                return@withContext parseWeeklyDiscoveryResponse(res.body()!!)
            }
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            return@withContext getOfflineDiscoverWeekly()
        }
        WeeklyDiscoveryResponse(null, emptyList())
    }

    suspend fun saveDiscoverWeeklyAsPlaylist(name: String? = null): Playlist? =
        withContext(Dispatchers.IO) {
            if (!isReachable()) return@withContext null
            try {
                val body = if (!name.isNullOrBlank()) mapOf("name" to name) else emptyMap()
                val res = api.saveDiscoverWeeklyAsPlaylist(body)
                markSuccess()
                if (res.isSuccessful && res.body() != null) {
                    val p = res.body()?.getAsJsonObject("playlist") ?: return@withContext null
                    invalidate(DataDomain.PLAYLISTS, DataDomain.LIBRARY, DataDomain.HOME)
                    return@withContext Playlist(
                        id = p.optString("id"),
                        name = p.optString("name", "Descobertas da Semana"),
                        description = p.optNullableString("description"),
                        coverPath = p.optNullableString("cover_path")?.let { ApiClient.coverUrl(it) },
                        trackCount = p.optInt("track_count", 0),
                        userId = p.optNullableString("user_id"),
                        isShared = p.optInt("is_shared", 0) == 1,
                    )
                }
            } catch (e: Exception) {
                markFailureIfNetwork(e)
            }
            null
        }

    suspend fun debugGenerateDiscoverWeekly(): WeeklyDiscoveryResponse =
        withContext(Dispatchers.IO) {
            if (!isReachable()) return@withContext WeeklyDiscoveryResponse(null, emptyList())
            try {
                val res = api.debugGenerateDiscoverWeekly()
                markSuccess()
                if (res.isSuccessful && res.body() != null) {
                    invalidate(DataDomain.DISCOVER_WEEKLY)
                    return@withContext parseWeeklyDiscoveryResponse(res.body()!!)
                }
            } catch (e: Exception) {
                markFailureIfNetwork(e)
            }
            WeeklyDiscoveryResponse(null, emptyList())
        }

    suspend fun saveAlbum(albumId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            AppDependencies.offlineDb.addSavedAlbumToCache(uid, albumId)
        }
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = true)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.saveAlbum(albumId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = true)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = true)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            false
        }
    }

    suspend fun unsaveAlbum(albumId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            AppDependencies.offlineDb.removeSavedAlbumFromCache(uid, albumId)
        }
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = false)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.unsaveAlbum(albumId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = false)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueAlbumSave(uid, albumId, save = false)
                invalidate(DataDomain.LIBRARY)
                return@withContext true
            }
            false
        }
    }

    suspend fun followArtistResolvingId(
        artistId: String,
        name: String? = null,
        image: String? = null,
    ): String? = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        val isExternal = artistId.startsWith("td:") || artistId.startsWith("dz:")
        if (!isExternal && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            val hasOfflineTracks = getOfflineAlbums(artistId).isNotEmpty()
            if (hasOfflineTracks) {
                AppDependencies.offlineDb.addFollowedArtistToCache(uid, artistId)
            }
        }
        if (!isReachable()) {
            if (!isExternal && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = true)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext artistId
            }
            return@withContext null
        }
        try {
            val body = buildMap<String, String> {
                if (!name.isNullOrBlank()) put("name", name)
                if (!image.isNullOrBlank()) put("image", image)
            }.takeIf { it.isNotEmpty() }
            val res = api.followArtist(artistId, body)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                val resolvedId = res.body()?.optNullableString("artistId") ?: artistId
                return@withContext resolvedId
            }
            if (!isExternal && res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = true)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext artistId
            }
            null
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (!isExternal && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = true)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext artistId
            }
            null
        }
    }

    suspend fun followArtist(artistId: String): Boolean =
        followArtistResolvingId(artistId) != null

    suspend fun unfollowArtist(artistId: String): Boolean = withContext(Dispatchers.IO) {
        val uid = ApiClient.userId
        if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
            AppDependencies.offlineDb.removeFollowedArtistFromCache(uid, artistId)
        }
        if (!isReachable()) {
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = false)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext true
            }
            return@withContext false
        }
        try {
            val res = api.unfollowArtist(artistId)
            markSuccess()
            if (res.isSuccessful) {
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext true
            }
            if (res.code() >= 500 && AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = false)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext true
            }
            false
        } catch (e: Exception) {
            markFailureIfNetwork(e)
            if (AppDependencies.isOfflineInitialized && uid.isNotBlank()) {
                AppDependencies.outboxManager.enqueueArtistFollow(uid, artistId, follow = false)
                invalidate(DataDomain.LIBRARY, DataDomain.RELEASES, DataDomain.DISCOVER_WEEKLY)
                return@withContext true
            }
            false
        }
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
