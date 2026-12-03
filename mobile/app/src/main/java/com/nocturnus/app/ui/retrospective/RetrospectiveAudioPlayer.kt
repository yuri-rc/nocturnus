package com.nocturnus.app.ui.retrospective

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.SoundtrackItem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Pré-aquecedor leve na Home: carrega e faz seek da faixa de abertura antes do clique no banner,
 * permitindo que o som entre em 0ms ao abrir a Retrospectiva.
 */
object RetrospectiveAudioPrewarmer {
    private var prewarmedPlayer: ExoPlayer? = null
    private var prewarmedTrackId: String? = null
    private var prewarmedStartMs: Long = 0L
    private var isReady: Boolean = false

    fun warmUp(context: Context, item: SoundtrackItem?) {
        if (item == null || item.trackId.isBlank()) return
        if (prewarmedTrackId == item.trackId && prewarmedPlayer != null) return

        release()
        val appCtx = context.applicationContext
        val seekMs = (item.startSeconds * 1000.0).toLong().coerceAtLeast(0L)
        prewarmedTrackId = item.trackId
        prewarmedStartMs = seekMs
        isReady = false

        val player = ExoPlayer.Builder(appCtx).build().apply {
            repeatMode = Player.REPEAT_MODE_ONE
            volume = 0f
            playWhenReady = false
            addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (playbackState == Player.STATE_READY) {
                        isReady = true
                    }
                }
            })
            setMediaItem(MediaItem.fromUri(ApiClient.streamUrl(item.trackId)))
            prepare()
            if (seekMs > 0L) seekTo(seekMs)
        }
        prewarmedPlayer = player
    }

    fun adoptIfMatches(trackId: String?): Pair<ExoPlayer, Boolean>? {
        val p = prewarmedPlayer ?: return null
        if (trackId.isNullOrBlank() || prewarmedTrackId != trackId) {
            release()
            return null
        }
        val readyNow = isReady || p.playbackState == Player.STATE_READY
        prewarmedPlayer = null
        prewarmedTrackId = null
        prewarmedStartMs = 0L
        isReady = false
        return p to readyNow
    }

    fun release() {
        prewarmedPlayer?.release()
        prewarmedPlayer = null
        prewarmedTrackId = null
        prewarmedStartMs = 0L
        isReady = false
    }
}

/**
 * Motor Dual-Deck (A/B) efêmero e isolado para a Retrospectiva.
 * Pré-carrega a próxima faixa em standbyDeck e executa crossfade real apenas após STATE_READY.
 * Nunca interage com PlaybackManager, fila principal, WebSocket ou POST /api/plays.
 */
