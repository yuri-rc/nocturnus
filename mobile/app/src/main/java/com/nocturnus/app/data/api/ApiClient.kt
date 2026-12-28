package com.nocturnus.app.data.api

import android.content.Context
import android.content.SharedPreferences
import com.nocturnus.app.data.model.UserProfile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.Dispatcher
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.io.IOException
import java.net.URLEncoder
import java.util.UUID
import java.util.concurrent.TimeUnit

object ApiClient {
    private const val PREFS_NAME = "nocturnus_prefs"
    private const val KEY_BASE_URL = "base_url"
    private const val KEY_USER_ID = "user_id"
    private const val KEY_PROFILE_NAME = "profile_name"
    private const val KEY_PROFILE_COLOR = "profile_color"
    private const val KEY_DEVICE_ID = "device_id"
    private const val KEY_DEVICE_NAME = "device_name"
    private const val DEFAULT_DEVICE_NAME = "Nocturnus Android"

    const val DEFAULT_BASE_URL = "http://localhost:3000/"

    private var prefs: SharedPreferences? = null

    private val _activeProfile = MutableStateFlow<UserProfile?>(null)
    val activeProfile: StateFlow<UserProfile?> = _activeProfile.asStateFlow()

    private val _baseUrlFlow = MutableStateFlow(DEFAULT_BASE_URL)
    val baseUrlFlow: StateFlow<String> = _baseUrlFlow.asStateFlow()

    var baseUrl: String = DEFAULT_BASE_URL
        set(value) {
            val formatted = if (value.endsWith("/")) value else "$value/"
            field = formatted
            _baseUrlFlow.value = formatted
            prefs?.edit()?.putString(KEY_BASE_URL, formatted)?.apply()
            retrofitInstance = null
            apiServiceInstance = null
        }

    var userId: String = ""
        set(value) {
            field = value
            if (value.isNotBlank()) {
                prefs?.edit()?.putString(KEY_USER_ID, value)?.apply()
            } else {
                prefs?.edit()?.remove(KEY_USER_ID)?.apply()
            }
        }

    var deviceId: String = UUID.randomUUID().toString()
        private set

    var deviceName: String = DEFAULT_DEVICE_NAME
        private set

    fun init(context: Context) {
        val sharedPrefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs = sharedPrefs

        baseUrl = sharedPrefs.getString(KEY_BASE_URL, DEFAULT_BASE_URL) ?: DEFAULT_BASE_URL
        val savedUserId = sharedPrefs.getString(KEY_USER_ID, null)
        val savedProfileName = sharedPrefs.getString(KEY_PROFILE_NAME, null)
        val savedProfileColor = sharedPrefs.getString(KEY_PROFILE_COLOR, "#521A41") ?: "#521A41"

        if (!savedUserId.isNullOrBlank() && !savedProfileName.isNullOrBlank()) {
            userId = savedUserId
            _activeProfile.value = UserProfile(
                id = savedUserId,
                name = savedProfileName,
                color = savedProfileColor
            )
        } else {
            userId = ""
            _activeProfile.value = null
        }

        deviceName = sharedPrefs.getString(KEY_DEVICE_NAME, DEFAULT_DEVICE_NAME) ?: DEFAULT_DEVICE_NAME

        val savedDeviceId = sharedPrefs.getString(KEY_DEVICE_ID, null)
        if (savedDeviceId.isNullOrBlank()) {
            val newId = UUID.randomUUID().toString()
            sharedPrefs.edit().putString(KEY_DEVICE_ID, newId).apply()
            deviceId = newId
        } else {
            deviceId = savedDeviceId
        }
    }

    fun setActiveProfile(profile: UserProfile) {
        userId = profile.id
        prefs?.edit()
            ?.putString(KEY_USER_ID, profile.id)
            ?.putString(KEY_PROFILE_NAME, profile.name)
            ?.putString(KEY_PROFILE_COLOR, profile.color)
            ?.apply()
        _activeProfile.value = profile
    }

    fun clearActiveProfile() {
        userId = ""
        prefs?.edit()
            ?.remove(KEY_USER_ID)
            ?.remove(KEY_PROFILE_NAME)
            ?.remove(KEY_PROFILE_COLOR)
            ?.apply()
        _activeProfile.value = null
    }

    fun updateDeviceName(newName: String) {
        val trimmed = newName.trim()
        if (trimmed.isEmpty()) return
        deviceName = trimmed
        prefs?.edit()?.putString(KEY_DEVICE_NAME, trimmed)?.apply()
    }

    private var retrofitInstance: Retrofit? = null
    private var apiServiceInstance: NocturnusApiService? = null

    private val authInterceptor: Interceptor by lazy {
        Interceptor { chain ->
            val original = chain.request()
            val builder = original.newBuilder()
            if (original.header("X-Device-Id").isNullOrBlank()) {
                builder.header("X-Device-Id", deviceId)
            }
            if (original.header("X-User-Id").isNullOrBlank()) {
                val currentUserId = userId
                if (currentUserId.isNotBlank()) {
                    builder.header("X-User-Id", currentUserId)
                }
            }
            val response = chain.proceed(builder.build())
            if (response.code == 404 && original.header("X-User-Id").isNullOrBlank()) {
                val bodyPreview = try {
                    response.peekBody(1024).string()
                } catch (_: Exception) {
                    ""
                }
                if (bodyPreview.contains("USER_NOT_FOUND")) {
                    clearActiveProfile()
                }
            }
            response
        }
    }

