package com.nocturnus.app.data.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.nocturnus.app.data.api.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.util.concurrent.atomic.AtomicBoolean

class ServerReachabilityMonitor(context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val probeInFlight = AtomicBoolean(false)

    private val _isServerReachable = MutableStateFlow(hasAnyActiveNetwork())
    val isServerReachable: StateFlow<Boolean> = _isServerReachable.asStateFlow()

    private val _isOnMeteredCellular = MutableStateFlow(computeMeteredCellular())
    val isOnMeteredCellular: StateFlow<Boolean> = _isOnMeteredCellular.asStateFlow()

    private val _lastCheckedAtMs = MutableStateFlow(0L)
    val lastCheckedAtMs: StateFlow<Long> = _lastCheckedAtMs.asStateFlow()

    @Volatile
    var onBecameReachable: (() -> Unit)? = null

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            updateNetworkType()
            scope.launch { checkNow(force = false) }
        }

        override fun onLost(network: Network) {
            updateNetworkType()
            if (!hasAnyActiveNetwork()) {
                setReachable(false)
            } else {
                scope.launch { checkNow(force = false) }
            }
        }

        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
            updateNetworkType()
            scope.launch { checkNow(force = false) }
        }
    }

    init {
        try {
            connectivityManager.registerDefaultNetworkCallback(networkCallback)
        } catch (_: Exception) {
        }
        scope.launch {
            checkNow(force = true)
        }
    }

    private fun hasAnyActiveNetwork(): Boolean {
        return try {
            val active = connectivityManager.activeNetwork ?: return false
            val caps = connectivityManager.getNetworkCapabilities(active) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Exception) {
            false
        }
    }

    private fun computeMeteredCellular(): Boolean {
        return try {
            val active = connectivityManager.activeNetwork ?: return false
            val caps = connectivityManager.getNetworkCapabilities(active) ?: return false
            val isMetered = connectivityManager.isActiveNetworkMetered
            val hasCellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
            val hasWifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            // Tailscale VPN over 4G may mask transport or report VPN + metered
            hasCellular || (isMetered && !hasWifi)
        } catch (_: Exception) {
            false
        }
    }

    private fun updateNetworkType() {
        _isOnMeteredCellular.value = computeMeteredCellular()
    }

    private fun setReachable(reachable: Boolean) {
        val prev = _isServerReachable.value
        _isServerReachable.value = reachable
        if (!prev && reachable) {
            onBecameReachable?.invoke()
        }
    }

    suspend fun checkNow(force: Boolean = false): Boolean = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        if (!force && (now - _lastCheckedAtMs.value) < 3_000L) {
            return@withContext _isServerReachable.value
        }
        if (!probeInFlight.compareAndSet(false, true)) {
            return@withContext _isServerReachable.value
        }
        try {
            updateNetworkType()
            if (!hasAnyActiveNetwork()) {
                _lastCheckedAtMs.value = System.currentTimeMillis()
                setReachable(false)
                return@withContext false
            }

            val req = Request.Builder()
                .url(ApiClient.healthUrl())
                .get()
                .build()

            val ok = try {
                ApiClient.probeOkHttp.newCall(req).execute().use { resp ->
                    resp.isSuccessful
                }
            } catch (_: Exception) {
                false
            }

            _lastCheckedAtMs.value = System.currentTimeMillis()
            setReachable(ok)
            ok
        } finally {
            probeInFlight.set(false)
        }
    }

    fun reportNetworkFailure() {
        setReachable(false)
    }

    fun reportNetworkSuccess() {
        _lastCheckedAtMs.value = System.currentTimeMillis()
        setReachable(true)
    }
}
