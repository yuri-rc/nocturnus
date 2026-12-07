package com.nocturnus.app.data.model

import com.google.gson.annotations.SerializedName

data class WsTrackState(
    @SerializedName("trackId") val trackId: String = "",
    @SerializedName("title") val title: String = "",
    @SerializedName("artist") val artist: String = "",
    @SerializedName("album") val album: String = "",
    @SerializedName("coverUrl") val coverUrl: String? = null,
    @SerializedName("duration") val duration: Double = 0.0
)

data class WsPlaybackState(
    @SerializedName("currentTrack") val currentTrack: WsTrackState? = null,
    @SerializedName("currentTime") val currentTime: Double = 0.0,
    @SerializedName("isPlaying") val isPlaying: Boolean = false,
    @SerializedName("queue") val queue: List<String> = emptyList(),
    @SerializedName("repeatMode") val repeatMode: String? = null,
    @SerializedName("shuffleEnabled") val shuffleEnabled: Boolean? = null,
    @SerializedName("fromDeviceId") val fromDeviceId: String? = null,
    @SerializedName("timestamp") val timestamp: Long? = null,
    @SerializedName("seq") val seq: Long? = null,
    @SerializedName("playInstanceId") val playInstanceId: String? = null,
    val isSync: Boolean = false
)

data class WsDeviceInfo(
    @SerializedName("deviceId") val deviceId: String = "",
    @SerializedName("deviceName") val deviceName: String = "",
    @SerializedName("deviceType") val deviceType: String? = null,
    @SerializedName("role") val role: String = "controller", // "player" | "controller"
    @SerializedName("userId") val userId: String = "",
    @SerializedName("isLeader") val isLeader: Boolean? = null
)

data class WsSessionListItem(
    @SerializedName("sessionId") val sessionId: String = "",
    @SerializedName("ownerName") val ownerName: String = "",
    @SerializedName("currentTrack") val currentTrack: WsTrackState? = null,
    @SerializedName("deviceCount") val deviceCount: Int = 0,
    @SerializedName("isPlaying") val isPlaying: Boolean? = null
)

data class WsIncomingMessage(
    @SerializedName("type") val type: String,
    @SerializedName("deviceId") val deviceId: String? = null,
    @SerializedName("deviceName") val deviceName: String? = null,
    @SerializedName("clientDeviceId") val clientDeviceId: String? = null,
    @SerializedName("sessionId") val sessionId: String? = null,
    @SerializedName("role") val role: String? = null,
    @SerializedName("sessions") val sessions: List<WsSessionListItem>? = null,
    @SerializedName("devices") val devices: List<WsDeviceInfo>? = null,
    @SerializedName("currentTrack") val currentTrack: WsTrackState? = null,
    @SerializedName("currentTime") val currentTime: Double? = null,
    @SerializedName("isPlaying") val isPlaying: Boolean? = null,
    @SerializedName("queue") val queue: List<String>? = null,
    @SerializedName("repeatMode") val repeatMode: String? = null,
    @SerializedName("shuffleEnabled") val shuffleEnabled: Boolean? = null,
    @SerializedName("action") val action: String? = null,
    @SerializedName("payload") val payload: Any? = null,
    @SerializedName("fromDeviceId") val fromDeviceId: String? = null,
    @SerializedName("leaderId") val leaderId: String? = null,
    @SerializedName("timestamp") val timestamp: Long? = null,
    @SerializedName("seq") val seq: Long? = null,
    @SerializedName("serverTime") val serverTime: Long? = null,
    @SerializedName("playInstanceId") val playInstanceId: String? = null,
    @SerializedName("message") val message: String? = null
)