class RetrospectiveAudioPlayer(
    private val context: Context,
    initialTrackId: String? = null,
) {
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    private inner class DeckHolder(val player: ExoPlayer, initialReady: Boolean = false, initialId: String? = null) {
        var trackId: String? = initialId
        var targetStartMs: Long = 0L
        var isReady: Boolean = initialReady
        var fadeJob: Job? = null
        var onReady: (() -> Unit)? = null

        init {
            player.repeatMode = Player.REPEAT_MODE_ONE
            player.addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (playbackState == Player.STATE_READY && !isReady) {
                        isReady = true
                        val cb = onReady
                        onReady = null
                        cb?.invoke()
                    }
                }
            })
        }
    }

    private var activeDeck: DeckHolder = run {
        val adopted = RetrospectiveAudioPrewarmer.adoptIfMatches(initialTrackId)
        if (adopted != null) {
            DeckHolder(adopted.first, initialReady = adopted.second, initialId = initialTrackId)
        } else {
            DeckHolder(ExoPlayer.Builder(context).build())
        }
    }
    private var standbyDeck = DeckHolder(ExoPlayer.Builder(context).build())

    private var isMuted: Boolean = false
    private var isPausedByUser: Boolean = false

    private fun targetVol(): Float = if (isMuted) 0f else 0.9f

    fun preload(trackId: String?, startSeconds: Double) {
        if (trackId.isNullOrBlank()) return
        if (activeDeck.trackId == trackId || standbyDeck.trackId == trackId) return
        prepareDeck(standbyDeck, trackId, startSeconds)
    }

    fun isPreloadedReady(trackId: String?): Boolean {
        if (trackId.isNullOrBlank()) return false
        return (activeDeck.trackId == trackId && activeDeck.isReady) ||
            (standbyDeck.trackId == trackId && standbyDeck.isReady)
    }

    fun playOrCrossfade(
        trackId: String?,
        startSeconds: Double,
        fadeInMs: Long = 450L,
        fadeOutMs: Long = 350L,
    ) {
        if (trackId.isNullOrBlank()) {
            fadeOutAndPause(fadeOutMs)
            return
        }

        if (activeDeck.trackId == trackId) {
            if (!isPausedByUser && !activeDeck.player.isPlaying) {
                startWhenReady(activeDeck, fadeInMs)
            }
            return
        }

        val outgoing = activeDeck
        fadeOutDeck(outgoing, fadeOutMs)

        val incoming = standbyDeck
        standbyDeck = outgoing
        activeDeck = incoming

        if (incoming.trackId != trackId) {
            prepareDeck(incoming, trackId, startSeconds)
        }
        startWhenReady(incoming, fadeInMs)
    }

    fun fadeOutAndPause(durationMs: Long = 350L) {
        activeDeck.onReady = null
        fadeOutDeck(activeDeck, durationMs)
    }

    fun setPaused(paused: Boolean) {
        isPausedByUser = paused
        if (paused) {
            activeDeck.fadeJob?.cancel()
            activeDeck.player.pause()
        } else if (activeDeck.trackId != null) {
            if (activeDeck.isReady) {
                activeDeck.player.play()
                fadeDeckTo(activeDeck, targetVol(), 200L)
            } else {
                startWhenReady(activeDeck, 300L)
            }
        }
    }

    fun setMuted(muted: Boolean) {
        isMuted = muted
        activeDeck.fadeJob?.cancel()
        standbyDeck.fadeJob?.cancel()
        standbyDeck.player.volume = 0f
        activeDeck.player.volume = if (muted) 0f else 0.9f
    }

    private fun prepareDeck(deck: DeckHolder, trackId: String, startSeconds: Double) {
        val seekMs = (startSeconds * 1000.0).toLong().coerceAtLeast(0L)
        deck.fadeJob?.cancel()
        deck.onReady = null
        deck.isReady = false
        deck.trackId = trackId
        deck.targetStartMs = seekMs

        deck.player.stop()
        deck.player.clearMediaItems()
        deck.player.volume = 0f
        deck.player.playWhenReady = false
        deck.player.setMediaItem(MediaItem.fromUri(ApiClient.streamUrl(trackId)))
        deck.player.prepare()
        if (seekMs > 0L) {
            deck.player.seekTo(seekMs)
        }
    }

    private fun startWhenReady(deck: DeckHolder, fadeInMs: Long) {
        val trigger = {
            if (!isPausedByUser) {
                deck.player.volume = 0f
                deck.player.play()
                fadeDeckTo(deck, targetVol(), fadeInMs)
            }
        }
        if (deck.isReady) {
            trigger()
        } else {
            deck.onReady = trigger
        }
    }

    private fun fadeOutDeck(deck: DeckHolder, durationMs: Long) {
        deck.fadeJob?.cancel()
        val startVol = deck.player.volume
        if (startVol <= 0.01f || !deck.player.isPlaying) {
            deck.player.volume = 0f
            deck.player.pause()
            return
        }
        deck.fadeJob = scope.launch {
            val steps = 12
            val stepDelay = (durationMs / steps).coerceAtLeast(16L)
            for (i in 1..steps) {
                val t = i / steps.toFloat()
                deck.player.volume = (startVol * (1f - t)).coerceIn(0f, 1f)
                delay(stepDelay)
            }
            deck.player.volume = 0f
            deck.player.pause()
        }
    }

    private fun fadeDeckTo(deck: DeckHolder, target: Float, durationMs: Long) {
        deck.fadeJob?.cancel()
        val startVol = deck.player.volume
        deck.fadeJob = scope.launch {
            val steps = 16
            val stepDelay = (durationMs / steps).coerceAtLeast(16L)
            for (i in 1..steps) {
                val t = i / steps.toFloat()
                deck.player.volume = (startVol + (target - startVol) * t).coerceIn(0f, 1f)
                delay(stepDelay)
            }
            deck.player.volume = target.coerceIn(0f, 1f)
        }
    }

    fun release() {
        activeDeck.fadeJob?.cancel()
        standbyDeck.fadeJob?.cancel()
        scope.cancel()
        activeDeck.player.release()
        standbyDeck.player.release()
    }
}