    private val okHttpClient: OkHttpClient by lazy {
        val logging = HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
        }
        val dispatcher = Dispatcher().apply {
            maxRequests = 64
            maxRequestsPerHost = 12
        }

        OkHttpClient.Builder()
            .dispatcher(dispatcher)
            .addInterceptor(authInterceptor)
            .addInterceptor(logging)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    val okHttp: OkHttpClient
        get() = okHttpClient

    val downloadOkHttp: OkHttpClient by lazy {
        val dispatcher = Dispatcher().apply {
            maxRequests = 16
            maxRequestsPerHost = 8
        }
        okHttpClient.newBuilder()
            .apply {
                interceptors().clear()
                addInterceptor(authInterceptor)
            }
            .dispatcher(dispatcher)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    val extrasOkHttp: OkHttpClient by lazy {
        val dispatcher = Dispatcher().apply {
            maxRequests = 12
            maxRequestsPerHost = 6
        }
        okHttpClient.newBuilder()
            .apply {
                interceptors().clear()
                addInterceptor(authInterceptor)
            }
            .dispatcher(dispatcher)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(6, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.SECONDS)
            .build()
    }

    val probeOkHttp: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(2500, TimeUnit.MILLISECONDS)
            .readTimeout(2500, TimeUnit.MILLISECONDS)
            .writeTimeout(2500, TimeUnit.MILLISECONDS)
            .build()
    }

    val apiService: NocturnusApiService
        get() {
            if (apiServiceInstance == null) {
                val retrofit = Retrofit.Builder()
                    .baseUrl(baseUrl)
                    .client(okHttpClient)
                    .addConverterFactory(GsonConverterFactory.create())
                    .build()
                retrofitInstance = retrofit
                apiServiceInstance = retrofit.create(NocturnusApiService::class.java)
            }
            return apiServiceInstance!!
        }

    fun cleanBaseUrl(): String {
        return baseUrl.trimEnd('/')
    }

    fun normalizeBaseUrl(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val candidate = if (
            trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "http://$trimmed"
        }
        val parsed = candidate.toHttpUrlOrNull() ?: return null
        if (parsed.scheme !in listOf("http", "https") || parsed.host.isBlank()) {
            return null
        }
        val clean = parsed.toString().trimEnd('/')
        return "$clean/"
    }

    suspend fun testConnection(rawUrl: String): Result<String> = withContext(Dispatchers.IO) {
        val normalized = normalizeBaseUrl(rawUrl)
            ?: return@withContext Result.failure(IllegalArgumentException("Endereço inválido"))
        val healthEndpoint = "${normalized.trimEnd('/')}/health"
        try {
            val req = Request.Builder().url(healthEndpoint).get().build()
            probeOkHttp.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    Result.success(normalized)
                } else {
                    Result.failure(IOException("HTTP ${resp.code}"))
                }
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun healthUrl(): String {
        return "${cleanBaseUrl()}/health"
    }
    fun streamUrl(trackId: String): String {
        val base = cleanBaseUrl()
        val encUser = try { URLEncoder.encode(userId, "UTF-8") } catch (_: Exception) { userId }
        return "$base/api/tracks/$trackId/stream?userId=$encUser"
    }

    fun coverUrl(
        input: String? = null,
        trackId: String? = null,
        albumId: String? = null
    ): String {
        val base = cleanBaseUrl()
        if (!input.isNullOrBlank()) {
            if (input.startsWith("file://")) {
                return input
            }
            if (input.startsWith("http://localhost:3000") || input.startsWith("http://127.0.0.1:3000")) {
                return input.replace("http://localhost:3000", base).replace("http://127.0.0.1:3000", base)
            }
            if (input.startsWith("http://") || input.startsWith("https://")) {
                return input
            }
            if (input.startsWith("/api/covers/")) {
                return "$base$input"
            }
            if (input.startsWith("api/covers/")) {
                return "$base/$input"
            }
            if (input.startsWith("/covers/")) {
                return "$base$input"
            }
            if (input.startsWith("covers/")) {
                return "$base/$input"
            }
            val clean = input.trimStart('/')
            return "$base/covers/$clean"
        }
        if (!trackId.isNullOrBlank()) {
            val encoded = try { URLEncoder.encode(trackId, "UTF-8") } catch (_: Exception) { trackId }
            return "$base/covers/track/$encoded"
        }
        if (!albumId.isNullOrBlank()) {
            val encoded = try { URLEncoder.encode(albumId, "UTF-8") } catch (_: Exception) { albumId }
            return "$base/covers/album/$encoded"
        }
        return ""
    }

    fun wsUrl(): String {
        val base = cleanBaseUrl()
        val wsBase = if (base.startsWith("https://")) {
            base.replace("https://", "wss://")
        } else {
            base.replace("http://", "ws://")
        }
        return "$wsBase/ws"
    }
}
