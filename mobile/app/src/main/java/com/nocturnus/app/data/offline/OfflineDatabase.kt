package com.nocturnus.app.data.offline

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.AlbumRef
import com.nocturnus.app.data.model.ArtistRef
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.Track
import java.io.File

data class OfflineTrackRecord(
    val trackId: String,
    val title: String,
    val artistId: String?,
    val artistName: String?,
    val albumId: String?,
    val albumTitle: String?,
    val albumYear: Int?,
    val discNumber: Int = 1,
    val trackNumber: Int?,
    val duration: Double?,
    val localAudioPath: String?,
    val localCoverPath: String?,
    val localLyricsPath: String?,
    val remoteCoverUrl: String?,
    val fileSize: Long?,
    val status: String,
    val downloadedAt: Long?
) {
    fun toTrack(): Track {
        val resolvedCover = localCoverPath
            ?.takeIf { File(it).exists() && File(it).length() > 0L }
            ?.let { "file://$it" }
            ?: remoteCoverUrl

        val artistRef = ArtistRef(
            id = artistId.orEmpty(),
            name = artistName?.takeIf { it.isNotBlank() } ?: "Desconhecido"
        )
        val albumRef = AlbumRef(
            id = albumId.orEmpty(),
            title = albumTitle?.takeIf { it.isNotBlank() } ?: "Álbum",
            coverPath = resolvedCover,
            year = albumYear,
            artist = artistRef
        )
        return Track(
            id = trackId,
            title = title,
            filePath = localAudioPath?.takeIf { it.isNotBlank() },
            discNumber = discNumber.coerceAtLeast(1),
            trackNumber = trackNumber,
            duration = duration,
            fileSize = fileSize,
            coverPath = resolvedCover,
            album = albumRef,
            artist = artistRef
        )
    }
}

data class OfflineCollectionRecord(
    val collectionType: String,
    val collectionId: String,
    val title: String,
    val subtitle: String?,
    val description: String?,
    val artistId: String?,
    val artistName: String?,
    val year: Int?,
    val ownerUserId: String?,
    val isShared: Boolean,
    val localCoverPath: String?,
    val remoteCoverUrl: String?,
    val isLocalOnly: Boolean,
    val updatedAt: Long?
) {
    fun resolvedCover(): String? {
        return localCoverPath
            ?.takeIf { File(it).exists() && File(it).length() > 0L }
            ?.let { "file://$it" }
            ?: remoteCoverUrl
    }

    fun toAlbum(tracks: List<Track>? = null, artistCoverPath: String? = null): Album = Album(
        id = collectionId,
        title = title,
        coverPath = resolvedCover(),
        year = year,
        artist = ArtistRef(
            id = artistId.orEmpty(),
            name = artistName?.takeIf { it.isNotBlank() } ?: subtitle ?: "Desconhecido",
            coverPath = artistCoverPath
        ),
        tracks = tracks
    )

    fun toPlaylist(tracks: List<Track>? = null): Playlist {
        val list = tracks.orEmpty()
        val coversList = list.mapNotNull { it.coverPath }.distinct().take(4)
        return Playlist(
            id = collectionId,
            name = title,
            description = description,
            coverPath = resolvedCover() ?: coversList.firstOrNull(),
            covers = coversList,
            trackCount = list.size,
            totalDurationSeconds = list.sumOf { (it.duration ?: 0.0).toLong() },
            userId = ownerUserId,
            isShared = isShared,
            tracks = tracks
        )
    }
}

data class OfflineArtistRecord(
    val artistId: String,
    val name: String,
    val localCoverPath: String?,
    val remoteCoverUrl: String?,
    val updatedAt: Long?
) {
    fun resolvedCover(): String? {
        return localCoverPath
            ?.takeIf { it.isNotBlank() && File(it).exists() && File(it).length() > 0L }
            ?.let { "file://$it" }
    }
}

data class ProfileDownloadRecord(
    val userId: String,
    val targetType: String,
    val targetId: String,
    val createdAt: Long
)

data class RetrospectiveStateRecord(
    val userId: String,
    val hasAvailable: Boolean,
    val periodType: String?,
    val periodKey: String?,
    val title: String?,
    val updatedAt: Long?
)

data class PendingActionRecord(
    val id: Long,
    val userId: String,
    val actionType: String,
    val dedupKey: String?,
    val payloadJson: String,
    val createdAt: Long,
    val retryCount: Int
)

