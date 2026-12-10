package com.nocturnus.app.data.offline

import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Playlist
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.UUID

class OfflineOutboxManager(
    private val db: OfflineDatabase,
    private val reachabilityMonitor: ServerReachabilityMonitor
) {
    companion object {
        const val ACTION_PLAY_RECORD = "PLAY_RECORD"
        const val ACTION_HOME_RECORD = "HOME_RECORD"
        const val ACTION_FAVORITE_ADD = "FAVORITE_ADD"
        const val ACTION_FAVORITE_REMOVE = "FAVORITE_REMOVE"
        const val ACTION_PLAYLIST_CREATE = "PLAYLIST_CREATE"
        const val ACTION_PLAYLIST_ADD_TRACK = "PLAYLIST_ADD_TRACK"
        const val ACTION_PLAYLIST_REMOVE_TRACK = "PLAYLIST_REMOVE_TRACK"
        const val ACTION_SAVE_ALBUM = PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM
        const val ACTION_UNSAVE_ALBUM = PersonalLibraryOutboxCoalescer.ACTION_UNSAVE_ALBUM
        const val ACTION_FOLLOW_ARTIST = PersonalLibraryOutboxCoalescer.ACTION_FOLLOW_ARTIST
        const val ACTION_UNFOLLOW_ARTIST = PersonalLibraryOutboxCoalescer.ACTION_UNFOLLOW_ARTIST

        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }

    private val gson = Gson()
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val flushMutex = Mutex()

    private val _pendingCount = MutableStateFlow(db.getPendingActionsCount())
    val pendingCount: StateFlow<Int> = _pendingCount.asStateFlow()

    private val _isSyncing = MutableStateFlow(false)
    val isSyncing: StateFlow<Boolean> = _isSyncing.asStateFlow()

    private fun refreshCount() {
        _pendingCount.value = db.getPendingActionsCount()
    }

    fun enqueueFavorite(userId: String, trackId: String, add: Boolean) {
        if (userId.isBlank() || trackId.isBlank()) return
        val actionType = if (add) ACTION_FAVORITE_ADD else ACTION_FAVORITE_REMOVE
        val dedupKey = "fav:$trackId"
        val existing = db.findPendingByDedupKey(userId, dedupKey)
        if (existing != null) {
            if (existing.actionType == actionType) {
                return
            } else {
                // Opposite actions cancel out
                db.deletePendingAction(existing.id)
                refreshCount()
                return
            }
        }
        val payload = JsonObject().apply {
            addProperty("trackId", trackId)
        }
        db.insertPendingAction(userId, actionType, dedupKey, payload.toString())
        refreshCount()
    }

    fun enqueuePlaylistTrackChange(userId: String, playlistId: String, trackId: String, add: Boolean) {
        if (userId.isBlank() || playlistId.isBlank() || trackId.isBlank()) return
        val actionType = if (add) ACTION_PLAYLIST_ADD_TRACK else ACTION_PLAYLIST_REMOVE_TRACK
        val dedupKey = "pl:$playlistId:$trackId"
        val existing = db.findPendingByDedupKey(userId, dedupKey)
        if (existing != null) {
            if (existing.actionType == actionType) {
                return
            } else {
                db.deletePendingAction(existing.id)
                refreshCount()
                return
            }
        }
        val payload = JsonObject().apply {
            addProperty("playlistId", playlistId)
            addProperty("trackId", trackId)
        }
        db.insertPendingAction(userId, actionType, dedupKey, payload.toString())
        refreshCount()
    }

    fun enqueueAlbumSave(userId: String, albumId: String, save: Boolean) {
        if (userId.isBlank() || albumId.isBlank()) return
        val actionType = PersonalLibraryOutboxCoalescer.actionForAlbumSave(save)
        val dedupKey = PersonalLibraryOutboxCoalescer.albumDedupKey(albumId)
        val existing = db.findPendingByDedupKey(userId, dedupKey)
        when (PersonalLibraryOutboxCoalescer.decide(existing?.actionType, actionType)) {
            OutboxCoalesceDecision.KEEP_EXISTING -> return
            OutboxCoalesceDecision.CANCEL_OPPOSITE -> {
                if (existing != null) db.deletePendingAction(existing.id)
                refreshCount()
                return
            }
            OutboxCoalesceDecision.INSERT_NEW -> {
                val payload = JsonObject().apply { addProperty("albumId", albumId) }
                db.insertPendingAction(userId, actionType, dedupKey, payload.toString())
                refreshCount()
            }
        }
    }

    fun enqueueArtistFollow(userId: String, artistId: String, follow: Boolean) {
        if (userId.isBlank() || artistId.isBlank()) return
        val actionType = PersonalLibraryOutboxCoalescer.actionForArtistFollow(follow)
        val dedupKey = PersonalLibraryOutboxCoalescer.artistDedupKey(artistId)
        val existing = db.findPendingByDedupKey(userId, dedupKey)
        when (PersonalLibraryOutboxCoalescer.decide(existing?.actionType, actionType)) {
            OutboxCoalesceDecision.KEEP_EXISTING -> return
            OutboxCoalesceDecision.CANCEL_OPPOSITE -> {
                if (existing != null) db.deletePendingAction(existing.id)
                refreshCount()
                return
            }
            OutboxCoalesceDecision.INSERT_NEW -> {
                val payload = JsonObject().apply { addProperty("artistId", artistId) }
                db.insertPendingAction(userId, actionType, dedupKey, payload.toString())
                refreshCount()
            }
        }
    }

    fun enqueuePlayRecord(
        userId: String,
        trackId: String,
        listenedSeconds: Int,
        completed: Boolean,
        sourceType: String?,
        deviceId: String?,
        playInstanceId: String?,
        clientEventId: String?,
        playedAt: Long
    ) {
        if (userId.isBlank() || trackId.isBlank()) return
        val dedupKey = clientEventId?.takeIf { it.isNotBlank() }?.let { "play:$it" }
        if (dedupKey != null) {
            val existing = db.findPendingByDedupKey(userId, dedupKey)
            if (existing != null && existing.actionType == ACTION_PLAY_RECORD) {
                try {
                    val prev = JsonParser.parseString(existing.payloadJson).asJsonObject
                    val prevListened = if (prev.has("listenedSeconds")) prev.get("listenedSeconds").asInt else 0
                    val prevCompleted = if (prev.has("completed")) prev.get("completed").asBoolean else false
                    val merged = JsonObject().apply {
                        addProperty("trackId", trackId)
                        addProperty("listenedSeconds", maxOf(prevListened, listenedSeconds))
                        addProperty("completed", prevCompleted || completed)
                        if (!sourceType.isNullOrBlank()) addProperty("sourceType", sourceType)
                        if (!deviceId.isNullOrBlank()) addProperty("deviceId", deviceId)
                        if (!playInstanceId.isNullOrBlank()) addProperty("playInstanceId", playInstanceId)
                        addProperty("clientEventId", clientEventId)
                        addProperty("playedAt", playedAt)
                    }
                    db.updatePendingActionPayload(existing.id, merged.toString())
                    return
                } catch (_: Exception) {
                }
            }
        }

        val payload = JsonObject().apply {
            addProperty("trackId", trackId)
            addProperty("listenedSeconds", listenedSeconds)
            addProperty("completed", completed)
            if (!sourceType.isNullOrBlank()) addProperty("sourceType", sourceType)
            if (!deviceId.isNullOrBlank()) addProperty("deviceId", deviceId)
            if (!playInstanceId.isNullOrBlank()) addProperty("playInstanceId", playInstanceId)
            if (!clientEventId.isNullOrBlank()) addProperty("clientEventId", clientEventId)
            addProperty("playedAt", playedAt)
        }
        db.insertPendingAction(userId, ACTION_PLAY_RECORD, dedupKey, payload.toString())
        refreshCount()
    }

    fun enqueueHomeRecord(
        userId: String,
        itemType: String,
        itemId: String,
        trackId: String,
        playedAt: Long
    ) {
        if (userId.isBlank() || itemId.isBlank() || trackId.isBlank()) return
        val payload = JsonObject().apply {
            addProperty("itemType", itemType)
            addProperty("itemId", itemId)
            addProperty("trackId", trackId)
            addProperty("playedAt", playedAt)
        }
        db.insertPendingAction(userId, ACTION_HOME_RECORD, null, payload.toString())
        refreshCount()
    }

    fun enqueuePlaylistCreate(userId: String, name: String, description: String? = null): Playlist {
        val localId = "local_${UUID.randomUUID()}"
        val now = System.currentTimeMillis() / 1000L

        db.upsertCollection(
            OfflineCollectionRecord(
                collectionType = OfflineTargetType.PLAYLIST.name,
                collectionId = localId,
                title = name,
                subtitle = "Playlist",
                description = description,
                artistId = null,
                artistName = null,
                year = null,
                ownerUserId = userId,
                isShared = false,
                localCoverPath = null,
                remoteCoverUrl = null,
                isLocalOnly = true,
                updatedAt = now
            )
        )
        db.addProfileDownload(userId, OfflineTargetType.PLAYLIST.name, localId, now)

        val payload = JsonObject().apply {
            addProperty("localId", localId)
            addProperty("name", name)
            if (!description.isNullOrBlank()) addProperty("description", description)
        }
        db.insertPendingAction(userId, ACTION_PLAYLIST_CREATE, "pl_create:$localId", payload.toString())
        refreshCount()

        return Playlist(
            id = localId,
            name = name,
            description = description,
            trackCount = 0,
            totalDurationSeconds = 0L,
            userId = userId,
            isShared = false
        )
    }

    fun flushIfOnline(onFlushed: (() -> Unit)? = null) {
        if (!reachabilityMonitor.isServerReachable.value) return
        scope.launch {
            val flushed = flushNow()
            if (flushed) {
                onFlushed?.invoke()
            }
        }
    }

    suspend fun flushNow(): Boolean {
        if (!reachabilityMonitor.isServerReachable.value) return false
        return flushMutex.withLock {
            if (!reachabilityMonitor.isServerReachable.value) return@withLock false
            val allActions = db.getAllPendingActions()
            if (allActions.isEmpty()) {
                refreshCount()
                return@withLock false
            }

            _isSyncing.value = true
            try {
                // Step 1: PLAYLIST_CREATE
                val playlistCreates = allActions.filter { it.actionType == ACTION_PLAYLIST_CREATE }
                for (action in playlistCreates) {
                    val ok = processPlaylistCreate(action)
                    if (!ok) return@withLock db.getAllPendingActions().size < allActions.size
                }

                // Re-read actions after potential localId -> realId remapping
                val remainingAfterCreate = db.getAllPendingActions()

                // Step 2: FAVORITE_* and PLAYLIST_*_TRACK sequentially
                val singleMutations = remainingAfterCreate.filter {
                    it.actionType == ACTION_FAVORITE_ADD ||
                        it.actionType == ACTION_FAVORITE_REMOVE ||
                        it.actionType == ACTION_PLAYLIST_ADD_TRACK ||
                        it.actionType == ACTION_PLAYLIST_REMOVE_TRACK ||
                        it.actionType == ACTION_SAVE_ALBUM ||
                        it.actionType == ACTION_UNSAVE_ALBUM ||
                        it.actionType == ACTION_FOLLOW_ARTIST ||
                        it.actionType == ACTION_UNFOLLOW_ARTIST
                }
                for (action in singleMutations) {
                    val ok = processSingleMutation(action)
                    if (!ok) return@withLock db.getAllPendingActions().size < allActions.size
                }

                // Step 3: PLAY_RECORD in batches of 100 per userId
                val playActions = db.getAllPendingActions()
                    .filter { it.actionType == ACTION_PLAY_RECORD }
                for ((userId, userActions) in playActions.groupBy { it.userId }) {
                    for (chunk in userActions.chunked(100)) {
                        val ok = processPlayBatch(userId, chunk)
                        if (!ok) return@withLock db.getAllPendingActions().size < allActions.size
                    }
                }

                // Step 4: HOME_RECORD in batches of 100 per userId
                val homeActions = db.getAllPendingActions()
                    .filter { it.actionType == ACTION_HOME_RECORD }
                for ((userId, userActions) in homeActions.groupBy { it.userId }) {
                    for (chunk in userActions.chunked(100)) {
                        val ok = processHomeBatch(userId, chunk)
                        if (!ok) return@withLock db.getAllPendingActions().size < allActions.size
                    }
                }
                db.getAllPendingActions().size < allActions.size
            } finally {
                _isSyncing.value = false
                refreshCount()
            }
        }
    }

    private fun processPlaylistCreate(action: PendingActionRecord): Boolean {
        val obj = parseJson(action.payloadJson) ?: run {
            db.deletePendingAction(action.id)
            return true
        }
        val localId = obj.get("localId")?.asString ?: ""
        val name = obj.get("name")?.asString ?: "Playlist"
        val description = if (obj.has("description") && !obj.get("description").isJsonNull) {
            obj.get("description").asString
        } else null

        val reqBody = JsonObject().apply {
            addProperty("name", name)
            if (description != null) addProperty("description", description)
        }

        val result = executeJsonRequest(
            method = "POST",
            path = "/api/playlists",
            userId = action.userId,
            body = reqBody
        ) ?: return handleTransientFailure(listOf(action.id))

        val (code, respBody) = result
        return when {
            code in 200..299 -> {
                val realId = respBody?.let { parseJson(it)?.get("id")?.asString }
                if (!localId.isNullOrBlank() && !realId.isNullOrBlank()) {
                    remapLocalPlaylistIdEverywhere(localId, realId)
                }
                db.deletePendingAction(action.id)
                refreshCount()
                true
            }
            isPermanentClientError(code) -> {
                db.deletePendingAction(action.id)
                refreshCount()
                true
            }
            else -> handleTransientFailure(listOf(action.id))
        }
    }

    private fun remapLocalPlaylistIdEverywhere(localId: String, realId: String) {
        db.remapLocalPlaylistId(localId, realId)
        val pending = db.getAllPendingActions().filter {
            it.actionType == ACTION_PLAYLIST_ADD_TRACK || it.actionType == ACTION_PLAYLIST_REMOVE_TRACK
        }
        for (act in pending) {
            val obj = parseJson(act.payloadJson) ?: continue
            val pid = obj.get("playlistId")?.asString
            if (pid == localId) {
                obj.addProperty("playlistId", realId)
                val trackId = obj.get("trackId")?.asString.orEmpty()
                val newDedup = "pl:$realId:$trackId"
                db.updatePendingActionDedupAndPayload(act.id, newDedup, obj.toString())
            }
        }
    }

    private fun processSingleMutation(action: PendingActionRecord): Boolean {
        val obj = parseJson(action.payloadJson) ?: run {
            db.deletePendingAction(action.id)
            return true
        }

        val result: Pair<Int, String?>? = when (action.actionType) {
            ACTION_FAVORITE_ADD -> {
                val trackId = obj.get("trackId")?.asString ?: ""
                val body = JsonObject().apply { addProperty("trackId", trackId) }
                executeJsonRequest("POST", "/api/favorites", action.userId, body)
            }
            ACTION_FAVORITE_REMOVE -> {
                val trackId = obj.get("trackId")?.asString ?: ""
                executeJsonRequest("DELETE", "/api/favorites/$trackId", action.userId, null)
            }
            ACTION_PLAYLIST_ADD_TRACK -> {
                val playlistId = obj.get("playlistId")?.asString ?: ""
                val trackId = obj.get("trackId")?.asString ?: ""
                val body = JsonObject().apply { addProperty("trackId", trackId) }
                executeJsonRequest("POST", "/api/playlists/$playlistId/tracks", action.userId, body)
            }
            ACTION_PLAYLIST_REMOVE_TRACK -> {
                val playlistId = obj.get("playlistId")?.asString ?: ""
                val trackId = obj.get("trackId")?.asString ?: ""
                executeJsonRequest("DELETE", "/api/playlists/$playlistId/tracks/$trackId", action.userId, null)
            }
            ACTION_SAVE_ALBUM -> {
                val albumId = obj.get("albumId")?.asString ?: ""
                executeJsonRequest("POST", "/api/albums/$albumId/save", action.userId, null)
            }
            ACTION_UNSAVE_ALBUM -> {
                val albumId = obj.get("albumId")?.asString ?: ""
                executeJsonRequest("DELETE", "/api/albums/$albumId/save", action.userId, null)
            }
            ACTION_FOLLOW_ARTIST -> {
                val artistId = obj.get("artistId")?.asString ?: ""
                executeJsonRequest("POST", "/api/artists/$artistId/follow", action.userId, null)
            }
            ACTION_UNFOLLOW_ARTIST -> {
                val artistId = obj.get("artistId")?.asString ?: ""
                executeJsonRequest("DELETE", "/api/artists/$artistId/follow", action.userId, null)
            }
            else -> {
                db.deletePendingAction(action.id)
                return true
            }
        }

        if (result == null) {
            return handleTransientFailure(listOf(action.id))
        }

        val (code, _) = result
        return when {
            code in 200..299 || isPermanentClientError(code) -> {
                db.deletePendingAction(action.id)
                refreshCount()
                true
            }
            else -> handleTransientFailure(listOf(action.id))
        }
    }

    private fun processPlayBatch(userId: String, chunk: List<PendingActionRecord>): Boolean {
        val arr = JsonArray()
        val ids = mutableListOf<Long>()
        for (act in chunk) {
            val obj = parseJson(act.payloadJson)
            if (obj != null) {
                arr.add(obj)
                ids.add(act.id)
            } else {
                db.deletePendingAction(act.id)
            }
        }
        if (ids.isEmpty()) return true

        val body = JsonObject().apply { add("plays", arr) }
        val result = executeJsonRequest("POST", "/api/plays/batch", userId, body)
            ?: return handleTransientFailure(ids)

        val (code, _) = result
        return when {
            code in 200..299 -> {
                db.deletePendingActions(ids)
                refreshCount()
                true
            }
            isPermanentClientError(code) -> {
                db.deletePendingActions(ids)
                refreshCount()
                true
            }
            else -> handleTransientFailure(ids)
        }
    }

    private fun processHomeBatch(userId: String, chunk: List<PendingActionRecord>): Boolean {
        val arr = JsonArray()
        val ids = mutableListOf<Long>()
        for (act in chunk) {
            val obj = parseJson(act.payloadJson)
            if (obj != null) {
                arr.add(obj)
                ids.add(act.id)
            } else {
                db.deletePendingAction(act.id)
            }
        }
        if (ids.isEmpty()) return true

        val body = JsonObject().apply { add("records", arr) }
        val result = executeJsonRequest("POST", "/api/home/record/batch", userId, body)
            ?: return handleTransientFailure(ids)

        val (code, _) = result
        return when {
            code in 200..299 -> {
                db.deletePendingActions(ids)
                refreshCount()
                true
            }
            isPermanentClientError(code) -> {
                db.deletePendingActions(ids)
                refreshCount()
                true
            }
            else -> handleTransientFailure(ids)
        }
    }

    private fun executeJsonRequest(
        method: String,
        path: String,
        userId: String,
        body: JsonObject?
    ): Pair<Int, String?>? {
        val url = "${ApiClient.cleanBaseUrl()}$path"
        val builder = Request.Builder()
            .url(url)
            .header("X-User-Id", userId)
            .header("X-Device-Id", ApiClient.deviceId)

        when (method) {
            "POST" -> builder.post((body?.toString() ?: "{}").toRequestBody(JSON_MEDIA_TYPE))
            "DELETE" -> builder.delete()
            else -> builder.get()
        }

        return try {
            ApiClient.okHttp.newCall(builder.build()).execute().use { resp ->
                val text = try { resp.body?.string() } catch (_: Exception) { null }
                resp.code to text
            }
        } catch (_: IOException) {
            reachabilityMonitor.reportNetworkFailure()
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun handleTransientFailure(ids: List<Long>): Boolean {
        db.incrementPendingRetry(ids)
        refreshCount()
        return false
    }

    private fun isPermanentClientError(code: Int): Boolean =
        code == 400 || code == 404 || code == 409

    private fun parseJson(raw: String): JsonObject? = try {
        JsonParser.parseString(raw).asJsonObject
    } catch (_: Exception) {
        null
    }
}
