package com.nocturnus.app.ui

import android.content.Context
import com.nocturnus.app.data.repository.NocturnusRepository
import com.nocturnus.app.data.ws.NocturnusWsClient
import com.nocturnus.app.player.PlaybackManager

object AppDependencies {
    val repository: NocturnusRepository by lazy { NocturnusRepository() }
    val wsClient: NocturnusWsClient by lazy { NocturnusWsClient() }
    fun playbackManager(context: Context): PlaybackManager =
        PlaybackManager.getInstance(context.applicationContext)
}