class OfflineDatabase(context: Context) : SQLiteOpenHelper(
    context.applicationContext,
    DB_NAME,
    null,
    DB_VERSION
) {
    companion object {
        const val DB_NAME = "nocturnus_offline.db"
        const val DB_VERSION = 4

        const val STATUS_NOT_DOWNLOADED = "NOT_DOWNLOADED"
        const val STATUS_QUEUED = "QUEUED"
        const val STATUS_DOWNLOADING = "DOWNLOADING"
        const val STATUS_DOWNLOADED = "DOWNLOADED"
        const val STATUS_FAILED = "FAILED"
    }

    private val writeLock = Any()

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS offline_tracks (
                track_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist_id TEXT,
                artist_name TEXT,
                album_id TEXT,
                album_title TEXT,
                album_year INTEGER,
                disc_number INTEGER NOT NULL DEFAULT 1,
                track_number INTEGER,
                duration REAL,
                local_audio_path TEXT,
                local_cover_path TEXT,
                local_lyrics_path TEXT,
                remote_cover_url TEXT,
                file_size INTEGER,
                status TEXT NOT NULL,
                downloaded_at INTEGER
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS offline_collections (
                collection_type TEXT NOT NULL,
                collection_id TEXT NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT,
                description TEXT,
                artist_id TEXT,
                artist_name TEXT,
                year INTEGER,
                owner_user_id TEXT,
                is_shared INTEGER DEFAULT 0,
                local_cover_path TEXT,
                remote_cover_url TEXT,
                is_local_only INTEGER DEFAULT 0,
                updated_at INTEGER,
                PRIMARY KEY (collection_type, collection_id)
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS offline_collection_tracks (
                collection_type TEXT NOT NULL,
                collection_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (collection_type, collection_id, track_id)
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS profile_downloads (
                user_id TEXT NOT NULL,
                target_type TEXT NOT NULL,
                target_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, target_type, target_id)
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS profile_favorites_cache (
                user_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                updated_at INTEGER,
                PRIMARY KEY (user_id, track_id)
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS profile_retrospective_state (
                user_id TEXT PRIMARY KEY,
                has_available INTEGER NOT NULL DEFAULT 0,
                period_type TEXT,
                period_key TEXT,
                title TEXT,
                updated_at INTEGER
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS pending_actions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                action_type TEXT NOT NULL,
                dedup_key TEXT,
                payload_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                retry_count INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS offline_artists (
                artist_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                local_cover_path TEXT,
                remote_cover_url TEXT,
                updated_at INTEGER
            )
            """.trimIndent()
        )

        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_dedup ON pending_actions(user_id, dedup_key)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_collection_tracks_pos ON offline_collection_tracks(collection_type, collection_id, position)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_profile_downloads_user ON profile_downloads(user_id, target_type)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS profile_saved_albums_cache (
                user_id TEXT NOT NULL,
                album_id TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, album_id)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS profile_followed_artists_cache (
                user_id TEXT NOT NULL,
                artist_id TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, artist_id)
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS offline_artists (
                    artist_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    local_cover_path TEXT,
                    remote_cover_url TEXT,
                    updated_at INTEGER
                )
                """.trimIndent()
            )
        }
        if (oldVersion < 3) {
            var hasDiscColumn = false
            db.rawQuery("PRAGMA table_info(offline_tracks)", null).use { c ->
                val nameIdx = c.getColumnIndex("name")
                while (c.moveToNext()) {
                    if (nameIdx >= 0 && c.getString(nameIdx) == "disc_number") {
                        hasDiscColumn = true
                        break
                    }
                }
            }
            if (!hasDiscColumn) {
                db.execSQL("ALTER TABLE offline_tracks ADD COLUMN disc_number INTEGER NOT NULL DEFAULT 1")
            }
        }
        if (oldVersion < 4) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS profile_saved_albums_cache (
                    user_id TEXT NOT NULL,
                    album_id TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (user_id, album_id)
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS profile_followed_artists_cache (
                    user_id TEXT NOT NULL,
                    artist_id TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (user_id, artist_id)
                )
                """.trimIndent()
            )
        }
    }

    // region Tracks
    fun upsertTrack(record: OfflineTrackRecord) {
        synchronized(writeLock) {
            upsertTrackInternal(writableDatabase, record)
        }
    }

    private fun upsertTrackInternal(db: SQLiteDatabase, record: OfflineTrackRecord) {
        val cv = ContentValues().apply {
            put("track_id", record.trackId)
            put("title", record.title)
            put("artist_id", record.artistId)
            put("artist_name", record.artistName)
            put("album_id", record.albumId)
            put("album_title", record.albumTitle)
            if (record.albumYear != null) put("album_year", record.albumYear) else putNull("album_year")
            put("disc_number", record.discNumber.coerceAtLeast(1))
            if (record.trackNumber != null) put("track_number", record.trackNumber) else putNull("track_number")
            if (record.duration != null) put("duration", record.duration) else putNull("duration")
            put("local_audio_path", record.localAudioPath)
            put("local_cover_path", record.localCoverPath)
            put("local_lyrics_path", record.localLyricsPath)
            put("remote_cover_url", record.remoteCoverUrl)
            if (record.fileSize != null) put("file_size", record.fileSize) else putNull("file_size")
            put("status", record.status)
            if (record.downloadedAt != null) put("downloaded_at", record.downloadedAt) else putNull("downloaded_at")
        }
        db.insertWithOnConflict("offline_tracks", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun upsertTrackMetadataOnly(track: Track, defaultStatus: String = STATUS_QUEUED) {
        synchronized(writeLock) {
            upsertTrackMetadataOnlyInternal(writableDatabase, track, defaultStatus)
        }
    }

    private fun upsertTrackMetadataOnlyInternal(db: SQLiteDatabase, track: Track, defaultStatus: String) {
        val existing = getTrack(track.id)
        val merged = OfflineTrackRecord(
            trackId = track.id,
            title = track.title.ifBlank { existing?.title ?: "Faixa" },
            artistId = track.artist?.id?.takeIf { it.isNotBlank() } ?: track.album?.artist?.id ?: existing?.artistId,
            artistName = track.displayArtist.takeIf { it.isNotBlank() } ?: existing?.artistName,
            albumId = track.album?.id?.takeIf { it.isNotBlank() } ?: existing?.albumId,
            albumTitle = track.displayAlbum.takeIf { it.isNotBlank() } ?: existing?.albumTitle,
            albumYear = track.album?.year ?: existing?.albumYear,
            discNumber = track.discNumber.coerceAtLeast(1),
            trackNumber = track.trackNumber ?: existing?.trackNumber,
            duration = track.duration ?: existing?.duration,
            localAudioPath = existing?.localAudioPath,
            localCoverPath = existing?.localCoverPath,
            localLyricsPath = existing?.localLyricsPath,
            remoteCoverUrl = track.coverPath?.takeIf { !it.startsWith("file://") } ?: existing?.remoteCoverUrl,
            fileSize = track.fileSize ?: existing?.fileSize,
            status = existing?.status ?: defaultStatus,
            downloadedAt = existing?.downloadedAt
        )
        upsertTrackInternal(db, merged)
    }

    fun upsertTracksMetadataBatch(tracks: List<Track>, defaultStatusResolver: (Track) -> String) {
        if (tracks.isEmpty()) return
        synchronized(writeLock) {
            val db = writableDatabase
            db.beginTransaction()
            try {
                for (track in tracks) {
                    upsertTrackMetadataOnlyInternal(db, track, defaultStatusResolver(track))
                }
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }

    fun updateTrackStatus(
        trackId: String,
        status: String,
        localAudioPath: String? = null,
        localCoverPath: String? = null,
        localLyricsPath: String? = null,
        fileSize: Long? = null,
        downloadedAt: Long? = null
    ) {
        synchronized(writeLock) {
            val existing = getTrack(trackId) ?: return
            upsertTrackInternal(
                writableDatabase,
                existing.copy(
                    status = status,
                    localAudioPath = localAudioPath ?: existing.localAudioPath,
                    localCoverPath = localCoverPath ?: existing.localCoverPath,
                    localLyricsPath = localLyricsPath ?: existing.localLyricsPath,
                    fileSize = fileSize ?: existing.fileSize,
                    downloadedAt = downloadedAt ?: existing.downloadedAt
                )
            )
        }
    }

    fun updateTrackDownloadState(
        trackId: String,
        status: String,
        localAudioPath: String? = null,
        clearAudioPath: Boolean = false,
        fileSize: Long? = null,
        downloadedAt: Long? = null
    ) {
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                put("status", status)
                if (clearAudioPath) {
                    putNull("local_audio_path")
                } else if (localAudioPath != null) {
                    put("local_audio_path", localAudioPath)
                }
                if (fileSize != null) {
                    put("file_size", fileSize)
                }
                if (downloadedAt != null) {
                    put("downloaded_at", downloadedAt)
                }
            }
            writableDatabase.update("offline_tracks", cv, "track_id = ?", arrayOf(trackId))
        }
    }

    fun updateTrackExtrasIfPresent(
        trackId: String,
        localCoverPath: String? = null,
        localLyricsPath: String? = null
    ) {
        if (localCoverPath == null && localLyricsPath == null) return
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                if (localCoverPath != null) put("local_cover_path", localCoverPath)
                if (localLyricsPath != null) put("local_lyrics_path", localLyricsPath)
            }
            writableDatabase.update("offline_tracks", cv, "track_id = ?", arrayOf(trackId))
        }
    }

    fun resetStaleDownloadingTracks(): Int {
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                put("status", STATUS_NOT_DOWNLOADED)
            }
            return writableDatabase.update(
                "offline_tracks",
                cv,
                "status IN (?, ?)",
                arrayOf(STATUS_DOWNLOADING, STATUS_QUEUED)
            )
        }
    }

    fun updateCollectionLocalCoverIfPresent(
        collectionType: String,
        collectionId: String,
        localCoverPath: String
    ) {
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                put("local_cover_path", localCoverPath)
            }
            writableDatabase.update(
                "offline_collections",
                cv,
                "collection_type = ? AND collection_id = ?",
                arrayOf(collectionType, collectionId)
            )
        }
    }

    fun getTrack(trackId: String): OfflineTrackRecord? {
        readableDatabase.rawQuery(
            "SELECT * FROM offline_tracks WHERE track_id = ?",
            arrayOf(trackId)
        ).use { c ->
            return if (c.moveToFirst()) readTrack(c) else null
        }
    }

    fun getTracksByIds(trackIds: List<String>): List<OfflineTrackRecord> {
        if (trackIds.isEmpty()) return emptyList()
        val placeholders = trackIds.joinToString(",") { "?" }
        val result = mutableMapOf<String, OfflineTrackRecord>()
        readableDatabase.rawQuery(
            "SELECT * FROM offline_tracks WHERE track_id IN ($placeholders)",
            trackIds.toTypedArray()
        ).use { c ->
            while (c.moveToNext()) {
                val rec = readTrack(c)
                result[rec.trackId] = rec
            }
        }
        return trackIds.mapNotNull { result[it] }
    }

    fun getAllTracks(): List<OfflineTrackRecord> {
        val list = mutableListOf<OfflineTrackRecord>()
        readableDatabase.rawQuery("SELECT * FROM offline_tracks", null).use { c ->
            while (c.moveToNext()) list.add(readTrack(c))
        }
        return list
    }

    fun getDownloadedTracksByIds(trackIds: List<String>): List<OfflineTrackRecord> {
        if (trackIds.isEmpty()) return emptyList()
        return getTracksByIds(trackIds).filter { rec ->
            rec.status == STATUS_DOWNLOADED &&
                !rec.localAudioPath.isNullOrBlank() &&
                File(rec.localAudioPath).let { it.exists() && it.length() > 0L }
        }
    }

    fun updateTrackArtist(trackId: String, artistId: String, artistName: String? = null) {
        synchronized(writeLock) {
            val existing = getTrack(trackId) ?: return
            val resolvedName = artistName?.takeIf { it.isNotBlank() && it != "Desconhecido" } ?: existing.artistName
            upsertTrack(existing.copy(artistId = artistId, artistName = resolvedName))
        }
    }

    fun getDownloadedTrackIds(): Set<String> {
        val ids = mutableSetOf<String>()
        readableDatabase.rawQuery(
            "SELECT track_id, local_audio_path FROM offline_tracks WHERE status = ?",
            arrayOf(STATUS_DOWNLOADED)
        ).use { c ->
            while (c.moveToNext()) {
                val id = c.getString(0)
                val path = c.getStringOrNull(1)
                if (!path.isNullOrBlank()) {
                    val f = File(path)
                    if (f.exists() && f.length() > 0L) {
                        ids.add(id)
                    }
                }
            }
        }
        return ids
    }

    fun getInProgressTrackIds(): Set<String> {
        val ids = mutableSetOf<String>()
        readableDatabase.rawQuery(
            "SELECT track_id FROM offline_tracks WHERE status IN (?, ?)",
            arrayOf(STATUS_QUEUED, STATUS_DOWNLOADING)
        ).use { c ->
            while (c.moveToNext()) {
                ids.add(c.getString(0))
            }
        }
        return ids
    }

    fun searchTracksGlobal(query: String): List<OfflineTrackRecord> {
        val like = "%${query.trim()}%"
        val list = mutableListOf<OfflineTrackRecord>()
        readableDatabase.rawQuery(
            """
            SELECT * FROM offline_tracks
            WHERE status = ?
              AND (title LIKE ? COLLATE NOCASE
                   OR artist_name LIKE ? COLLATE NOCASE
                   OR album_title LIKE ? COLLATE NOCASE)
            ORDER BY title COLLATE NOCASE ASC
            LIMIT 100
            """.trimIndent(),
            arrayOf(STATUS_DOWNLOADED, like, like, like)
        ).use { c ->
            while (c.moveToNext()) list.add(readTrack(c))
        }
        return list
    }

    fun deleteTrackRecord(trackId: String) {
        synchronized(writeLock) {
            writableDatabase.delete("offline_tracks", "track_id = ?", arrayOf(trackId))
        }
    }

    private fun readTrack(c: Cursor): OfflineTrackRecord = OfflineTrackRecord(
        trackId = c.getString(c.getColumnIndexOrThrow("track_id")),
        title = c.getString(c.getColumnIndexOrThrow("title")),
        artistId = c.getStringOrNull(c.getColumnIndexOrThrow("artist_id")),
        artistName = c.getStringOrNull(c.getColumnIndexOrThrow("artist_name")),
        albumId = c.getStringOrNull(c.getColumnIndexOrThrow("album_id")),
        albumTitle = c.getStringOrNull(c.getColumnIndexOrThrow("album_title")),
        albumYear = c.getIntOrNull(c.getColumnIndexOrThrow("album_year")),
        discNumber = c.getColumnIndex("disc_number").let { idx ->
            if (idx >= 0 && !c.isNull(idx)) c.getInt(idx).coerceAtLeast(1) else 1
        },
        trackNumber = c.getIntOrNull(c.getColumnIndexOrThrow("track_number")),
        duration = c.getDoubleOrNull(c.getColumnIndexOrThrow("duration")),
        localAudioPath = c.getStringOrNull(c.getColumnIndexOrThrow("local_audio_path")),
        localCoverPath = c.getStringOrNull(c.getColumnIndexOrThrow("local_cover_path")),
        localLyricsPath = c.getStringOrNull(c.getColumnIndexOrThrow("local_lyrics_path")),
        remoteCoverUrl = c.getStringOrNull(c.getColumnIndexOrThrow("remote_cover_url")),
        fileSize = c.getLongOrNull(c.getColumnIndexOrThrow("file_size")),
        status = c.getString(c.getColumnIndexOrThrow("status")),
        downloadedAt = c.getLongOrNull(c.getColumnIndexOrThrow("downloaded_at"))
    )
    // endregion

    // region Collections
    fun upsertCollection(record: OfflineCollectionRecord) {
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                put("collection_type", record.collectionType)
                put("collection_id", record.collectionId)
                put("title", record.title)
                put("subtitle", record.subtitle)
                put("description", record.description)
                put("artist_id", record.artistId)
                put("artist_name", record.artistName)
                if (record.year != null) put("year", record.year) else putNull("year")
                put("owner_user_id", record.ownerUserId)
                put("is_shared", if (record.isShared) 1 else 0)
                put("local_cover_path", record.localCoverPath)
                put("remote_cover_url", record.remoteCoverUrl)
                put("is_local_only", if (record.isLocalOnly) 1 else 0)
                if (record.updatedAt != null) put("updated_at", record.updatedAt) else putNull("updated_at")
            }
            writableDatabase.insertWithOnConflict(
                "offline_collections",
                null,
                cv,
                SQLiteDatabase.CONFLICT_REPLACE
            )
        }
    }

    fun getCollection(collectionType: String, collectionId: String): OfflineCollectionRecord? {
        readableDatabase.rawQuery(
            "SELECT * FROM offline_collections WHERE collection_type = ? AND collection_id = ?",
            arrayOf(collectionType, collectionId)
        ).use { c ->
            return if (c.moveToFirst()) readCollection(c) else null
        }
    }

    fun getCollectionsForProfile(userId: String, collectionType: String): List<OfflineCollectionRecord> {
        val list = mutableListOf<OfflineCollectionRecord>()
        readableDatabase.rawQuery(
            """
            SELECT oc.* FROM offline_collections oc
            INNER JOIN profile_downloads pd
              ON pd.target_type = oc.collection_type AND pd.target_id = oc.collection_id
            WHERE pd.user_id = ? AND oc.collection_type = ?
            ORDER BY pd.created_at DESC
            """.trimIndent(),
            arrayOf(userId, collectionType)
        ).use { c ->
            while (c.moveToNext()) list.add(readCollection(c))
        }
        return list
    }

    fun searchCollectionsForProfile(userId: String, query: String): List<OfflineCollectionRecord> {
        val like = "%${query.trim()}%"
        val list = mutableListOf<OfflineCollectionRecord>()
        readableDatabase.rawQuery(
            """
            SELECT oc.* FROM offline_collections oc
            INNER JOIN profile_downloads pd
              ON pd.target_type = oc.collection_type AND pd.target_id = oc.collection_id
            WHERE pd.user_id = ?
              AND (oc.title LIKE ? COLLATE NOCASE OR oc.artist_name LIKE ? COLLATE NOCASE)
            ORDER BY oc.title COLLATE NOCASE ASC
            LIMIT 50
            """.trimIndent(),
            arrayOf(userId, like, like)
        ).use { c ->
            while (c.moveToNext()) list.add(readCollection(c))
        }
        return list
    }

    fun getAllCollections(): List<OfflineCollectionRecord> {
        val list = mutableListOf<OfflineCollectionRecord>()
        readableDatabase.rawQuery("SELECT * FROM offline_collections", null).use { c ->
            while (c.moveToNext()) list.add(readCollection(c))
        }
        return list
    }

    fun deleteCollection(collectionType: String, collectionId: String) {
        synchronized(writeLock) {
            val db = writableDatabase
            db.beginTransaction()
            try {
                db.delete(
                    "offline_collection_tracks",
                    "collection_type = ? AND collection_id = ?",
                    arrayOf(collectionType, collectionId)
                )
                db.delete(
                    "offline_collections",
                    "collection_type = ? AND collection_id = ?",
                    arrayOf(collectionType, collectionId)
                )
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }

    fun replaceCollectionTracks(collectionType: String, collectionId: String, trackIds: List<String>) {
        synchronized(writeLock) {
            val db = writableDatabase
            db.beginTransaction()
            try {
                db.delete(
                    "offline_collection_tracks",
                    "collection_type = ? AND collection_id = ?",
                    arrayOf(collectionType, collectionId)
                )
                trackIds.distinct().forEachIndexed { idx, tid ->
                    val cv = ContentValues().apply {
                        put("collection_type", collectionType)
                        put("collection_id", collectionId)
                        put("track_id", tid)
                        put("position", idx)
                    }
                    db.insertWithOnConflict("offline_collection_tracks", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
                }
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }

    fun addTrackToCollection(collectionType: String, collectionId: String, trackId: String) {
        val db = writableDatabase
        val nextPos = readableDatabase.rawQuery(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM offline_collection_tracks WHERE collection_type = ? AND collection_id = ?",
            arrayOf(collectionType, collectionId)
        ).use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }
        val cv = ContentValues().apply {
            put("collection_type", collectionType)
            put("collection_id", collectionId)
            put("track_id", trackId)
            put("position", nextPos)
        }
        db.insertWithOnConflict("offline_collection_tracks", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
    }

    fun removeTrackFromCollection(collectionType: String, collectionId: String, trackId: String) {
        writableDatabase.delete(
            "offline_collection_tracks",
            "collection_type = ? AND collection_id = ? AND track_id = ?",
            arrayOf(collectionType, collectionId, trackId)
        )
    }

    fun getCollectionTrackIds(collectionType: String, collectionId: String): List<String> {
        val ids = mutableListOf<String>()
        readableDatabase.rawQuery(
            "SELECT track_id FROM offline_collection_tracks WHERE collection_type = ? AND collection_id = ? ORDER BY position ASC",
            arrayOf(collectionType, collectionId)
        ).use { c ->
            while (c.moveToNext()) ids.add(c.getString(0))
        }
        return ids
    }

    fun getCollectionTracks(collectionType: String, collectionId: String): List<OfflineTrackRecord> {
        val ids = getCollectionTrackIds(collectionType, collectionId)
        return getTracksByIds(ids)
    }

    fun remapLocalPlaylistId(localId: String, realId: String) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.execSQL(
                "UPDATE offline_collections SET collection_id = ?, is_local_only = 0 WHERE collection_type = 'PLAYLIST' AND collection_id = ?",
                arrayOf(realId, localId)
            )
            db.execSQL(
                "UPDATE offline_collection_tracks SET collection_id = ? WHERE collection_type = 'PLAYLIST' AND collection_id = ?",
                arrayOf(realId, localId)
            )
            db.execSQL(
                "UPDATE profile_downloads SET target_id = ? WHERE target_type = 'PLAYLIST' AND target_id = ?",
                arrayOf(realId, localId)
            )
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun updateCollectionArtist(collectionType: String, collectionId: String, artistId: String, artistName: String? = null) {
        synchronized(writeLock) {
            val existing = getCollection(collectionType, collectionId) ?: return
            val resolvedName = artistName?.takeIf { it.isNotBlank() && it != "Desconhecido" } ?: existing.artistName
            upsertCollection(existing.copy(artistId = artistId, artistName = resolvedName))
        }
    }

    private fun readCollection(c: Cursor): OfflineCollectionRecord = OfflineCollectionRecord(
        collectionType = c.getString(c.getColumnIndexOrThrow("collection_type")),
        collectionId = c.getString(c.getColumnIndexOrThrow("collection_id")),
        title = c.getString(c.getColumnIndexOrThrow("title")),
        subtitle = c.getStringOrNull(c.getColumnIndexOrThrow("subtitle")),
        description = c.getStringOrNull(c.getColumnIndexOrThrow("description")),
        artistId = c.getStringOrNull(c.getColumnIndexOrThrow("artist_id")),
        artistName = c.getStringOrNull(c.getColumnIndexOrThrow("artist_name")),
        year = c.getIntOrNull(c.getColumnIndexOrThrow("year")),
        ownerUserId = c.getStringOrNull(c.getColumnIndexOrThrow("owner_user_id")),
        isShared = c.getInt(c.getColumnIndexOrThrow("is_shared")) == 1,
        localCoverPath = c.getStringOrNull(c.getColumnIndexOrThrow("local_cover_path")),
        remoteCoverUrl = c.getStringOrNull(c.getColumnIndexOrThrow("remote_cover_url")),
        isLocalOnly = c.getInt(c.getColumnIndexOrThrow("is_local_only")) == 1,
        updatedAt = c.getLongOrNull(c.getColumnIndexOrThrow("updated_at"))
    )
    // endregion

    // region Artists
    fun upsertArtist(
        artistId: String,
        name: String,
        localCoverPath: String? = null,
        remoteCoverUrl: String? = null,
        updatedAt: Long = System.currentTimeMillis() / 1000L
    ) {
        if (artistId.isBlank()) return
        synchronized(writeLock) {
            val existing = getArtist(artistId)
            val resolvedName = name.takeIf { it.isNotBlank() && it != "Desconhecido" }
                ?: existing?.name?.takeIf { it.isNotBlank() && it != "Desconhecido" }
                ?: name.ifBlank { existing?.name ?: "Desconhecido" }
            val resolvedLocalCover = localCoverPath
                ?.takeIf { it.isNotBlank() && File(it).let { f -> f.exists() && f.length() > 0L } }
                ?: existing?.localCoverPath
                    ?.takeIf { it.isNotBlank() && File(it).let { f -> f.exists() && f.length() > 0L } }
            val resolvedRemoteCover = remoteCoverUrl
                ?.takeIf { it.isNotBlank() && !it.startsWith("file://") }
                ?: existing?.remoteCoverUrl

            val cv = ContentValues().apply {
                put("artist_id", artistId)
                put("name", resolvedName)
                put("local_cover_path", resolvedLocalCover)
                put("remote_cover_url", resolvedRemoteCover)
                put("updated_at", updatedAt)
            }
            writableDatabase.insertWithOnConflict("offline_artists", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        }
    }

    fun getArtist(artistId: String): OfflineArtistRecord? {
        readableDatabase.rawQuery(
            "SELECT * FROM offline_artists WHERE artist_id = ?",
            arrayOf(artistId)
        ).use { c ->
            return if (c.moveToFirst()) readArtist(c) else null
        }
    }

    fun getAllArtists(): List<OfflineArtistRecord> {
        val list = mutableListOf<OfflineArtistRecord>()
        readableDatabase.rawQuery("SELECT * FROM offline_artists", null).use { c ->
            while (c.moveToNext()) list.add(readArtist(c))
        }
        return list
    }

    fun deleteArtist(artistId: String) {
        synchronized(writeLock) {
            writableDatabase.delete("offline_artists", "artist_id = ?", arrayOf(artistId))
        }
    }

    private fun readArtist(c: Cursor): OfflineArtistRecord = OfflineArtistRecord(
        artistId = c.getString(c.getColumnIndexOrThrow("artist_id")),
        name = c.getString(c.getColumnIndexOrThrow("name")),
        localCoverPath = c.getStringOrNull(c.getColumnIndexOrThrow("local_cover_path")),
        remoteCoverUrl = c.getStringOrNull(c.getColumnIndexOrThrow("remote_cover_url")),
        updatedAt = c.getLongOrNull(c.getColumnIndexOrThrow("updated_at"))
    )
    // endregion

    // region Profile Downloads
    fun addProfileDownload(userId: String, targetType: String, targetId: String, createdAt: Long = System.currentTimeMillis() / 1000L) {
        synchronized(writeLock) {
            val cv = ContentValues().apply {
                put("user_id", userId)
                put("target_type", targetType)
                put("target_id", targetId)
                put("created_at", createdAt)
            }
            writableDatabase.insertWithOnConflict("profile_downloads", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        }
    }

    fun removeProfileDownload(userId: String, targetType: String, targetId: String) {
        synchronized(writeLock) {
            writableDatabase.delete(
                "profile_downloads",
                "user_id = ? AND target_type = ? AND target_id = ?",
                arrayOf(userId, targetType, targetId)
            )
        }
    }

    fun hasProfileDownload(userId: String, targetType: String, targetId: String): Boolean {
        readableDatabase.rawQuery(
            "SELECT 1 FROM profile_downloads WHERE user_id = ? AND target_type = ? AND target_id = ? LIMIT 1",
            arrayOf(userId, targetType, targetId)
        ).use { c -> return c.moveToFirst() }
    }

    fun getAllProfileDownloads(): List<ProfileDownloadRecord> {
        val list = mutableListOf<ProfileDownloadRecord>()
        readableDatabase.rawQuery("SELECT * FROM profile_downloads", null).use { c ->
            while (c.moveToNext()) {
                list.add(
                    ProfileDownloadRecord(
                        userId = c.getString(c.getColumnIndexOrThrow("user_id")),
                        targetType = c.getString(c.getColumnIndexOrThrow("target_type")),
                        targetId = c.getString(c.getColumnIndexOrThrow("target_id")),
                        createdAt = c.getLong(c.getColumnIndexOrThrow("created_at"))
                    )
                )
            }
        }
        return list
    }

    fun getProfileDownloads(userId: String): List<ProfileDownloadRecord> {
        val list = mutableListOf<ProfileDownloadRecord>()
        readableDatabase.rawQuery(
            "SELECT * FROM profile_downloads WHERE user_id = ? ORDER BY created_at DESC",
            arrayOf(userId)
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    ProfileDownloadRecord(
                        userId = c.getString(c.getColumnIndexOrThrow("user_id")),
                        targetType = c.getString(c.getColumnIndexOrThrow("target_type")),
                        targetId = c.getString(c.getColumnIndexOrThrow("target_id")),
                        createdAt = c.getLong(c.getColumnIndexOrThrow("created_at"))
                    )
                )
            }
        }
        return list
    }
    // endregion

    // region Favorites Cache
    fun replaceFavoritesCache(userId: String, trackIds: List<String>) {
        val db = writableDatabase
        val now = System.currentTimeMillis() / 1000L
        db.beginTransaction()
        try {
            db.delete("profile_favorites_cache", "user_id = ?", arrayOf(userId))
            trackIds.distinct().forEachIndexed { idx, tid ->
                val cv = ContentValues().apply {
                    put("user_id", userId)
                    put("track_id", tid)
                    put("position", idx)
                    put("updated_at", now)
                }
                db.insertWithOnConflict("profile_favorites_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun addFavoriteToCache(userId: String, trackId: String) {
        val now = System.currentTimeMillis() / 1000L
        val nextPos = readableDatabase.rawQuery(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM profile_favorites_cache WHERE user_id = ?",
            arrayOf(userId)
        ).use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }
        val cv = ContentValues().apply {
            put("user_id", userId)
            put("track_id", trackId)
            put("position", nextPos)
            put("updated_at", now)
        }
        writableDatabase.insertWithOnConflict("profile_favorites_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun removeFavoriteFromCache(userId: String, trackId: String) {
        writableDatabase.delete(
            "profile_favorites_cache",
            "user_id = ? AND track_id = ?",
            arrayOf(userId, trackId)
        )
    }

    fun getFavoriteTrackIds(userId: String): List<String> {
        val ids = mutableListOf<String>()
        readableDatabase.rawQuery(
            "SELECT track_id FROM profile_favorites_cache WHERE user_id = ? ORDER BY position ASC",
            arrayOf(userId)
        ).use { c ->
            while (c.moveToNext()) ids.add(c.getString(0))
        }
        return ids
    }

    fun getAllFavoriteTrackIds(): Set<String> {
        val ids = mutableSetOf<String>()
        readableDatabase.rawQuery(
            "SELECT DISTINCT track_id FROM profile_favorites_cache",
            null
        ).use { c ->
            while (c.moveToNext()) ids.add(c.getString(0))
        }
        return ids
    }
    // endregion

    // region Retrospective State
    fun saveRetrospectiveState(record: RetrospectiveStateRecord) {
        val cv = ContentValues().apply {
            put("user_id", record.userId)
            put("has_available", if (record.hasAvailable) 1 else 0)
            put("period_type", record.periodType)
            put("period_key", record.periodKey)
            put("title", record.title)
            put("updated_at", record.updatedAt ?: (System.currentTimeMillis() / 1000L))
        }
        writableDatabase.insertWithOnConflict(
            "profile_retrospective_state",
            null,
            cv,
            SQLiteDatabase.CONFLICT_REPLACE
        )
    }

    fun getRetrospectiveState(userId: String): RetrospectiveStateRecord? {
        readableDatabase.rawQuery(
            "SELECT * FROM profile_retrospective_state WHERE user_id = ?",
            arrayOf(userId)
        ).use { c ->
            if (!c.moveToFirst()) return null
            return RetrospectiveStateRecord(
                userId = c.getString(c.getColumnIndexOrThrow("user_id")),
                hasAvailable = c.getInt(c.getColumnIndexOrThrow("has_available")) == 1,
                periodType = c.getStringOrNull(c.getColumnIndexOrThrow("period_type")),
                periodKey = c.getStringOrNull(c.getColumnIndexOrThrow("period_key")),
                title = c.getStringOrNull(c.getColumnIndexOrThrow("title")),
                updatedAt = c.getLongOrNull(c.getColumnIndexOrThrow("updated_at"))
            )
        }
    }
    // endregion

    // region Pending Actions (Outbox)
    fun insertPendingAction(
        userId: String,
        actionType: String,
        dedupKey: String?,
        payloadJson: String,
        createdAt: Long = System.currentTimeMillis() / 1000L
    ): Long {
        val cv = ContentValues().apply {
            put("user_id", userId)
            put("action_type", actionType)
            put("dedup_key", dedupKey)
            put("payload_json", payloadJson)
            put("created_at", createdAt)
            put("retry_count", 0)
        }
        return writableDatabase.insert("pending_actions", null, cv)
    }

    fun findPendingByDedupKey(userId: String, dedupKey: String): PendingActionRecord? {
        readableDatabase.rawQuery(
            "SELECT * FROM pending_actions WHERE user_id = ? AND dedup_key = ? ORDER BY id DESC LIMIT 1",
            arrayOf(userId, dedupKey)
        ).use { c ->
            return if (c.moveToFirst()) readPendingAction(c) else null
        }
    }

    fun updatePendingActionPayload(id: Long, payloadJson: String) {
        val cv = ContentValues().apply { put("payload_json", payloadJson) }
        writableDatabase.update("pending_actions", cv, "id = ?", arrayOf(id.toString()))
    }

    fun updatePendingActionDedupAndPayload(id: Long, dedupKey: String?, payloadJson: String) {
        val cv = ContentValues().apply {
            put("dedup_key", dedupKey)
            put("payload_json", payloadJson)
        }
        writableDatabase.update("pending_actions", cv, "id = ?", arrayOf(id.toString()))
    }

    fun getAllPendingActions(): List<PendingActionRecord> {
        val list = mutableListOf<PendingActionRecord>()
        readableDatabase.rawQuery(
            "SELECT * FROM pending_actions ORDER BY id ASC",
            null
        ).use { c ->
            while (c.moveToNext()) list.add(readPendingAction(c))
        }
        return list
    }

    fun getPendingActionsCount(): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM pending_actions", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    fun deletePendingAction(id: Long) {
        writableDatabase.delete("pending_actions", "id = ?", arrayOf(id.toString()))
    }

    fun deletePendingActions(ids: List<Long>) {
        if (ids.isEmpty()) return
        val placeholders = ids.joinToString(",") { "?" }
        writableDatabase.delete(
            "pending_actions",
            "id IN ($placeholders)",
            ids.map { it.toString() }.toTypedArray()
        )
    }

    fun incrementPendingRetry(ids: List<Long>) {
        if (ids.isEmpty()) return
        val placeholders = ids.joinToString(",") { "?" }
        writableDatabase.execSQL(
            "UPDATE pending_actions SET retry_count = retry_count + 1 WHERE id IN ($placeholders)",
            ids.map { it.toString() }.toTypedArray()
        )
    }

    private fun readPendingAction(c: Cursor): PendingActionRecord = PendingActionRecord(
        id = c.getLong(c.getColumnIndexOrThrow("id")),
        userId = c.getString(c.getColumnIndexOrThrow("user_id")),
        actionType = c.getString(c.getColumnIndexOrThrow("action_type")),
        dedupKey = c.getStringOrNull(c.getColumnIndexOrThrow("dedup_key")),
        payloadJson = c.getString(c.getColumnIndexOrThrow("payload_json")),
        createdAt = c.getLong(c.getColumnIndexOrThrow("created_at")),
        retryCount = c.getInt(c.getColumnIndexOrThrow("retry_count"))
    )
    // endregion

    private fun Cursor.getStringOrNull(idx: Int): String? = if (isNull(idx)) null else getString(idx)
    private fun Cursor.getIntOrNull(idx: Int): Int? = if (isNull(idx)) null else getInt(idx)
    private fun Cursor.getLongOrNull(idx: Int): Long? = if (isNull(idx)) null else getLong(idx)
    private fun Cursor.getDoubleOrNull(idx: Int): Double? = if (isNull(idx)) null else getDouble(idx)

    // region Personal Library Cache (SPEC-37)
    fun replaceSavedAlbumsCache(userId: String, albumIds: List<String>) {
        if (userId.isBlank()) return
        val db = writableDatabase
        val now = System.currentTimeMillis() / 1000L
        db.beginTransaction()
        try {
            db.delete("profile_saved_albums_cache", "user_id = ?", arrayOf(userId))
            albumIds.distinct().forEach { albumId ->
                val cv = ContentValues().apply {
                    put("user_id", userId)
                    put("album_id", albumId)
                    put("updated_at", now)
                }
                db.insertWithOnConflict("profile_saved_albums_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun addSavedAlbumToCache(userId: String, albumId: String) {
        if (userId.isBlank() || albumId.isBlank()) return
        val cv = ContentValues().apply {
            put("user_id", userId)
            put("album_id", albumId)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("profile_saved_albums_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun removeSavedAlbumFromCache(userId: String, albumId: String) {
        if (userId.isBlank() || albumId.isBlank()) return
        writableDatabase.delete(
            "profile_saved_albums_cache",
            "user_id = ? AND album_id = ?",
            arrayOf(userId, albumId),
        )
    }

    fun getSavedAlbumIds(userId: String): Set<String> {
        if (userId.isBlank()) return emptySet()
        val ids = linkedSetOf<String>()
        readableDatabase.rawQuery(
            "SELECT album_id FROM profile_saved_albums_cache WHERE user_id = ? ORDER BY updated_at DESC",
            arrayOf(userId),
        ).use { c ->
            while (c.moveToNext()) ids.add(c.getString(0))
        }
        return ids
    }

    fun replaceFollowedArtistsCache(userId: String, artistIds: List<String>) {
        if (userId.isBlank()) return
        val db = writableDatabase
        val now = System.currentTimeMillis() / 1000L
        db.beginTransaction()
        try {
            db.delete("profile_followed_artists_cache", "user_id = ?", arrayOf(userId))
            artistIds.distinct().forEach { artistId ->
                val cv = ContentValues().apply {
                    put("user_id", userId)
                    put("artist_id", artistId)
                    put("updated_at", now)
                }
                db.insertWithOnConflict("profile_followed_artists_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun addFollowedArtistToCache(userId: String, artistId: String) {
        if (userId.isBlank() || artistId.isBlank()) return
        val cv = ContentValues().apply {
            put("user_id", userId)
            put("artist_id", artistId)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("profile_followed_artists_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun removeFollowedArtistFromCache(userId: String, artistId: String) {
        if (userId.isBlank() || artistId.isBlank()) return
        writableDatabase.delete(
            "profile_followed_artists_cache",
            "user_id = ? AND artist_id = ?",
            arrayOf(userId, artistId),
        )
    }

    fun getFollowedArtistIds(userId: String): Set<String> {
        if (userId.isBlank()) return emptySet()
        val ids = linkedSetOf<String>()
        readableDatabase.rawQuery(
            "SELECT artist_id FROM profile_followed_artists_cache WHERE user_id = ? ORDER BY updated_at DESC",
            arrayOf(userId),
        ).use { c ->
            while (c.moveToNext()) ids.add(c.getString(0))
        }
        return ids
    }
    // endregion
}
