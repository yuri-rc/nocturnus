package com.nocturnus.app.data.ws

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.WsDeviceInfo
import com.nocturnus.app.data.model.WsIncomingMessage
import com.nocturnus.app.data.model.WsPlaybackState
import com.nocturnus.app.data.model.WsSessionListItem
import com.nocturnus.app.data.model.WsTrackState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

class NocturnusWsClient(
    private val client: OkHttpClient = ApiClient.okHttp
) {
    private val gson = Gson()
    private var webSocket: WebSocket? = null
    private val coroutineScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private var isManualDisconnect = false
    private var hasManuallyLeft = false
    private var isConnecting = false
    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0

    private val backoffDelaysMs = listOf(3_000L, 6_000L, 12_000L)

    @Volatile
    private var serverTimeOffsetMs: Long = 0L

    @Volatile
    private var lastSeq: Long = 0L

    @Volatile
    var lastSessionActionWasStart: Boolean = false
        private set

    fun serverNowMs(): Long = System.currentTimeMillis() + serverTimeOffsetMs

    private val _wsEnabled = MutableStateFlow(false)
    val wsEnabled = _wsEnabled.asStateFlow()

    private val _isConnected = MutableStateFlow(false)
    val isConnected = _isConnected.asStateFlow()

    private val _deviceId = MutableStateFlow<String?>(null)
    val deviceId = _deviceId.asStateFlow()

    private val _deviceName = MutableStateFlow(ApiClient.deviceName)
    val deviceName = _deviceName.asStateFlow()

    private val _sessionId = MutableStateFlow<String?>(null)
    val sessionId = _sessionId.asStateFlow()

    private val _role = MutableStateFlow("player")
    val role = _role.asStateFlow()

    private val _sessions = MutableStateFlow<List<WsSessionListItem>>(emptyList())
    val sessions = _sessions.asStateFlow()

    private val _devices = MutableStateFlow<List<WsDeviceInfo>>(emptyList())
    val devices = _devices.asStateFlow()

    private val _incomingCommands = MutableSharedFlow<Pair<String, Any?>>(extraBufferCapacity = 64)
    val incomingCommands = _incomingCommands.asSharedFlow()

    private val _remotePlaybackState = MutableStateFlow<WsPlaybackState?>(null)
    val remotePlaybackState = _remotePlaybackState.asStateFlow()

    private val _playInstanceId = MutableStateFlow<String?>(null)
    val playInstanceId = _playInstanceId.asStateFlow()

    fun enableAndConnect() {
        _wsEnabled.value = true
        reconnectAttempt = 0
        connect()
    }

    fun disableAndDisconnect() {
        _wsEnabled.value = false
        reconnectAttempt = 0
        disconnect()
    }

    fun connect() {
        if (!_wsEnabled.value) return
        if (_isConnected.value || isConnecting) return
        isManualDisconnect = false
        isConnecting = true
        reconnectJob?.cancel()
        reconnectJob = null

        val url = ApiClient.wsUrl()
        val request = Request.Builder().url(url).build()

        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                isConnecting = false
                reconnectAttempt = 0
                _isConnected.value = true
                _deviceName.value = ApiClient.deviceName
                getSessions()
                if (!hasManuallyLeft && _sessionId.value == null) {
                    startSession(deviceName = _deviceName.value, role = _role.value)
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    handleMessage(text)
                } catch (e: Exception) {
                    e.printStackTrace()
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handleDisconnect()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                handleDisconnect()
            }
        })
    }

    private fun handleDisconnect() {
        isConnecting = false
        webSocket = null
        lastSeq = 0L
        lastSessionActionWasStart = false
        _isConnected.value = false
        _sessionId.value = null
        _devices.value = emptyList()
        if (!isManualDisconnect && _wsEnabled.value) {
            scheduleReconnect()
        }
    }

    private fun scheduleReconnect() {
        if (reconnectJob?.isActive == true) return
        if (reconnectAttempt >= backoffDelaysMs.size) {
            _wsEnabled.value = false
            reconnectAttempt = 0
            return
        }
        val delayMs = backoffDelaysMs[reconnectAttempt]
        reconnectAttempt++
        reconnectJob = coroutineScope.launch {
            delay(delayMs)
            if (!isManualDisconnect && _wsEnabled.value && !_isConnected.value && !isConnecting) {
                connect()
            }
        }
    }

    private fun handleMessage(text: String) {
        val msg = gson.fromJson(text, WsIncomingMessage::class.java) ?: return
        when (msg.type) {
            "INIT" -> {
                if (msg.serverTime != null) {
                    serverTimeOffsetMs = msg.serverTime - System.currentTimeMillis()
                }
                lastSeq = 0L
                _deviceId.value = msg.deviceId
                _sessionId.value = msg.sessionId
                if (msg.role != null) _role.value = msg.role
                if (!msg.deviceName.isNullOrBlank()) _deviceName.value = msg.deviceName
                getSessions()
            }
            "SESSION_LIST" -> {
                _sessions.value = msg.sessions ?: emptyList()
            }
            "DEVICE_LIST" -> {
                _devices.value = msg.devices ?: emptyList()
            }
            "STATE_SYNC" -> {
                lastSeq = msg.seq ?: 0L
                _playInstanceId.value = msg.playInstanceId
                _remotePlaybackState.value = WsPlaybackState(
                    currentTrack = msg.currentTrack,
                    currentTime = msg.currentTime ?: 0.0,
                    isPlaying = msg.isPlaying ?: false,
                    queue = msg.queue ?: emptyList(),
                    repeatMode = msg.repeatMode,
                    shuffleEnabled = msg.shuffleEnabled,
                    fromDeviceId = msg.fromDeviceId,
                    timestamp = msg.timestamp ?: serverNowMs(),
                    seq = msg.seq,
                    playInstanceId = msg.playInstanceId,
                    isSync = true
                )
            }
            "STATE_UPDATE" -> {
                if (msg.seq != null && msg.seq < lastSeq) {
                    return
                }
                if (msg.seq != null) {
                    lastSeq = msg.seq
                }
                _playInstanceId.value = msg.playInstanceId
                val prev = _remotePlaybackState.value
                _remotePlaybackState.value = WsPlaybackState(
                    currentTrack = msg.currentTrack,
                    currentTime = msg.currentTime ?: 0.0,
                    isPlaying = msg.isPlaying ?: false,
                    queue = msg.queue ?: emptyList(),
                    repeatMode = msg.repeatMode ?: prev?.repeatMode,
                    shuffleEnabled = msg.shuffleEnabled ?: prev?.shuffleEnabled,
                    fromDeviceId = msg.fromDeviceId,
                    timestamp = msg.timestamp ?: serverNowMs(),
                    seq = msg.seq,
                    playInstanceId = msg.playInstanceId,
                    isSync = false
                )
            }
            "QUEUE_UPDATE" -> {
                val updatedQueue = msg.queue ?: return
                val current = _remotePlaybackState.value
                _remotePlaybackState.value = current?.copy(queue = updatedQueue, isSync = false)
                    ?: WsPlaybackState(queue = updatedQueue)
            }
            "COMMAND" -> {
                if (!msg.playInstanceId.isNullOrBlank()) {
                    _playInstanceId.value = msg.playInstanceId
                }
                if (msg.fromDeviceId != null && msg.fromDeviceId == _deviceId.value) return
                msg.action?.let { act ->
                    _incomingCommands.tryEmit(Pair(act, msg.payload))
                }
            }
            "LEFT_SESSION" -> {
                lastSeq = 0L
                _sessionId.value = null
                _devices.value = emptyList()
                _remotePlaybackState.value = null
                _playInstanceId.value = null
            }
            "ROLE_UPDATED" -> {
                if (msg.role != null) _role.value = msg.role
            }
        }
    }

    fun getSessions() {
        val json = JsonObject().apply {
            addProperty("type", "GET_SESSIONS")
            addProperty("userId", ApiClient.userId)
        }
        send(json.toString())
    }

    fun startSession(
        deviceName: String = _deviceName.value,
        role: String = _role.value
    ) {
        hasManuallyLeft = false
        lastSessionActionWasStart = true
        val json = JsonObject().apply {
            addProperty("type", "START_SESSION")
            addProperty("role", role)
            addProperty("deviceName", deviceName)
            addProperty("userId", ApiClient.userId)
            addProperty("clientDeviceId", ApiClient.deviceId)
            addProperty("deviceType", "phone")
        }
        send(json.toString())
    }

    fun joinSession(
        sessionId: String,
        deviceName: String = _deviceName.value,
        role: String = _role.value
    ) {
        hasManuallyLeft = false
        lastSessionActionWasStart = false
        val json = JsonObject().apply {
            addProperty("type", "JOIN_SESSION")
            addProperty("sessionId", sessionId)
            addProperty("role", role)
            addProperty("deviceName", deviceName)
            addProperty("userId", ApiClient.userId)
            addProperty("clientDeviceId", ApiClient.deviceId)
            addProperty("deviceType", "phone")
        }
        send(json.toString())
    }

    fun leaveSession() {
        hasManuallyLeft = true
        lastSeq = 0L
        lastSessionActionWasStart = false
        val json = JsonObject().apply {
            addProperty("type", "LEAVE_SESSION")
        }
        send(json.toString())
        _sessionId.value = null
        _devices.value = emptyList()
        _remotePlaybackState.value = null
        getSessions()
    }

    fun setRole(newRole: String) {
        _role.value = newRole
        if (_sessionId.value != null) {
            val json = JsonObject().apply {
                addProperty("type", "SET_ROLE")
                addProperty("role", newRole)
            }
            send(json.toString())
        }
    }

    fun setDeviceName(newName: String) {
        val trimmed = newName.trim()
        if (trimmed.isEmpty()) return
        ApiClient.updateDeviceName(trimmed)
        _deviceName.value = trimmed
        if (_isConnected.value) {
            val json = JsonObject().apply {
                addProperty("type", "UPDATE_DEVICE_NAME")
                addProperty("deviceName", trimmed)
            }
            send(json.toString())
        }
    }

    fun sendCommand(action: String, payload: Any? = null) {
        if (_sessionId.value == null) return
        val json = JsonObject().apply {
            addProperty("type", "COMMAND")
            addProperty("action", action)
            addProperty("timestamp", System.currentTimeMillis())
            if (payload != null) {
                add("payload", gson.toJsonTree(payload))
            }
        }
        send(json.toString())
    }

    fun sendStateUpdate(
        currentTrack: WsTrackState?,
        currentTime: Double,
        isPlaying: Boolean,
        queue: List<String>,
        repeatMode: String? = null,
        shuffleEnabled: Boolean? = null,
    ) {
        if (_sessionId.value == null || _role.value != "player") return
        val json = JsonObject().apply {
            addProperty("type", "STATE_UPDATE")
            addProperty("timestamp", System.currentTimeMillis())
            if (currentTrack != null) {
                add("currentTrack", gson.toJsonTree(currentTrack))
            }
            addProperty("currentTime", currentTime)
            addProperty("isPlaying", isPlaying)
            add("queue", gson.toJsonTree(queue))
            if (repeatMode != null) {
                addProperty("repeatMode", repeatMode)
            }
            if (shuffleEnabled != null) {
                addProperty("shuffleEnabled", shuffleEnabled)
            }
        }
        send(json.toString())
    }

    private fun send(message: String) {
        webSocket?.send(message)
    }

    fun disconnect() {
        isManualDisconnect = true
        isConnecting = false
        reconnectJob?.cancel()
        reconnectJob = null
        webSocket?.close(1000, "App closed")
        webSocket = null
        _isConnected.value = false
        _sessionId.value = null
        _devices.value = emptyList()
    }
}
