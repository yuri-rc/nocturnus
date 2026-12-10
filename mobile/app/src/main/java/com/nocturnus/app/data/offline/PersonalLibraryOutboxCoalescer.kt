package com.nocturnus.app.data.offline

enum class OutboxCoalesceDecision {
    INSERT_NEW,
    KEEP_EXISTING,
    CANCEL_OPPOSITE,
}

object PersonalLibraryOutboxCoalescer {
    const val ACTION_SAVE_ALBUM = "SAVE_ALBUM"
    const val ACTION_UNSAVE_ALBUM = "UNSAVE_ALBUM"
    const val ACTION_FOLLOW_ARTIST = "FOLLOW_ARTIST"
    const val ACTION_UNFOLLOW_ARTIST = "UNFOLLOW_ARTIST"

    fun albumDedupKey(albumId: String): String = "album_save:$albumId"

    fun artistDedupKey(artistId: String): String = "artist_follow:$artistId"

    fun actionForAlbumSave(save: Boolean): String =
        if (save) ACTION_SAVE_ALBUM else ACTION_UNSAVE_ALBUM

    fun actionForArtistFollow(follow: Boolean): String =
        if (follow) ACTION_FOLLOW_ARTIST else ACTION_UNFOLLOW_ARTIST

    fun decide(existingActionType: String?, incomingActionType: String): OutboxCoalesceDecision {
        if (existingActionType == null) return OutboxCoalesceDecision.INSERT_NEW
        if (existingActionType == incomingActionType) return OutboxCoalesceDecision.KEEP_EXISTING
        val isOppositeAlbum =
            (existingActionType == ACTION_SAVE_ALBUM && incomingActionType == ACTION_UNSAVE_ALBUM) ||
                (existingActionType == ACTION_UNSAVE_ALBUM && incomingActionType == ACTION_SAVE_ALBUM)
        val isOppositeArtist =
            (existingActionType == ACTION_FOLLOW_ARTIST && incomingActionType == ACTION_UNFOLLOW_ARTIST) ||
                (existingActionType == ACTION_UNFOLLOW_ARTIST && incomingActionType == ACTION_FOLLOW_ARTIST)
        return if (isOppositeAlbum || isOppositeArtist) {
            OutboxCoalesceDecision.CANCEL_OPPOSITE
        } else {
            OutboxCoalesceDecision.INSERT_NEW
        }
    }
}
