package com.nocturnus.app.ui

import android.content.Context
import com.nocturnus.app.data.offline.OfflineDatabase
import com.nocturnus.app.data.offline.OfflineDownloadManager
import com.nocturnus.app.data.offline.OfflineOutboxManager
import com.nocturnus.app.data.offline.ServerReachabilityMonitor
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.sync.DataInvalidationBus
import com.nocturnus.app.data.ws.NocturnusWsClient
import com.nocturnus.app.player.PlaybackManager
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow

object AppDependencies {

    private val _offlineFeedbackEvents = MutableSharedFlow<String>(extraBufferCapacity = 16)
    val offlineFeedbackEvents = _offlineFeedbackEvents.asSharedFlow()

    fun emitOfflineFeedback(message: String) {
        _offlineFeedbackEvents.tryEmit(message)
    }

    @Volatile
    var isOfflineInitialized: Boolean = false
        private set

    lateinit var offlineDb: OfflineDatabase
        private set

    lateinit var reachabilityMonitor: ServerReachabilityMonitor
        private set

    lateinit var offlineDownloadManager: OfflineDownloadManager
        private set

    lateinit var outboxManager: OfflineOutboxManager
        private set

    @Synchronized
    fun initOffline(context: Context) {
        if (isOfflineInitialized) return
        val appContext = context.applicationContext
        offlineDb = OfflineDatabase(appContext)
        reachabilityMonitor = ServerReachabilityMonitor(appContext)
        offlineDownloadManager = OfflineDownloadManager(appContext, offlineDb)
        outboxManager = OfflineOutboxManager(offlineDb, reachabilityMonitor)
        reachabilityMonitor.onBecameReachable = {
            dataInvalidationBus.invalidateAll()
            outboxManager.flushIfOnline {
                dataInvalidationBus.invalidateAll()
            }
            offlineDownloadManager.backfillMissingArtistAssetsIfOnline()
        }
        isOfflineInitialized = true
        if (reachabilityMonitor.isServerReachable.value) {
            offlineDownloadManager.backfillMissingArtistAssetsIfOnline()
        }
    }

    val dataInvalidationBus: DataInvalidationBus by lazy { DataInvalidationBus() }
    val repository: NocturnusRepository by lazy { NocturnusRepository() }
    val wsClient: NocturnusWsClient by lazy { NocturnusWsClient() }

    fun playbackManager(context: Context): PlaybackManager =
        PlaybackManager.getInstance(context.applicationContext)
}
