package com.nocturnus.app.ui.retrospective

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.RetrospectivePayload
import com.nocturnus.app.data.model.SoundtrackItem
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tan

private val EASE_POSTER_SNAP = CubicBezierEasing(0.16f, 1.0f, 0.3f, 1.0f)
private val EASE_WIPE_SHARP = CubicBezierEasing(0.76f, 0.0f, 0.24f, 1.0f)

private data class SlideSpec(
    val id: String,
    val durationMs: Long,
    val palette: EditorialPalette,
    val transitionToNext: SlideTransitionType,
    val autoAdvance: Boolean = true,
)

private fun buildSlideSpecs(isAnnual: Boolean, hasSprint: Boolean): List<SlideSpec> {
    if (!isAnnual) {
        return listOf(
            SlideSpec("M-01", 6500L, RetroPalettes.POSTER_CREME, SlideTransitionType.T3_VERTICAL_SLATS),
            SlideSpec("M-02", 8500L, RetroPalettes.OBSIDIAN_KINETIC, SlideTransitionType.T1_DIAGONAL_WIPE),
            SlideSpec("M-03", 7500L, RetroPalettes.ACID_VOLT, SlideTransitionType.T4_SCALE_PORTAL),
            SlideSpec("M-04", 7500L, RetroPalettes.ELECTRIC_BLUE, SlideTransitionType.T1_DIAGONAL_WIPE),
            SlideSpec("M-05", 7500L, RetroPalettes.ULTRAVIOLET_NOCTURNE, SlideTransitionType.T2_IRIS_VINYL),
            SlideSpec("M-06", 600L, RetroPalettes.OBSIDIAN_KINETIC, SlideTransitionType.NONE, autoAdvance = false),
        )
    }
    return listOf(
        SlideSpec("A-01", 7000L, RetroPalettes.POSTER_CREME, SlideTransitionType.T3_VERTICAL_SLATS),
        SlideSpec("A-02", 9000L, RetroPalettes.OBSIDIAN_KINETIC, SlideTransitionType.T1_DIAGONAL_WIPE),
        SlideSpec("A-03", 8000L, RetroPalettes.ACID_VOLT, SlideTransitionType.T3_VERTICAL_SLATS),
        SlideSpec("A-04", 8000L, RetroPalettes.ULTRAVIOLET_NOCTURNE, SlideTransitionType.T4_SCALE_PORTAL),
        SlideSpec("A-05", if (hasSprint) 11500L else 7500L, RetroPalettes.OBSIDIAN_KINETIC, SlideTransitionType.T1_DIAGONAL_WIPE),
        SlideSpec("A-06", 7500L, RetroPalettes.POSTER_CREME, SlideTransitionType.T2_IRIS_VINYL),
        SlideSpec("A-07", 8000L, RetroPalettes.ELECTRIC_BLUE, SlideTransitionType.T3_VERTICAL_SLATS),
        SlideSpec("A-08", 8500L, RetroPalettes.VERMILION_CLUB, SlideTransitionType.T4_SCALE_PORTAL),
        SlideSpec("A-09", 8500L, RetroPalettes.ULTRAVIOLET_NOCTURNE, SlideTransitionType.T2_IRIS_VINYL),
        SlideSpec("A-10", 600L, RetroPalettes.OBSIDIAN_KINETIC, SlideTransitionType.NONE, autoAdvance = false),
    )
}

@Composable
fun RetrospectiveStoriesOverlay(
    payload: RetrospectivePayload,
    playbackManager: PlaybackManager,
    onFeedback: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repository = AppDependencies.repository
    val isAnnual = payload.periodType == "annual"
    val specs = remember(isAnnual, payload.artistSprint.size) {
        buildSlideSpecs(isAnnual, payload.artistSprint.isNotEmpty())
    }
    val totalSlides = specs.size
    val lastSlideIndex = totalSlides - 1

    var slideIndex by remember { mutableIntStateOf(0) }
    var outgoingIndex by remember { mutableIntStateOf(-1) }
    var activeTransition by remember { mutableStateOf(SlideTransitionType.NONE) }
    val transitionProgress = remember { Animatable(1f) }

    var elapsedSlideMs by remember { mutableLongStateOf(0L) }
    var isPaused by remember { mutableStateOf(false) }
    var isMuted by remember { mutableStateOf(false) }

    var selectedPosterThemeIdx by remember { mutableIntStateOf(0) }
    var inspectedSprintMonthIdx by remember { mutableIntStateOf(-1) }
    var focusedPostalIdx by remember { mutableIntStateOf(-1) }
    var previewTrack by remember { mutableStateOf<SoundtrackItem?>(null) }

    var showShareDialog by remember { mutableStateOf(false) }
    var isExporting by remember { mutableStateOf(false) }
    var isSavingPlaylist by remember { mutableStateOf(false) }
    var playlistSaved by remember { mutableStateOf(false) }

    val initialIntroId = remember(payload) {
        val firstId = if (isAnnual) "A-01" else "M-01"
        (payload.soundtrack.chapters[firstId] ?: payload.soundtrack.intro ?: payload.soundtrack.topTrack)?.trackId
    }
    val audioPlayer = remember { RetrospectiveAudioPlayer(context.applicationContext, initialTrackId = initialIntroId) }

    BackHandler(onBack = onDismiss)

    LaunchedEffect(Unit) {
        playbackManager.pauseLocalOnly()
    }

    DisposableEffect(Unit) {
        onDispose { audioPlayer.release() }
    }

    val currentSpec = specs[slideIndex]
    val dropMs = if (currentSpec.id == "A-02") 2800L else 2400L
    var dropLatched by remember(slideIndex) { mutableStateOf(false) }
    val slide2DropTrack = payload.soundtrack.chapters[currentSpec.id] ?: payload.soundtrack.topTrack
    val topTrackId = slide2DropTrack?.trackId
    if (slideIndex == 1 && !dropLatched) {
        val readyOrTimeout = audioPlayer.isPreloadedReady(topTrackId) || elapsedSlideMs >= dropMs + 1500L
        if (elapsedSlideMs >= dropMs && readyOrTimeout) {
            dropLatched = true
        }
    }
    val buildupRevealed = if (slideIndex == 1) dropLatched else true

    fun chapterTrackFor(idx: Int): SoundtrackItem? {
        if (idx !in specs.indices) return null
        val id = specs[idx].id
        val st = payload.soundtrack
        val fromMap = st.chapters[id]
        if (fromMap != null) return fromMap
        return if (!isAnnual) {
            when (idx) {
                0 -> st.intro ?: st.topTrack
                1 -> st.topTrack
                2 -> st.topTrack ?: st.intro
                3, 4 -> st.topArtist ?: st.topTrack
                else -> st.summary ?: st.topTrack
            }
        } else {
            when (idx) {
                0 -> st.intro ?: st.topTrack
                1 -> st.topTrack
                2 -> st.topTrack ?: st.intro
                3 -> st.topAlbum ?: st.topTrack
                4, 5, 6, 7, 8 -> st.topArtist ?: st.topTrack
                else -> st.summary ?: st.topTrack
            }
        }
    }

    // Trilha sonora sincronizada ao slide, ao drop e ao preview interativo
    val desiredSoundtrack: SoundtrackItem? = remember(isAnnual, slideIndex, buildupRevealed, previewTrack, payload) {
        if (previewTrack != null) return@remember previewTrack
        if (slideIndex == 1 && !buildupRevealed) return@remember null
        chapterTrackFor(slideIndex)
    }

    // Lookahead determinístico do próximo capítulo
    val nextPreloadSoundtrack: SoundtrackItem? = remember(isAnnual, slideIndex, buildupRevealed, payload) {
        if (slideIndex == 1 && !buildupRevealed) {
            chapterTrackFor(1)
        } else {
            chapterTrackFor(slideIndex + 1)
        }
    }

    LaunchedEffect(desiredSoundtrack) {
        if (desiredSoundtrack == null) {
            audioPlayer.fadeOutAndPause(350L)
        } else {
            val fadeIn = when {
                previewTrack != null -> 300L
                slideIndex == 1 && buildupRevealed -> 180L
                slideIndex == 0 -> 180L
                else -> 400L
            }
            audioPlayer.playOrCrossfade(desiredSoundtrack.trackId, desiredSoundtrack.startSeconds, fadeInMs = fadeIn, fadeOutMs = 350L)
        }
    }

    LaunchedEffect(nextPreloadSoundtrack) {
        if (nextPreloadSoundtrack != null) {
            audioPlayer.preload(nextPreloadSoundtrack.trackId, nextPreloadSoundtrack.startSeconds)
        }
    }

    LaunchedEffect(isPaused) { audioPlayer.setPaused(isPaused) }
    LaunchedEffect(isMuted) { audioPlayer.setMuted(isMuted) }

    fun navigateTo(target: Int, type: SlideTransitionType) {
        if (target < 0 || target >= totalSlides || target == slideIndex) return
        val prev = slideIndex
        outgoingIndex = prev
        slideIndex = target
        activeTransition = type
        elapsedSlideMs = 0L
        inspectedSprintMonthIdx = -1
        focusedPostalIdx = -1
        previewTrack = null
        scope.launch {
            val dur = when (type) {
                SlideTransitionType.T1_REVERSE_WIPE -> 280
                SlideTransitionType.T2_IRIS_VINYL -> 500
                SlideTransitionType.T3_VERTICAL_SLATS -> 460
                SlideTransitionType.T4_SCALE_PORTAL -> 440
                else -> 450
            }
            val easing = when (type) {
                SlideTransitionType.T2_IRIS_VINYL, SlideTransitionType.T4_SCALE_PORTAL -> EASE_POSTER_SNAP
                else -> EASE_WIPE_SHARP
            }
            transitionProgress.snapTo(0f)
            transitionProgress.animateTo(1f, animationSpec = tween(durationMillis = dur, easing = easing))
            outgoingIndex = -1
            activeTransition = SlideTransitionType.NONE
        }
    }

    // Relógio mestre único por slide (pausável por long-press >= 180ms)
    LaunchedEffect(slideIndex, isPaused) {
        var lastNanos = 0L
        while (isActive) {
            withFrameNanos { now ->
                if (!isPaused && lastNanos != 0L) {
                    val dtMs = ((now - lastNanos) / 1_000_000L).coerceIn(0L, 50L)
                    elapsedSlideMs += dtMs
                }
                lastNanos = now
            }
            val spec = specs[slideIndex]
            if (spec.autoAdvance && elapsedSlideMs >= spec.durationMs && slideIndex < lastSlideIndex) {
                navigateTo(slideIndex + 1, spec.transitionToNext)
                break
            }
        }
    }

    val activePalette = if (slideIndex == 1 && buildupRevealed) {
        RetroPalettes.VERMILION_CLUB
    } else {
        currentSpec.palette
    }

    val hudAlpha by animateFloatAsState(
        targetValue = if (isPaused) 0.18f else 1f,
        animationSpec = tween(durationMillis = if (isPaused) 150 else 120),
        label = "hud_alpha",
    )

    val progress = if (currentSpec.autoAdvance) {
        (elapsedSlideMs.toFloat() / currentSpec.durationMs.toFloat()).coerceIn(0f, 1f)
    } else {
        (elapsedSlideMs.toFloat() / 600f).coerceIn(0f, 1f)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF09090B))
            .pointerInput(slideIndex, totalSlides) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val downTime = System.currentTimeMillis()
                    var heldLong = false
                    val holdJob = scope.launch {
                        delay(180L)
                        heldLong = true
                        isPaused = true
                    }
                    val up = waitForUpOrCancellation()
                    holdJob.cancel()
                    if (heldLong) {
                        isPaused = false
                    } else if (up != null && (System.currentTimeMillis() - downTime) < 180L) {
                        if (down.position.x < size.width * 0.33f) {
                            if (slideIndex > 0) {
                                navigateTo(slideIndex - 1, SlideTransitionType.T1_REVERSE_WIPE)
                            } else {
                                elapsedSlideMs = 0L
                            }
                        } else if (slideIndex < lastSlideIndex) {
                            navigateTo(slideIndex + 1, specs[slideIndex].transitionToNext)
                        }
                    }
                }
            },
    ) {
        // Camada Outgoing (durante transição)
        if (outgoingIndex in specs.indices && activeTransition != SlideTransitionType.NONE) {
            val outSpec = specs[outgoingIndex]
            val pOut = transitionProgress.value
            val outMod = when (activeTransition) {
                SlideTransitionType.T4_SCALE_PORTAL -> Modifier.graphicsLayer {
                    val s = 1f + 0.22f * pOut
                    scaleX = s
                    scaleY = s
                    alpha = (1f - pOut).coerceIn(0f, 1f)
                }
                else -> Modifier
            }
            Box(modifier = Modifier.fillMaxSize().then(outMod)) {
                SlideStageContent(
                    spec = outSpec,
                    payload = payload,
                    elapsedMs = outSpec.durationMs,
                    dropRevealed = true,
                    activePreviewTrackId = null,
                    onPreviewTrack = {},
                    selectedPosterThemeIdx = selectedPosterThemeIdx,
                    onSelectPosterTheme = {},
                    inspectedSprintMonthIdx = -1,
                    onInspectSprintMonth = {},
                    focusedPostalIdx = -1,
                    onFocusPostal = {},
                    isExporting = isExporting,
                    isSavingPlaylist = isSavingPlaylist,
                    playlistSaved = playlistSaved,
                    onShareInstagram = {},
                    onSaveGallery = {},
                    onSavePlaylist = {},
                )
            }
        }

        // Camada Incoming (ativa, com clipPath/transform da transição)
        val pIn = transitionProgress.value
        val inMod = when (activeTransition) {
            SlideTransitionType.T1_DIAGONAL_WIPE -> Modifier.drawWithContent {
                val slideProg = ((pIn - 0.15f) / 0.85f).coerceIn(0f, 1f)
                val w = size.width
                val h = size.height
                val skew = h * tan(12.0 * PI / 180.0).toFloat()
                val leftX = w - (w + skew) * slideProg
                val clip = Path().apply {
                    moveTo(leftX, 0f)
                    lineTo(w + skew, 0f)
                    lineTo(w + skew, h)
                    lineTo(leftX - skew, h)
                    close()
                }
                clipPath(clip) { this@drawWithContent.drawContent() }
                // Faixa de varredura accentPop à frente
                val bandX = w - (w + skew * 1.4f) * pIn
                val bandW = w * 0.24f
                val band = Path().apply {
                    moveTo(bandX, 0f)
                    lineTo(bandX + bandW, 0f)
                    lineTo(bandX + bandW - skew, h)
                    lineTo(bandX - skew, h)
                    close()
                }
                drawPath(band, color = currentSpec.palette.accentPop)
            }
            SlideTransitionType.T1_REVERSE_WIPE -> Modifier.drawWithContent {
                val slideProg = ((pIn - 0.15f) / 0.85f).coerceIn(0f, 1f)
                val w = size.width
                val h = size.height
                val skew = h * tan(12.0 * PI / 180.0).toFloat()
                val rightX = (w + skew) * slideProg
                val clip = Path().apply {
                    moveTo(-skew, 0f)
                    lineTo(rightX, 0f)
                    lineTo(rightX - skew, h)
                    lineTo(-skew, h)
                    close()
                }
                clipPath(clip) { this@drawWithContent.drawContent() }
            }
            SlideTransitionType.T2_IRIS_VINYL -> Modifier.drawWithContent {
                val cx = size.width * 0.5f
                val cy = size.height * 0.42f
                val maxR = max(size.width, size.height) * 1.35f
                val r = maxR * pIn
                val circle = Path().apply {
                    addOval(Rect(cx - r, cy - r, cx + r, cy + r))
                }
                clipPath(circle) { this@drawWithContent.drawContent() }
                if (pIn in 0.01f..0.98f) {
                    drawCircle(
                        color = currentSpec.palette.inkPrimary,
                        radius = r,
                        center = Offset(cx, cy),
                        style = Stroke(width = 6.dp.toPx()),
                    )
                }
            }
            SlideTransitionType.T3_VERTICAL_SLATS -> Modifier.drawWithContent {
                val w = size.width
                val h = size.height
                val slatW = w / 4f
                for (i in 0 until 4) {
                    val delayFrac = i * 0.10f
                    val localP = ((pIn - delayFrac) / (1f - 0.30f)).coerceIn(0f, 1f)
                    val topY = h * (1f - localP)
                    val slatClip = Path().apply {
                        addRect(Rect(i * slatW, topY, (i + 1) * slatW, h))
                    }
                    clipPath(slatClip) { this@drawWithContent.drawContent() }
                }
            }
            SlideTransitionType.T4_SCALE_PORTAL -> Modifier.graphicsLayer {
                val s = 0.86f + 0.14f * pIn
                scaleX = s
                scaleY = s
                alpha = pIn.coerceIn(0f, 1f)
            }
            SlideTransitionType.NONE -> Modifier
        }

        Box(modifier = Modifier.fillMaxSize().then(inMod)) {
            SlideStageContent(
                spec = currentSpec,
                payload = payload,
                elapsedMs = elapsedSlideMs,
                dropRevealed = buildupRevealed,
                activePreviewTrackId = desiredSoundtrack?.trackId,
                onPreviewTrack = { previewTrack = it },
                selectedPosterThemeIdx = selectedPosterThemeIdx,
                onSelectPosterTheme = { selectedPosterThemeIdx = it },
                inspectedSprintMonthIdx = inspectedSprintMonthIdx,
                onInspectSprintMonth = { inspectedSprintMonthIdx = it },
                focusedPostalIdx = focusedPostalIdx,
                onFocusPostal = { idx -> focusedPostalIdx = if (focusedPostalIdx == idx) -1 else idx },
                isExporting = isExporting,
                isSavingPlaylist = isSavingPlaylist,
                playlistSaved = playlistSaved,
                onShareInstagram = { showShareDialog = true },
                onSaveGallery = {
                    if (!isExporting) {
                        isExporting = true
                        scope.launch {
                            val theme = POSTER_THEME_OPTIONS[selectedPosterThemeIdx]
                            val ok = RetrospectiveShareExporter.savePngToGallery(context, payload, theme)
                            isExporting = false
                            onFeedback(if (ok) "Imagem salva na galeria" else "Erro ao salvar imagem")
                        }
                    }
                },
                onSavePlaylist = {
                    if (!isSavingPlaylist && !playlistSaved && payload.topPlaylistTrackIds.isNotEmpty()) {
                        isSavingPlaylist = true
                        scope.launch {
                            val created = repository.createPlaylist(
                                name = "Retrospectiva ${payload.periodLabel}",
                                description = "Suas faixas mais ouvidas em ${payload.periodLabel}",
                            )
                            if (created != null) {
                                for (id in payload.topPlaylistTrackIds) {
                                    repository.addTrackToPlaylist(created.id, id)
                                }
                                playlistSaved = true
                                onFeedback("Playlist salva na Biblioteca")
                            } else {
                                onFeedback("Não foi possível salvar a playlist")
                            }
                            isSavingPlaylist = false
                        }
                    }
                },
            )
        }

        // HUD Superior Adaptativo (DARK_INK em POSTER_CREME e ACID_VOLT)
        val isDarkInk = activePalette.hudMode == HudMode.DARK_INK
        val barInactive = if (isDarkInk) Color(0xFF111111).copy(alpha = 0.20f) else Color.White.copy(alpha = 0.24f)
        val barActive = if (isDarkInk) Color(0xFF111111) else Color.White
        val btnBg = if (isDarkInk) Color(0xFF111111).copy(alpha = 0.08f) else Color.Black.copy(alpha = 0.28f)
        val btnBorder = if (isDarkInk) Color(0xFF111111).copy(alpha = 0.20f) else Color.White.copy(alpha = 0.22f)
        val btnIcon = if (isDarkInk) Color(0xFF111111) else Color.White

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp)
                .alpha(hudAlpha),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                for (i in 0 until totalSlides) {
                    val fill = when {
                        i < slideIndex -> 1f
                        i == slideIndex -> progress
                        else -> 0f
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(barInactive),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(fill)
                                .fillMaxHeight()
                                .background(barActive),
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(btnBg)
                            .border(1.dp, btnBorder, CircleShape)
                            .clickable { isMuted = !isMuted },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(
                                if (isMuted) NocturnusIcons.SpeakerSlashBold else NocturnusIcons.SpeakerHighBold,
                            ),
                            contentDescription = if (isMuted) "Ativar som" else "Silenciar",
                            tint = btnIcon,
                            modifier = Modifier.size(17.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(btnBg)
                            .border(1.dp, btnBorder, CircleShape)
                            .clickable(onClick = onDismiss),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.XBold),
                            contentDescription = "Fechar",
                            tint = btnIcon,
                            modifier = Modifier.size(17.dp),
                        )
                    }
                }
            }
        }
    }

    if (showShareDialog) {
        val selectedTheme = POSTER_THEME_OPTIONS[selectedPosterThemeIdx]
        AlertDialog(
            onDismissRequest = { if (!isExporting) showShareDialog = false },
            containerColor = SurfaceElevated,
            titleContentColor = TextPrimary,
            textContentColor = TextSecondary,
            title = {
                Text("Compartilhar no Instagram", style = NocturnusTypography.titleLarge)
            },
            text = {
                Text(
                    if (isExporting) "Preparando seu Story..." else "Escolha o formato para enviar ao Instagram Stories:",
                    style = NocturnusTypography.bodyMedium,
                )
            },
            confirmButton = {
                Button(
                    enabled = !isExporting,
                    onClick = {
                        isExporting = true
                        scope.launch {
                            val mp4 = RetrospectiveShareExporter.generateSummaryMp4(context, payload, selectedTheme)
                            if (mp4 != null) {
                                isExporting = false
                                showShareDialog = false
                                RetrospectiveShareExporter.shareToInstagramStory(context, mp4, "video/mp4")
                            } else {
                                val png = RetrospectiveShareExporter.generateSummaryPng(context, payload, selectedTheme)
                                isExporting = false
                                showShareDialog = false
                                onFeedback("Vídeo indisponível offline; enviando imagem PNG")
                                RetrospectiveShareExporter.shareToInstagramStory(context, png, "image/png")
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandPink, contentColor = BackgroundBase),
                ) {
                    Text("Vídeo com música")
                }
            },
            dismissButton = {
                TextButton(
                    enabled = !isExporting,
                    onClick = {
                        isExporting = true
                        scope.launch {
                            val png = RetrospectiveShareExporter.generateSummaryPng(context, payload, selectedTheme)
                            isExporting = false
                            showShareDialog = false
                            RetrospectiveShareExporter.shareToInstagramStory(context, png, "image/png")
                        }
                    },
                ) {
                    Text("Imagem (PNG 9:16)", color = TextPrimary)
                }
            },
        )
    }
}

// =========================================================================
// DISPATCHER DE SLIDES (M-01..M-06 & A-01..A-10)
// =========================================================================

@Composable
private fun SlideStageContent(
    spec: SlideSpec,
    payload: RetrospectivePayload,
    elapsedMs: Long,
    dropRevealed: Boolean,
    activePreviewTrackId: String?,
    onPreviewTrack: (SoundtrackItem) -> Unit,
    selectedPosterThemeIdx: Int,
    onSelectPosterTheme: (Int) -> Unit,
    inspectedSprintMonthIdx: Int,
    onInspectSprintMonth: (Int) -> Unit,
    focusedPostalIdx: Int,
    onFocusPostal: (Int) -> Unit,
    isExporting: Boolean,
    isSavingPlaylist: Boolean,
    playlistSaved: Boolean,
    onShareInstagram: () -> Unit,
    onSaveGallery: () -> Unit,
    onSavePlaylist: () -> Unit,
) {
    when (spec.id) {
        "M-01" -> SlideM01Tempo(payload, elapsedMs)
        "A-01" -> SlideA01Tempo(payload, elapsedMs)
        "M-02", "A-02" -> Slide02TopTrackSuspense(payload, elapsedMs, dropRevealed = dropRevealed, isAnnual = spec.id == "A-02")
        "M-03", "A-03" -> Slide03TopTracksLadder(payload, elapsedMs, isAnnual = spec.id == "A-03", activePreviewTrackId = activePreviewTrackId, onPreviewTrack = onPreviewTrack)
        "M-04" -> SlideM04TopArtists(payload, elapsedMs, activePreviewTrackId = activePreviewTrackId, onPreviewTrack = onPreviewTrack)
        "A-04" -> SlideA04TopAlbums(payload, elapsedMs, activePreviewTrackId = activePreviewTrackId, onPreviewTrack = onPreviewTrack)
        "M-05" -> SlideM05Rhythm(payload, elapsedMs)
        "A-05" -> {
            if (payload.artistSprint.isNotEmpty()) {
                SlideA05ArtistSprint(payload, elapsedMs, inspectedSprintMonthIdx, onInspectSprintMonth, activePreviewTrackId = activePreviewTrackId, onPreviewTrack = onPreviewTrack)
            } else {
                SlideM04TopArtists(payload, elapsedMs, palette = RetroPalettes.OBSIDIAN_KINETIC, activePreviewTrackId = activePreviewTrackId, onPreviewTrack = onPreviewTrack)
            }
        }
        "A-06" -> SlideA06ListeningAge(payload, elapsedMs)
        "A-07" -> SlideA07RhythmTicket(payload, elapsedMs, onPreviewTrack = onPreviewTrack)
        "A-08" -> SlideA08HonorableMentions(payload, elapsedMs, focusedPostalIdx, onFocusPostal, onPreviewTrack = onPreviewTrack)
        "A-09" -> SlideA09ArchetypeCard(payload, elapsedMs)
        "M-06", "A-10" -> SlideFinalPoster(
            payload = payload,
            isAnnual = spec.id == "A-10",
            selectedThemeIdx = selectedPosterThemeIdx,
            onSelectTheme = onSelectPosterTheme,
            isExporting = isExporting,
            isSavingPlaylist = isSavingPlaylist,
            playlistSaved = playlistSaved,
            onShareInstagram = onShareInstagram,
            onSaveGallery = onSaveGallery,
            onSavePlaylist = onSavePlaylist,
        )
    }
}

// =========================================================================
// SLIDE M-01 — TEMPO TOTAL DO MÊS (POSTER_CREME)
// =========================================================================

@Composable
private fun SlideM01Tempo(payload: RetrospectivePayload, elapsedMs: Long) {
    val p = RetroPalettes.POSTER_CREME
    val roll = ((elapsedMs - 250L).coerceAtLeast(0L) / 1150f).coerceIn(0f, 1f)
    val easedRoll = 1f - (1f - roll).pow(3)
    val displayMinutes = (payload.totals.totalMinutes * easedRoll).toInt()
    var unitMode by remember { mutableIntStateOf(0) }
    val eqDays = payload.totals.totalHours / 24.0
    val eqText = when (unitMode % 3) {
        1 -> "SÃO ${formatDecimalPt(payload.totals.totalHours)} HORAS DIRETO NO SEU MUNDO"
        2 -> "${formatIntPt(payload.totals.totalSeconds.toInt())} SEGUNDOS NO FONE SEM PARAR"
        else -> if (eqDays >= 1.0) {
            "ISSO DÁ ${formatDecimalPt(eqDays)} DIAS SEGUIDOS SEM TIRAR O FONE"
        } else {
            "SÃO ${formatDecimalPt(payload.totals.totalHours)} HORAS DIRETO NO SEU MUNDO"
        }
    }
    val breathe = 1f + 0.025f * sin((elapsedMs / 1000f) * 2.4f)

    val ruleFraction = (elapsedMs / 450f).coerceIn(0f, 1f)
    val badgeScale by animateFloatAsState(
        targetValue = if (elapsedMs >= 1450L) 1f else 1.35f,
        animationSpec = spring(dampingRatio = 0.66f, stiffness = 380f),
        label = "m01_badge",
    )
    val badgeAlpha = if (elapsedMs >= 1450L) 1f else 0f
    val footerOffset by animateDpAsState(
        targetValue = if (elapsedMs >= 1850L) 0.dp else 24.dp,
        animationSpec = tween(380, easing = EASE_POSTER_SNAP),
        label = "m01_footer",
    )
    val footerAlpha = if (elapsedMs >= 1850L) 1f else 0f

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM2GiantMarqueeType(p, "${payload.periodLabel.uppercase()} • NOCTURNUS •", elapsedMs)
        MotifM4SwissPosterGrid(p)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 60.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.Logomark),
                        contentDescription = "Nocturnus",
                        tint = p.inkPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                    Box(
                        modifier = Modifier
                            .background(p.inkPrimary)
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    ) {
                        Text(
                            text = payload.periodLabel.uppercase(),
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.sp,
                            letterSpacing = 1.5.sp,
                            color = p.bgPrimary,
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth(ruleFraction)
                        .height(2.dp)
                        .background(p.inkPrimary),
                )
            }

            Column {
                Text(
                    text = "Você ligou o som por",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Medium,
                    fontSize = 15.sp,
                    color = p.inkSecondary,
                )
                Text(
                    text = formatIntPt(displayMinutes),
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 84.sp,
                    lineHeight = 72.sp,
                    letterSpacing = (-3).sp,
                    color = p.inkPrimary,
                )
                Text(
                    text = "MINUTOS",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 44.sp,
                    lineHeight = 40.sp,
                    letterSpacing = (-1.2).sp,
                    color = p.inkPrimary,
                )
                Spacer(Modifier.height(16.dp))
                Box(
                    modifier = Modifier
                        .graphicsLayer {
                            alpha = badgeAlpha
                            scaleX = badgeScale * breathe
                            scaleY = badgeScale * breathe
                            rotationZ = -3.5f
                        }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) { unitMode += 1 },
                ) {
                    HardShadowBox(shadowColor = p.inkPrimary, borderColor = p.inkPrimary, shadowOffset = 5.dp) {
                        Box(
                            modifier = Modifier
                                .background(p.accentPop)
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            Text(
                                text = eqText,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 14.sp,
                                color = p.inkPrimary,
                            )
                        }
                    }
                }
            }

            // Tira tipográfica inferior sem caixas
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .offset(y = footerOffset)
                    .alpha(footerAlpha),
            ) {
                Box(Modifier.fillMaxWidth().height(2.dp).background(p.inkPrimary))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = formatIntPt(payload.totals.totalPlays),
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 32.sp,
                            color = p.inkPrimary,
                        )
                        Text(
                            text = "PLAYS TOTAIS",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.sp,
                            letterSpacing = 1.4.sp,
                            color = p.inkSecondary,
                        )
                    }
                    Box(Modifier.width(2.dp).height(46.dp).background(p.inkPrimary))
                    Column(modifier = Modifier.weight(1f).padding(start = 14.dp)) {
                        val delta = payload.totals.deltaVsPreviousPercent
                        when {
                            delta != null && delta > 0 -> {
                                Text(
                                    text = "+${delta.toInt()}% ↗",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 32.sp,
                                    color = p.inkPrimary,
                                )
                                Text(
                                    text = "VS. MÊS PASSADO",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.4.sp,
                                    color = p.inkSecondary,
                                )
                            }
                            delta != null && delta < 0 -> {
                                Text(
                                    text = "${delta.toInt()}%",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 32.sp,
                                    color = p.inkPrimary,
                                )
                                Text(
                                    text = "MÊS MAIS SELETIVO",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.4.sp,
                                    color = p.inkSecondary,
                                )
                            }
                            else -> {
                                Text(
                                    text = "${payload.totals.activeDays}",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 32.sp,
                                    color = p.inkPrimary,
                                )
                                Text(
                                    text = "DIAS COM MÚSICA",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.4.sp,
                                    color = p.inkSecondary,
                                )
                            }
                        }
                    }
                }
                Box(Modifier.fillMaxWidth().height(2.dp).background(p.inkPrimary))
            }
        }
    }
}

// =========================================================================
// SLIDE A-01 — TEMPO TOTAL DO ANO (POSTER_CREME)
// =========================================================================

@Composable
private fun SlideA01Tempo(payload: RetrospectivePayload, elapsedMs: Long) {
    val p = RetroPalettes.POSTER_CREME
    val roll = ((elapsedMs - 300L).coerceAtLeast(0L) / 1300f).coerceIn(0f, 1f)
    val easedRoll = 1f - (1f - roll).pow(3)
    val displayMinutes = (payload.totals.totalMinutes * easedRoll).toInt()
    val eqDays = payload.totals.totalHours / 24.0

    val yearOffset by animateDpAsState(
        targetValue = if (elapsedMs >= 40L) 0.dp else 72.dp,
        animationSpec = tween(480, easing = EASE_POSTER_SNAP),
        label = "a01_year",
    )
    val badgeScale by animateFloatAsState(
        targetValue = if (elapsedMs >= 1650L) 1f else 1.32f,
        animationSpec = spring(dampingRatio = 0.66f, stiffness = 380f),
        label = "a01_badge",
    )
    val badgeAlpha = if (elapsedMs >= 1650L) 1f else 0f

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM2GiantMarqueeType(p, "${payload.periodLabel.uppercase()} • RETROSPECTIVA •", elapsedMs)
        MotifM4SwissPosterGrid(p)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 52.dp, bottom = 22.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = payload.periodLabel.uppercase(),
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 112.sp,
                    lineHeight = 96.sp,
                    letterSpacing = (-5).sp,
                    color = p.inkPrimary,
                    textAlign = TextAlign.End,
                    maxLines = 1,
                    modifier = Modifier
                        .fillMaxWidth()
                        .offset(x = yearOffset + 12.dp),
                )
                Box(Modifier.fillMaxWidth().height(3.dp).background(p.inkPrimary))
                Spacer(Modifier.height(8.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.Logomark),
                        contentDescription = null,
                        tint = p.inkPrimary,
                        modifier = Modifier.size(18.dp),
                    )
                    Icon(
                        painter = painterResource(NocturnusIcons.Logotype),
                        contentDescription = "Nocturnus",
                        tint = p.inkPrimary,
                        modifier = Modifier.height(14.dp),
                    )
                }
            }

            Column {
                Text(
                    text = "SEU ANO EM TEMPO REAL",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 11.sp,
                    letterSpacing = 1.6.sp,
                    color = p.inkSecondary,
                )
                Text(
                    text = formatIntPt(displayMinutes),
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 80.sp,
                    lineHeight = 70.sp,
                    letterSpacing = (-3).sp,
                    color = p.inkPrimary,
                )
                Text(
                    text = "MINUTOS DE SOM",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 24.sp,
                    color = p.inkPrimary,
                )
                Spacer(Modifier.height(14.dp))
                var a01UnitMode by remember { mutableIntStateOf(0) }
                val a01Breathe = 1f + 0.025f * sin((elapsedMs / 1000f) * 2.4f)
                val a01EqText = when (a01UnitMode % 3) {
                    1 -> "SÃO ${formatDecimalPt(payload.totals.totalHours)} HORAS INTEIRAS DE TRILHA OFICIAL"
                    2 -> "${formatIntPt(payload.totals.totalSeconds.toInt())} SEGUNDOS VIVIDOS NO VOLUME MÁXIMO"
                    else -> "EQUIVALE A ${formatDecimalPt(eqDays)} DIAS INTEIROS SEM APERTAR PAUSE"
                }
                Box(
                    modifier = Modifier
                        .graphicsLayer {
                            alpha = badgeAlpha
                            scaleX = badgeScale * a01Breathe
                            scaleY = badgeScale * a01Breathe
                            rotationZ = -4f
                        }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) { a01UnitMode += 1 },
                ) {
                    HardShadowBox(shadowColor = p.inkPrimary, borderColor = p.inkPrimary, shadowOffset = 6.dp) {
                        Box(
                            modifier = Modifier
                                .background(p.accentPop)
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            Text(
                                text = a01EqText,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 14.sp,
                                color = p.inkPrimary,
                            )
                        }
                    }
                }
            }

            Column {
                Box(Modifier.fillMaxWidth().height(2.dp).background(p.inkPrimary))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    FestivalStatCol(value = "${payload.totals.uniqueArtists}", label = "ARTISTAS", ink = p.inkPrimary, sub = p.inkSecondary)
                    Text("/", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 30.sp, color = p.accentPop)
                    FestivalStatCol(value = "${payload.totals.uniqueTracks}", label = "MÚSICAS", ink = p.inkPrimary, sub = p.inkSecondary)
                    Text("/", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 30.sp, color = p.accentPop)
                    FestivalStatCol(value = "${payload.totals.activeDays}", label = "DIAS ATIVOS", ink = p.inkPrimary, sub = p.inkSecondary)
                }
                Box(Modifier.fillMaxWidth().height(2.dp).background(p.inkPrimary))
                val delta = payload.totals.deltaVsPreviousPercent
                if (delta != null) {
                    Text(
                        text = "(${if (delta > 0) "+" else ""}${delta.toInt()}% em relação ao ano anterior)",
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 12.sp,
                        color = p.inkSecondary,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun FestivalStatCol(value: String, label: String, ink: Color, sub: Color) {
    Column {
        Text(value, fontFamily = OutfitFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 26.sp, color = ink)
        Text(label, fontFamily = OutfitFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 10.sp, letterSpacing = 1.2.sp, color = sub)
    }
}

// =========================================================================
// SLIDE M-02 / A-02 — SUSPENSE + REVELAÇÃO MÚSICA #1 (DROP COM ÍRIS)
// =========================================================================

@Composable
private fun Slide02TopTrackSuspense(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    dropRevealed: Boolean,
    isAnnual: Boolean,
) {
    val dropMs = if (isAnnual) 2800L else 2400L
    val revealed = dropRevealed
    val pObs = RetroPalettes.OBSIDIAN_KINETIC
    val pRev = RetroPalettes.VERMILION_CLUB
    val top = payload.topTracks.firstOrNull()

    val irisProgress by animateFloatAsState(
        targetValue = if (revealed) 1f else 0f,
        animationSpec = tween(durationMillis = 500, easing = EASE_POSTER_SNAP),
        label = "m02_iris",
    )
    val flashAnim = remember { Animatable(0f) }
    LaunchedEffect(revealed) {
        if (revealed) {
            flashAnim.snapTo(0.85f)
            flashAnim.animateTo(0f, animationSpec = tween(durationMillis = 160))
        } else {
            flashAnim.snapTo(0f)
        }
    }
    val flashAlpha = flashAnim.value

    Box(modifier = Modifier.fillMaxSize()) {
        // FASE A: SUSPENSE
        Box(modifier = Modifier.fillMaxSize().background(pObs.bgPrimary)) {
            val speed = if (elapsedMs > dropMs - 600L) 3.5f else 1.2f
            MotifM3SonicRadialRings(pObs, elapsedMs, centerYFraction = 0.50f, ringColor = Color(0xFFFD59CA), speedMultiplier = speed)

            val compressScale = if (!revealed && elapsedMs >= dropMs - 300L) 0.88f else 1f
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { scaleX = compressScale; scaleY = compressScale }
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(horizontal = 24.dp, vertical = 72.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                if (isAnnual) {
                    Text(
                        text = "FORAM ${payload.totals.uniqueTracks} MÚSICAS NO ANO.",
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Black,
                        fontSize = 36.sp,
                        lineHeight = 35.sp,
                        color = Color.White,
                    )
                    if (elapsedMs >= 1900L && top != null) {
                        Text(
                            text = "${top.plays} PLAYS",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 64.sp,
                            color = Color(0xFFFD59CA),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (elapsedMs >= 950L) {
                        Text(
                            text = "MAS UMA VIROU OBSESSÃO OFICIAL.",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 32.sp,
                            lineHeight = 32.sp,
                            color = Color(0xFFD9FF00),
                            textAlign = TextAlign.End,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        Spacer(Modifier.height(32.dp))
                    }
                } else {
                    Text(
                        text = "Entre ${payload.totals.uniqueTracks} músicas ouvidas...",
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 28.sp,
                        lineHeight = 30.sp,
                        color = Color.White,
                    )
                    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        val spin = (elapsedMs / 1000f) * 180f
                        Canvas(modifier = Modifier.size(168.dp).graphicsLayer { rotationZ = spin }) {
                            val c = Offset(size.width / 2f, size.height / 2f)
                            drawCircle(Color(0xFF09090B), size.minDimension / 2f, c)
                            drawCircle(Color(0xFFFD59CA), size.minDimension / 2f, c, style = Stroke(4.dp.toPx()))
                            drawCircle(Color(0xFFFD59CA), size.minDimension * 0.18f, c)
                        }
                        Text(
                            text = "?",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 40.sp,
                            color = Color(0xFFD9FF00),
                        )
                    }
                    if (elapsedMs >= 1050L) {
                        Text(
                            text = "...só uma mandou no seu mês.",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 28.sp,
                            lineHeight = 30.sp,
                            color = Color(0xFFFD59CA),
                            textAlign = TextAlign.End,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        Spacer(Modifier.height(32.dp))
                    }
                }
            }
        }

        // FASE B: REVELAÇÃO COM ÍRIS CIRCULAR
        if (irisProgress > 0f && top != null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .drawWithContent {
                        val cx = size.width * 0.5f
                        val cy = size.height * 0.42f
                        val r = max(size.width, size.height) * 1.35f * irisProgress
                        val circle = Path().apply { addOval(Rect(cx - r, cy - r, cx + r, cy + r)) }
                        clipPath(circle) { this@drawWithContent.drawContent() }
                    }
                    .background(pRev.bgPrimary),
            ) {
                MotifM3SonicRadialRings(pRev, elapsedMs, centerYFraction = 0.38f, ringColor = pRev.bgSecondary)

                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .navigationBarsPadding()
                        .padding(start = 24.dp, end = 24.dp, top = 62.dp, bottom = 26.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Box(
                        modifier = Modifier
                            .background(Color(0xFF111111))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                    ) {
                        Text(
                            text = if (isAnnual) {
                                "HINO OFICIAL DE ${payload.periodLabel.uppercase()} • #1"
                            } else {
                                "SUA MÚSICA #1 EM ${payload.periodLabel.uppercase()}"
                            },
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.sp,
                            letterSpacing = 1.4.sp,
                            color = Color(0xFFFFF8F0),
                        )
                    }

                    // Arte principal com disco de vinil girando atrás
                    Box(
                        modifier = Modifier.fillMaxWidth(),
                        contentAlignment = Alignment.Center,
                    ) {
                        val vinylSpin = ((elapsedMs - dropMs).coerceAtLeast(0L) / 1000f) * 18f
                        Canvas(
                            modifier = Modifier
                                .size(190.dp)
                                .offset(x = 58.dp)
                                .graphicsLayer { rotationZ = vinylSpin },
                        ) {
                            val c = Offset(size.width / 2f, size.height / 2f)
                            drawCircle(Color(0xFF111111), size.minDimension / 2f, c)
                            drawCircle(Color(0xFF333333), size.minDimension * 0.36f, c, style = Stroke(1.5.dp.toPx()))
                            drawCircle(Color(0xFF333333), size.minDimension * 0.26f, c, style = Stroke(1.5.dp.toPx()))
                            drawCircle(Color(0xFFFD59CA), size.minDimension * 0.14f, c)
                            drawCircle(Color(0xFF111111), 5.dp.toPx(), c)
                        }

                        Box(
                            modifier = Modifier
                                .offset(x = (-22).dp)
                                .graphicsLayer { rotationZ = -3f },
                        ) {
                            EditorialCoverOrMonogram(
                                imageUrl = ApiClient.coverUrl(top.coverUrl, trackId = top.trackId),
                                label = top.title,
                                size = 208.dp,
                                accentBg = Color(0xFFFD59CA),
                                inkColor = Color(0xFF111111),
                                borderColor = Color(0xFF111111),
                                shadowColor = Color(0xFF111111),
                                shadowOffset = 10.dp,
                                borderWidth = 3.dp,
                            )
                            if (isAnnual) {
                                Box(
                                    modifier = Modifier
                                        .offset(x = (-10).dp, y = (-10).dp)
                                        .background(Color(0xFFFFE600))
                                        .border(2.dp, Color(0xFF111111))
                                        .padding(horizontal = 10.dp, vertical = 4.dp),
                                ) {
                                    Text(
                                        text = "${top.plays}x",
                                        fontFamily = OutfitFontFamily,
                                        fontWeight = FontWeight.Black,
                                        fontSize = 15.sp,
                                        color = Color(0xFF111111),
                                    )
                                }
                            }
                        }
                    }

                    Column {
                        Text(
                            text = top.title.uppercase(),
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 34.sp,
                            lineHeight = 32.sp,
                            color = Color(0xFFFFF8F0),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(6.dp))
                        Box(
                            modifier = Modifier
                                .background(Color(0xFFFFE600))
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = top.artistName,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 19.sp,
                                color = Color(0xFF111111),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(Modifier.height(12.dp))
                        Box(Modifier.fillMaxWidth().height(2.dp).background(Color(0xFF111111)))
                        Spacer(Modifier.height(8.dp))
                        if (!isAnnual) {
                            Text(
                                text = "${top.plays} PLAYS",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 30.sp,
                                color = Color(0xFFFFF8F0),
                            )
                        }
                        val eqHours = formatDecimalPt(top.totalSeconds / 3600.0)
                        val peakText = if (top.peakDay.isNotBlank() && top.peakDayPlays >= 3) {
                            if (isAnnual) {
                                "Seu recorde foi em ${top.peakDay}: ${top.peakDayPlays} plays num único dia. Zero julgamentos."
                            } else {
                                "Só em ${top.peakDay} foram ${top.peakDayPlays} vezes. Virou ritual."
                            }
                        } else {
                            if (isAnnual) {
                                "Você passou $eqHours horas inteiras dentro dessa música."
                            } else {
                                "Foram ${eqHours}h repetindo essa pedrada."
                            }
                        }
                        Text(
                            text = peakText,
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 15.sp,
                            color = Color(0xFFFFF8F0),
                        )
                    }
                }
            }
        }

        // Flash branco editorial no instante do drop
        if (flashAlpha > 0f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xFFFFF8F0).copy(alpha = flashAlpha)),
            )
        }
    }
}

// =========================================================================
// SLIDE M-03 / A-03 — TOP 5 MÚSICAS (ESCADA EDITORIAL ÁCIDA)
// =========================================================================

@Composable
private fun Slide03TopTracksLadder(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    isAnnual: Boolean,
    activePreviewTrackId: String?,
    onPreviewTrack: (SoundtrackItem) -> Unit,
) {
    val p = RetroPalettes.ACID_VOLT
    val tracks = payload.topTracks.take(5)
    val first = tracks.firstOrNull()
    val rest = tracks.drop(1)
    val indents = listOf(0.dp, 12.dp, 24.dp, 12.dp)

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM1KineticRibbons(
            p,
            if (isAnnual) "TOP 5 MÚSICAS • ${payload.periodLabel.uppercase()} •" else "TOP FAIXAS • REPLAY •",
            elapsedMs,
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 22.dp, end = 22.dp, top = 58.dp, bottom = 22.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Text(
                    text = if (isAnnual) "SEU TOP 5 FAIXAS DE ${payload.periodLabel.uppercase()}" else "AS 5 QUE NÃO SAÍRAM DA FILA",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 31.sp,
                    lineHeight = 29.sp,
                    letterSpacing = (-0.8).sp,
                    color = p.inkPrimary,
                )
                Spacer(Modifier.height(8.dp))
                Box(Modifier.fillMaxWidth().height(3.dp).background(p.inkPrimary))
            }

            if (first != null) {
                val isPlayingFirst = activePreviewTrackId == first.trackId
                HardShadowBox(shadowColor = p.accentPop, borderColor = Color(0xFF0B0B0B), shadowOffset = 6.dp) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFF0B0B0B))
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) {
                                onPreviewTrack(
                                    SoundtrackItem(
                                        trackId = first.trackId,
                                        title = first.title,
                                        artistName = first.artistName,
                                        startSeconds = (first.duration * 0.28).coerceAtLeast(0.0),
                                    ),
                                )
                            }
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        EditorialCoverOrMonogram(
                            imageUrl = ApiClient.coverUrl(first.coverUrl, trackId = first.trackId),
                            label = first.title,
                            size = 66.dp,
                            accentBg = p.accentPop,
                            inkColor = Color.White,
                            borderColor = Color(0xFFD9FF00),
                            shadowColor = Color.Transparent,
                            shadowOffset = 0.dp,
                            borderWidth = 2.dp,
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "01",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 26.sp,
                                    color = Color(0xFFD9FF00),
                                )
                                Box(
                                    modifier = Modifier
                                        .background(Color(0xFFFD59CA))
                                        .padding(horizontal = 8.dp, vertical = 2.dp),
                                ) {
                                    Text(
                                        text = if (isAnnual) "${formatDecimalPt(first.totalSeconds / 3600.0)}h • ${first.plays} plays" else "${first.plays}x",
                                        fontFamily = OutfitFontFamily,
                                        fontWeight = FontWeight.Black,
                                        fontSize = 11.sp,
                                        color = Color(0xFF0B0B0B),
                                    )
                                }
                            }
                            Text(
                                text = first.title,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 19.sp,
                                color = Color.White,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = first.artistName,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = Color(0xFFD9FF00),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.SpaceEvenly,
            ) {
                rest.forEachIndexed { idx, t ->
                    val visible = elapsedMs >= 300L + idx * 130L
                    val offsetX by animateDpAsState(
                        targetValue = if (visible) 0.dp else 48.dp,
                        animationSpec = tween(360, easing = EASE_POSTER_SNAP),
                        label = "m03_row_$idx",
                    )
                    val isPlayingRow = activePreviewTrackId == t.trackId
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = indents.getOrElse(idx) { 0.dp })
                            .offset(x = offsetX)
                            .alpha(if (visible) 1f else 0f)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) {
                                onPreviewTrack(
                                    SoundtrackItem(
                                        trackId = t.trackId,
                                        title = t.title,
                                        artistName = t.artistName,
                                        startSeconds = (t.duration * 0.28).coerceAtLeast(0.0),
                                    ),
                                )
                            },
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(if (isPlayingRow) p.inkPrimary.copy(alpha = 0.08f) else Color.Transparent)
                                .padding(vertical = 8.dp, horizontal = if (isPlayingRow) 6.dp else 0.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                text = "0${t.rank}",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 34.sp,
                                color = p.inkPrimary,
                            )
                            EditorialCoverOrMonogram(
                                imageUrl = ApiClient.coverUrl(t.coverUrl, trackId = t.trackId),
                                label = t.title,
                                size = 46.dp,
                                accentBg = p.accentPop,
                                inkColor = Color.White,
                                borderColor = p.inkPrimary,
                                shadowColor = p.inkPrimary,
                                shadowOffset = 3.dp,
                                borderWidth = 2.dp,
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = t.title,
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 17.sp,
                                    color = p.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = t.artistName,
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    color = p.inkSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Text(
                                text = "${t.plays}x",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 15.sp,
                                color = p.inkPrimary,
                            )
                        }
                        Box(Modifier.fillMaxWidth().height(2.dp).background(p.inkPrimary))
                    }
                }
            }
        }
    }
}

// =========================================================================
// SLIDE M-04 — TOP 5 ARTISTAS (COLAGEM AZUL ELÉTRICO)
// =========================================================================

@Composable
private fun SlideM04TopArtists(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    palette: EditorialPalette = RetroPalettes.ELECTRIC_BLUE,
    activePreviewTrackId: String? = null,
    onPreviewTrack: (SoundtrackItem) -> Unit = {},
) {
    val artists = payload.topArtists.take(5)
    val a1 = artists.firstOrNull()
    val rest = artists.drop(1)

    val heroScale by animateFloatAsState(
        targetValue = if (elapsedMs >= 200L) 1f else 1.18f,
        animationSpec = spring(dampingRatio = 0.66f, stiffness = 380f),
        label = "m04_hero",
    )

    Box(modifier = Modifier.fillMaxSize().background(palette.bgPrimary)) {
        MotifM4SwissPosterGrid(palette)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 58.dp, bottom = 22.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "QUEM COMANDOU O SOM",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 11.sp,
                letterSpacing = 1.6.sp,
                color = palette.accentPop,
            )

            if (a1 != null) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Box(
                        modifier = Modifier.graphicsLayer {
                            scaleX = heroScale
                            scaleY = heroScale
                            rotationZ = 2.5f
                        },
                    ) {
                        EditorialCoverOrMonogram(
                            imageUrl = ApiClient.coverUrl(a1.coverUrl),
                            label = a1.name,
                            size = 160.dp,
                            accentBg = palette.accentPop,
                            inkColor = Color(0xFF09090B),
                            borderColor = palette.accentPop,
                            shadowColor = Color(0xFF09090B),
                            shadowOffset = 8.dp,
                            borderWidth = 3.dp,
                        )
                        if (elapsedMs >= 550L) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .offset(x = 36.dp, y = (-12).dp)
                                    .graphicsLayer { rotationZ = -3f }
                                    .background(palette.accentPop)
                                    .border(2.dp, Color(0xFF09090B))
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = "${a1.sharePercent.toInt()}% DO SEU MÊS",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 12.sp,
                                    color = Color(0xFF09090B),
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = a1.name.uppercase(),
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Black,
                        fontSize = 34.sp,
                        lineHeight = 32.sp,
                        color = palette.inkPrimary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            Column(modifier = Modifier.fillMaxWidth()) {
                rest.forEachIndexed { idx, art ->
                    val visible = elapsedMs >= 700L + idx * 110L
                    val isPlayingArt = art.topTrackId != null && activePreviewTrackId == art.topTrackId
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .alpha(if (visible) 1f else 0f)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) {
                                val tid = art.topTrackId
                                if (!tid.isNullOrBlank()) {
                                    onPreviewTrack(SoundtrackItem(tid, art.topTrackTitle ?: art.name, art.name, 30.0))
                                }
                            },
                    ) {
                        Box(Modifier.fillMaxWidth().height(1.5.dp).background(Color.White.copy(alpha = 0.25f)))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(if (isPlayingArt) Color.White.copy(alpha = 0.10f) else Color.Transparent)
                                .padding(vertical = 10.dp, horizontal = if (isPlayingArt) 6.dp else 0.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Text(
                                text = "0${art.rank}",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 24.sp,
                                color = palette.accentPop,
                            )
                            EditorialCoverOrMonogram(
                                imageUrl = ApiClient.coverUrl(art.coverUrl),
                                label = art.name,
                                size = 40.dp,
                                accentBg = palette.accentPop,
                                inkColor = Color(0xFF09090B),
                                borderColor = Color.White,
                                shadowColor = Color.Transparent,
                                shadowOffset = 0.dp,
                                borderWidth = 2.dp,
                                isCircle = true,
                            )
                            Text(
                                text = art.name,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 18.sp,
                                color = palette.inkPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = "${art.plays} plays",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = palette.inkSecondary,
                            )
                        }
                    }
                }
            }
        }
    }
}

// =========================================================================
// SLIDE M-05 — SEU RITMO + OBSESSÃO DO MÊS (ULTRAVIOLET_NOCTURNE)
// =========================================================================

@Composable
private fun SlideM05Rhythm(payload: RetrospectivePayload, elapsedMs: Long) {
    val p = RetroPalettes.ULTRAVIOLET_NOCTURNE
    val period = payload.rhythm.peakPeriod.period
    val headline = when (period) {
        "madrugada" -> "CRIATURA DA MADRUGADA"
        "manha" -> "ENERGIA LOGO CEDO"
        "tarde" -> "TARDE NO VOLUME MÁXIMO"
        else -> "A NOITE É O SEU PALCO"
    }

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM5SteppedSpectrumBars(p, elapsedMs)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 62.dp, bottom = 26.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text(
                        text = headline,
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Black,
                        fontSize = 32.sp,
                        lineHeight = 30.sp,
                        color = Color.White,
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = "${payload.rhythm.peakPeriod.sharePercent.toInt()}% dos seus plays rolaram nesse turno.",
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 15.sp,
                        color = p.inkSecondary,
                    )
                }

                val spin = (elapsedMs / 1000f) * 18f
                Canvas(modifier = Modifier.size(84.dp).graphicsLayer { rotationZ = spin }) {
                    val c = Offset(size.width / 2f, size.height / 2f)
                    if (period == "madrugada") {
                        drawCircle(Color(0xFF00F5D4), radius = size.minDimension * 0.36f, center = c)
                        drawCircle(p.bgPrimary, radius = size.minDimension * 0.28f, center = Offset(c.x + 12.dp.toPx(), c.y - 8.dp.toPx()))
                    } else {
                        drawCircle(Color(0xFF00F5D4), radius = size.minDimension * 0.24f, center = c)
                        drawCircle(Color(0xFFFD59CA), radius = size.minDimension * 0.38f, center = c, style = Stroke(3.dp.toPx()))
                    }
                }
            }

            // Faixa diagonal cortante
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .graphicsLayer {
                        rotationZ = -4f
                        scaleX = 1.12f
                    }
                    .background(Color(0xFFFD59CA))
                    .border(2.dp, Color.White)
                    .padding(horizontal = 20.dp, vertical = 14.dp),
            ) {
                Text(
                    text = "🔥 ${payload.rhythm.longestStreakDays} DIAS SEGUIDOS DANDO PLAY SEM FALHAR",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 17.sp,
                    color = Color(0xFF09090B),
                )
            }

            // Selo de destaque extra
            val inf = payload.honorableMentions.infiniteReplay
            val rec = payload.rhythm.recordDay
            if (inf != null || rec != null) {
                Box(modifier = Modifier.graphicsLayer { rotationZ = 1.5f }) {
                    HardShadowBox(shadowColor = Color(0xFF00F5D4), borderColor = Color(0xFF00F5D4), shadowOffset = 5.dp) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xFF09090B))
                                .padding(16.dp),
                        ) {
                            if (inf != null) {
                                Text(
                                    text = "REPLAY INFINITO DO MÊS",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.4.sp,
                                    color = Color(0xFF00F5D4),
                                )
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    text = "${inf.title} — ${inf.playsInDay}x só em ${inf.date}",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 17.sp,
                                    color = Color.White,
                                )
                            } else if (rec != null) {
                                Text(
                                    text = "SEU DIA MAIS INTENSO",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.4.sp,
                                    color = Color(0xFF00F5D4),
                                )
                                Spacer(Modifier.height(6.dp))
                                val sig = rec.signatureTrack?.title ?: ""
                                Text(
                                    text = "${rec.date}: ${rec.totalMinutes} min embalados por $sig",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 17.sp,
                                    color = Color.White,
                                )
                            }
                        }
                    }
                }
            } else {
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}

// =========================================================================
// SLIDE A-04 — TOP 5 ÁLBUNS (GALERIA DE VINIS)
// =========================================================================

@Composable
private fun SlideA04TopAlbums(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    activePreviewTrackId: String?,
    onPreviewTrack: (SoundtrackItem) -> Unit,
) {
    val p = RetroPalettes.ULTRAVIOLET_NOCTURNE
    val albums = payload.topAlbums.take(5)
    var featuredIdx by remember { mutableIntStateOf(0) }
    val al1 = albums.getOrNull(featuredIdx) ?: albums.firstOrNull()
    val rest = albums.drop(1)
    val sealSpin = (elapsedMs / 1000f) * 20f

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM3SonicRadialRings(p, elapsedMs, centerYFraction = 0.36f)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 58.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "ÁLBUNS QUE VOCÊ MOROU DENTRO",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Black,
                fontSize = 30.sp,
                lineHeight = 29.sp,
                color = Color.White,
            )

            if (al1 != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EditorialCoverOrMonogram(
                        imageUrl = ApiClient.coverUrl(al1.coverUrl, albumId = al1.albumId),
                        label = al1.title,
                        size = 156.dp,
                        accentBg = Color(0xFFFD59CA),
                        inkColor = Color(0xFF09090B),
                        borderColor = Color.White,
                        shadowColor = Color(0xFFFD59CA),
                        shadowOffset = 8.dp,
                        borderWidth = 2.5.dp,
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(76.dp)
                                .graphicsLayer { rotationZ = sealSpin }
                                .clip(CircleShape)
                                .background(Color(0xFF00F5D4))
                                .border(2.dp, Color(0xFF09090B), CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (al1.totalAlbumTracks > 0) {
                                    "OUVIU ${al1.distinctTracksHeard}/${al1.totalAlbumTracks} FAIXAS"
                                } else {
                                    "${al1.plays} PLAYS NO ANO"
                                },
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 10.sp,
                                lineHeight = 11.sp,
                                color = Color(0xFF09090B),
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(6.dp),
                            )
                        }
                        Text(
                            text = al1.title,
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 21.sp,
                            lineHeight = 22.sp,
                            color = Color.White,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = buildString {
                                append(al1.artistName)
                                if (al1.year != null) append(" • ${al1.year}")
                            },
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = Color(0xFFFD59CA),
                        )
                    }
                }
            }

            Column(modifier = Modifier.fillMaxWidth()) {
                Box(Modifier.fillMaxWidth().height(2.dp).background(Color.White.copy(alpha = 0.2f)))
                Spacer(Modifier.height(14.dp))
                val rows = rest.chunked(2)
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    rows.forEach { pair ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            pair.forEach { al ->
                                val alIdx = albums.indexOf(al)
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clickable(
                                            interactionSource = remember { MutableInteractionSource() },
                                            indication = null,
                                        ) {
                                            if (alIdx >= 0) featuredIdx = alIdx
                                            val tid = al.topTrackId
                                            if (!tid.isNullOrBlank()) {
                                                onPreviewTrack(SoundtrackItem(tid, al.title, al.artistName, 30.0))
                                            }
                                        },
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    EditorialCoverOrMonogram(
                                        imageUrl = ApiClient.coverUrl(al.coverUrl, albumId = al.albumId),
                                        label = al.title,
                                        size = 54.dp,
                                        accentBg = Color(0xFFFD59CA),
                                        inkColor = Color(0xFF09090B),
                                        borderColor = Color.White,
                                        shadowColor = Color(0xFFFD59CA),
                                        shadowOffset = 4.dp,
                                        borderWidth = 2.dp,
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "0${al.rank}",
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.Black,
                                            fontSize = 13.sp,
                                            color = Color(0xFF00F5D4),
                                        )
                                        Text(
                                            text = al.title,
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 14.sp,
                                            color = Color.White,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        Text(
                                            text = "${al.plays} plays",
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.Medium,
                                            fontSize = 12.sp,
                                            color = p.inkSecondary,
                                        )
                                    }
                                }
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }
    }
}

// =========================================================================
// SLIDE A-05 — GRANDE CORRIDA DE ARTISTAS (JAN–NOV)
// =========================================================================

@Composable
private fun SlideA05ArtistSprint(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    inspectedMonthIdx: Int,
    onInspectMonth: (Int) -> Unit,
    activePreviewTrackId: String?,
    onPreviewTrack: (SoundtrackItem) -> Unit,
) {
    val p = RetroPalettes.OBSIDIAN_KINETIC
    val months = listOf("JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV")
    val entries = payload.artistSprint.take(5)
    val maxMonths = entries.maxOfOrNull { it.history.size }?.coerceAtLeast(1) ?: 11

    val activeMonthIdx = if (inspectedMonthIdx in 0 until maxMonths) {
        inspectedMonthIdx
    } else if (elapsedMs <= 600L) {
        0
    } else {
        val frac = ((elapsedMs - 600L).toFloat() / 7600f).coerceIn(0f, 1f)
        (frac * maxMonths).toInt().coerceIn(0, maxMonths - 1)
    }

    val maxSecInMonth = entries.maxOfOrNull {
        it.history.getOrNull(activeMonthIdx)?.cumulativeSeconds ?: 0.0
    }?.coerceAtLeast(1.0) ?: 1.0

    val currentLeaderIdx = entries.indexOfFirst {
        it.history.getOrNull(activeMonthIdx)?.rank == 1
    }.coerceAtLeast(0)
    val currentLeaderName = entries.getOrNull(currentLeaderIdx)?.artistName ?: ""

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM6DiagonalChevronTunnel(p, elapsedMs)

        Text(
            text = months.getOrElse(activeMonthIdx) { "NOV" },
            fontFamily = OutfitFontFamily,
            fontWeight = FontWeight.Black,
            fontSize = 132.sp,
            color = Color.White.copy(alpha = 0.10f),
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 110.dp, end = 14.dp),
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 22.dp, end = 22.dp, top = 56.dp, bottom = 18.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "JANEIRO A NOVEMBRO",
                        fontFamily = OutfitFontFamily,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 11.sp,
                        letterSpacing = 1.4.sp,
                        color = Color(0xFFD9FF00),
                    )
                    if (currentLeaderName.isNotBlank()) {
                        Box(
                            modifier = Modifier
                                .background(SPRINT_LANE_COLORS[currentLeaderIdx % SPRINT_LANE_COLORS.size])
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = "LÍDER: ${currentLeaderName.uppercase()}",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 10.sp,
                                color = Color(0xFF09090B),
                                maxLines = 1,
                            )
                        }
                    }
                }
                Text(
                    text = "A CORRIDA PELO SEU #1",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 30.sp,
                    color = Color.White,
                )
            }

            // Arena de 5 raias animadas por rank
            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(290.dp),
            ) {
                val trackMaxW = maxWidth - 46.dp
                entries.forEachIndexed { idx, art ->
                    val data = art.history.getOrNull(activeMonthIdx)
                    val rank = (data?.rank ?: (idx + 1)).coerceIn(1, 5)
                    val sec = data?.cumulativeSeconds ?: 0.0
                    val targetY = ((rank - 1) * 58).dp
                    val animY by animateDpAsState(
                        targetValue = targetY,
                        animationSpec = spring(dampingRatio = 0.66f, stiffness = 380f),
                        label = "sprint_y_$idx",
                    )
                    val barFrac = (sec / maxSecInMonth).toFloat().coerceIn(0.22f, 0.92f)
                    val animFrac by animateFloatAsState(
                        targetValue = barFrac,
                        animationSpec = tween(260, easing = LinearEasing),
                        label = "sprint_w_$idx",
                    )
                    val laneColor = SPRINT_LANE_COLORS[idx % SPRINT_LANE_COLORS.size]

                    val topMatch = payload.topArtists.find { it.name == art.artistName }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .offset(y = animY)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) {
                                val tid = topMatch?.topTrackId
                                if (!tid.isNullOrBlank()) {
                                    onPreviewTrack(SoundtrackItem(tid, topMatch.topTrackTitle ?: art.artistName, art.artistName, 30.0))
                                }
                            },
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = art.artistName,
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.sp,
                                color = Color.White,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "${formatDecimalPt(sec / 3600.0)}h",
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp,
                                color = p.inkSecondary,
                            )
                        }
                        Spacer(Modifier.height(2.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .width(trackMaxW * animFrac)
                                    .height(32.dp)
                                    .clip(CircleShape)
                                    .background(laneColor),
                            )
                            Spacer(Modifier.width(6.dp))
                            EditorialCoverOrMonogram(
                                imageUrl = ApiClient.coverUrl(art.coverUrl),
                                label = art.artistName,
                                size = 34.dp,
                                accentBg = laneColor,
                                inkColor = Color(0xFF09090B),
                                borderColor = Color(0xFF09090B),
                                shadowColor = Color.Transparent,
                                shadowOffset = 0.dp,
                                borderWidth = 2.dp,
                                isCircle = true,
                            )
                        }
                    }
                }
            }

            // Régua interativa de meses + faixa do campeão
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(40.dp)
                        .border(1.dp, Color.White.copy(alpha = 0.18f))
                        .padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    for (m in 0 until maxMonths) {
                        val isAct = m == activeMonthIdx
                        Box(
                            modifier = Modifier
                                .size(26.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (isAct) Color(0xFFD9FF00) else Color.Transparent)
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                ) { onInspectMonth(m) },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = months.getOrElse(m) { "" }.take(1),
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 11.sp,
                                color = if (isAct) Color(0xFF09090B) else Color(0xFF8F8FA3),
                            )
                        }
                    }
                }

                val topArt = payload.topArtists.firstOrNull()
                if (topArt != null && (elapsedMs >= 8200L || activeMonthIdx == maxMonths - 1)) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFFFD59CA))
                            .border(2.dp, Color.White)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = "CAMPEÃO DO ANO",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 10.sp,
                            letterSpacing = 1.2.sp,
                            color = Color(0xFF09090B),
                        )
                        Text(
                            text = "${topArt.name} • ${topArt.sharePercent.toInt()}% do seu ano${if (!topArt.topTrackTitle.isNullOrBlank()) " • ${topArt.topTrackTitle}" else ""}",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 14.sp,
                            color = Color(0xFF09090B),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

// =========================================================================
// SLIDE A-06 — SUA ERA MUSICAL (DIAL DE RÁDIO)
// =========================================================================

@Composable
private fun SlideA06ListeningAge(payload: RetrospectivePayload, elapsedMs: Long) {
    val p = RetroPalettes.POSTER_CREME
    val age = payload.listeningAge
    val avgYear = age?.averageYear ?: 2020
    var inspectedYear by remember { mutableIntStateOf(-1) }
    val activeYear = if (inspectedYear > 0) inspectedYear else avgYear
    val targetFrac = ((activeYear - 1960f) / 70f).coerceIn(0.04f, 0.96f)
    val jitter = if (elapsedMs >= 200L && inspectedYear < 0) 0.004f * sin((elapsedMs / 1000f) * 6f) else 0f
    val needleFrac by animateFloatAsState(
        targetValue = if (elapsedMs >= 200L) (targetFrac + jitter).coerceIn(0.02f, 0.98f) else 0.94f,
        animationSpec = spring(dampingRatio = 0.62f, stiffness = 220f),
        label = "a06_needle",
    )

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM4SwissPosterGrid(p)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(top = 60.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.padding(horizontal = 24.dp)) {
                Text(
                    text = "PASSAPORTE TEMPORAL",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 11.sp,
                    letterSpacing = 1.6.sp,
                    color = p.inkSecondary,
                )
                Text(
                    text = "SUA IDADE SONORA REAL",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 32.sp,
                    lineHeight = 30.sp,
                    color = p.inkPrimary,
                )
            }

            // Dial analógico bleed (clicável para inspecionar décadas)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(78.dp)
                    .background(p.bgSecondary)
                    .border(2.dp, p.inkPrimary)
                    .pointerInput(Unit) {
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = true)
                            down.consume()
                            val frac = (down.position.x / size.width.toFloat()).coerceIn(0f, 1f)
                            inspectedYear = (1960 + (frac * 70f).toInt()).coerceIn(1960, 2030)
                        }
                    },
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val w = size.width
                    val h = size.height
                    for (y in 1960..2030 step 2) {
                        val x = ((y - 1960f) / 70f) * w
                        val isDecade = y % 10 == 0
                        drawLine(
                            color = p.inkPrimary,
                            start = Offset(x, h),
                            end = Offset(x, h - if (isDecade) 28.dp.toPx() else 14.dp.toPx()),
                            strokeWidth = if (isDecade) 2.dp.toPx() else 1.dp.toPx(),
                        )
                    }
                    val nx = needleFrac * w
                    drawLine(
                        color = Color(0xFFFF3B1D),
                        start = Offset(nx, 0f),
                        end = Offset(nx, h),
                        strokeWidth = 3.dp.toPx(),
                    )
                }
            }

            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = "$activeYear",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 98.sp,
                    lineHeight = 86.sp,
                    letterSpacing = (-4).sp,
                    color = p.inkPrimary,
                )
                Box(modifier = Modifier.graphicsLayer { rotationZ = -3f }) {
                    HardShadowBox(shadowColor = Color(0xFFFD59CA), borderColor = p.inkPrimary, shadowOffset = 5.dp) {
                        Box(
                            modifier = Modifier
                                .background(p.inkPrimary)
                                .padding(horizontal = 16.dp, vertical = 8.dp),
                        ) {
                            Text(
                                text = (age?.dominantDecadeLabel ?: "NO SEU RITMO").uppercase(),
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 14.sp,
                                color = p.bgPrimary,
                            )
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.padding(horizontal = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Text(
                    text = "“",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 52.sp,
                    lineHeight = 42.sp,
                    color = Color(0xFFFD59CA),
                )
                Text(
                    text = age?.tagline ?: "Sua trilha sonora atravessou décadas no último ano.",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 19.sp,
                    lineHeight = 23.sp,
                    color = p.inkPrimary,
                )
            }
        }
    }
}

// =========================================================================
// SLIDE A-07 — RITMO, ARCO 24H, STREAK & INGRESSO PICOTADO
// =========================================================================

@Composable
private fun SlideA07RhythmTicket(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    onPreviewTrack: (SoundtrackItem) -> Unit,
) {
    val p = RetroPalettes.ELECTRIC_BLUE
    val sectors = listOf("madrugada", "manha", "tarde", "noite")
    var selectedSectorIdx by remember { mutableIntStateOf(sectors.indexOf(payload.rhythm.peakPeriod.period).coerceAtLeast(0)) }
    val period = sectors[selectedSectorIdx % 4]
    val pct = payload.rhythm.peakPeriod.sharePercent.toInt()
    val isOriginalPeak = period == payload.rhythm.peakPeriod.period
    val title = when (period) {
        "madrugada" -> if (isOriginalPeak) "DONO DA MADRUGADA ($pct%)" else "TURNO DA MADRUGADA"
        "manha" -> if (isOriginalPeak) "RITMO DE MANHÃ ($pct%)" else "TURNO DA MANHÃ"
        "tarde" -> if (isOriginalPeak) "TARDE LIGADA NO 220V ($pct%)" else "TURNO DA TARDE"
        else -> if (isOriginalPeak) "HABITANTE DA NOITE ($pct%)" else "TURNO DA NOITE"
    }
    val rec = payload.rhythm.recordDay
    var ticketAltMode by remember { mutableStateOf(false) }

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM5SteppedSpectrumBars(p, elapsedMs)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 56.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                    ) { selectedSectorIdx = (selectedSectorIdx + 1) % 4 },
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Canvas(modifier = Modifier.width(230.dp).height(115.dp)) {
                    sectors.forEachIndexed { idx, s ->
                        val active = s == period
                        val startAngle = 180f + idx * 45f + 2f
                        val sweep = 41f
                        drawArc(
                            color = if (active) Color(0xFFFFE600) else Color.White.copy(alpha = 0.25f),
                            startAngle = startAngle,
                            sweepAngle = sweep,
                            useCenter = false,
                            style = Stroke(width = if (active) 22.dp.toPx() else 12.dp.toPx(), cap = StrokeCap.Butt),
                        )
                    }
                }
                Text(
                    text = title,
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 24.sp,
                    color = Color.White,
                    textAlign = TextAlign.Center,
                )
            }

            // Faixa amarela cortante de Streak
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .graphicsLayer {
                        rotationZ = -3f
                        scaleX = 1.08f
                    },
            ) {
                HardShadowBox(shadowColor = Color(0xFF09090B), borderColor = Color(0xFF09090B), shadowOffset = 6.dp) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xFFFFE600))
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(
                            text = "${payload.rhythm.longestStreakDays}",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 38.sp,
                            color = Color(0xFF09090B),
                        )
                        Text(
                            text = "DIAS SEGUIDOS OUVINDO MÚSICA SEM FALHAR UM DIA",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 13.sp,
                            lineHeight = 15.sp,
                            color = Color(0xFF09090B),
                        )
                    }
                }
            }

            if (rec != null) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(p.bgSecondary)
                        .border(2.dp, Color.White)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) {
                            ticketAltMode = !ticketAltMode
                            val sig = rec.signatureTrack
                            if (sig != null && sig.trackId.isNotBlank()) {
                                onPreviewTrack(SoundtrackItem(sig.trackId, sig.title, sig.artistName, 30.0))
                            }
                        }
                        .padding(horizontal = 20.dp, vertical = 16.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "DIA RECORDE DO ANO • ${rec.date.uppercase()}",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.sp,
                            letterSpacing = 1.3.sp,
                            color = Color(0xFFFFE600),
                        )
                        val avgMin = if (rec.totalPlays > 0) rec.totalMinutes.toDouble() / rec.totalPlays else 0.0
                        Text(
                            text = if (ticketAltMode) {
                                "MÉDIA DE ${formatDecimalPt(avgMin)} MIN POR PLAY"
                            } else {
                                "${rec.totalMinutes} MINUTOS (${rec.totalPlays} PLAYS)"
                            },
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 23.sp,
                            color = Color.White,
                        )
                        Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.35f)))
                        Text(
                            text = "Trilha oficial desse dia: ${rec.signatureTrack?.title ?: "—"}",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 13.sp,
                            color = p.inkSecondary,
                        )
                    }
                }
            } else {
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}

// =========================================================================
// SLIDE A-08 — MENÇÕES HONROSAS (MURAL DE POSTAIS COLECIONÁVEIS)
// =========================================================================

private data class PostalSpec(
    val bg: Color,
    val ink: Color,
    val tagBg: Color,
    val tagInk: Color,
    val tag: String,
    val title: String,
    val desc: String,
    val rot: Float,
    val topPad: Int,
)

@Composable
private fun SlideA08HonorableMentions(
    payload: RetrospectivePayload,
    elapsedMs: Long,
    focusedIdx: Int,
    onFocus: (Int) -> Unit,
    onPreviewTrack: (SoundtrackItem) -> Unit,
) {
    val p = RetroPalettes.VERMILION_CLUB
    val hm = payload.honorableMentions
    val list = buildList {
        hm.nearMissArtist?.let {
            add(PostalSpec(Color(0xFFFFF8F0), Color(0xFF111111), Color(0xFFFF3B1D), Color(0xFFFFF8F0), "BATEU NA TRAVE • #6", it.name, "Quase entrou no Top 5.", -2.5f, 0))
        }
        hm.nearMissTrack?.let {
            add(PostalSpec(Color(0xFFFFE600), Color(0xFF111111), Color(0xFF111111), Color(0xFFFFE600), "POR UM FIO • #6", it.name, it.subtitle, 2.0f, 16))
        }
        hm.infiniteReplay?.let {
            add(PostalSpec(Color(0xFF111111), Color(0xFFFFF8F0), Color(0xFFFD59CA), Color(0xFF111111), "BOTÃO DE REPEAT QUEBROU", it.title, "${it.playsInDay}x só em ${it.date}", 1.8f, 0))
        }
        hm.noSkipTrack?.let {
            add(PostalSpec(Color(0xFFFD59CA), Color(0xFF111111), Color(0xFF111111), Color.White, "PROIBIDO PULAR", it.title, "${it.completionRate.toInt()}% ouvida até o fim (${it.totalPlays} plays)", -2.0f, 14))
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM7StarburstSealField(p, elapsedMs)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 20.dp, end = 20.dp, top = 58.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "QUASE NO PÓDIO & OBSESSÕES",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Black,
                fontSize = 30.sp,
                lineHeight = 29.sp,
                color = p.inkPrimary,
            )

            val rows = list.chunked(2)
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.Center,
            ) {
                rows.forEachIndexed { rIdx, pair ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        pair.forEachIndexed { cIdx, item ->
                            val idx = rIdx * 2 + cIdx
                            val visible = elapsedMs >= 300L + idx * 350L
                            val isFocused = focusedIdx == idx
                            val scale by animateFloatAsState(
                                targetValue = when {
                                    !visible -> 1.3f
                                    isFocused -> 1.06f
                                    else -> 1f
                                },
                                animationSpec = spring(dampingRatio = 0.66f, stiffness = 380f),
                                label = "postal_scale_$idx",
                            )
                            val rot by animateFloatAsState(
                                targetValue = if (isFocused) 0f else item.rot,
                                animationSpec = spring(dampingRatio = 0.7f, stiffness = 350f),
                                label = "postal_rot_$idx",
                            )

                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .padding(top = item.topPad.dp)
                                    .alpha(if (visible) 1f else 0f)
                                    .graphicsLayer {
                                        scaleX = scale
                                        scaleY = scale
                                        rotationZ = rot
                                    }
                                    .clickable(
                                        interactionSource = remember { MutableInteractionSource() },
                                        indication = null,
                                    ) {
                                        onFocus(idx)
                                        if (item.tag.contains("REPEAT") && hm.infiniteReplay != null) {
                                            onPreviewTrack(SoundtrackItem(hm.infiniteReplay.trackId, hm.infiniteReplay.title, hm.infiniteReplay.artistName, 30.0))
                                        } else if (item.tag.contains("PULAR") && hm.noSkipTrack != null) {
                                            onPreviewTrack(SoundtrackItem(hm.noSkipTrack.trackId, hm.noSkipTrack.title, hm.noSkipTrack.artistName, 30.0))
                                        }
                                    },
                            ) {
                                HardShadowBox(
                                    shadowColor = Color(0xFF111111),
                                    borderColor = Color(0xFF111111),
                                    shadowOffset = if (isFocused) 10.dp else 6.dp,
                                    borderWidth = 2.5.dp,
                                ) {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .background(item.bg)
                                            .padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .background(item.tagBg)
                                                .padding(horizontal = 6.dp, vertical = 3.dp),
                                        ) {
                                            Text(
                                                text = item.tag,
                                                fontFamily = OutfitFontFamily,
                                                fontWeight = FontWeight.Black,
                                                fontSize = 9.sp,
                                                color = item.tagInk,
                                            )
                                        }
                                        Text(
                                            text = item.title,
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.Black,
                                            fontSize = 16.sp,
                                            lineHeight = 18.sp,
                                            color = item.ink,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        Text(
                                            text = item.desc,
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 12.sp,
                                            lineHeight = 15.sp,
                                            color = item.ink.copy(alpha = 0.85f),
                                        )
                                    }
                                }
                            }
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

// =========================================================================
// SLIDE A-09 — ARQUÉTIPO SONORO (CARTA TARÔ FLIP 3D)
// =========================================================================

@Composable
private fun SlideA09ArchetypeCard(payload: RetrospectivePayload, elapsedMs: Long) {
    val p = RetroPalettes.ULTRAVIOLET_NOCTURNE
    val arch = payload.archetype
    var extraSpinTurns by remember { mutableIntStateOf(0) }
    val extraDeg by animateFloatAsState(
        targetValue = extraSpinTurns * 360f,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = 240f),
        label = "a09_spin",
    )
    val pFlip = (elapsedMs / 1300f).coerceIn(0f, 1f)
    val eased = 1f - (1f - pFlip).pow(3)
    val degY = -180f + eased * 180f + extraDeg
    val normDeg = ((degY % 360f) + 360f) % 360f
    val showFront = normDeg <= 90f || normDeg >= 270f
    val floatY = 4.dp * sin((elapsedMs / 1000f) * 2.1f)
    val density = LocalDensity.current.density

    Box(modifier = Modifier.fillMaxSize().background(p.bgPrimary)) {
        MotifM3SonicRadialRings(p, elapsedMs, centerYFraction = 0.50f)
        MotifM7StarburstSealField(p, elapsedMs)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 24.dp, end = 24.dp, top = 58.dp, bottom = 26.dp),
            verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = "SUA IDENTIDADE MUSICAL EM ${payload.periodLabel.uppercase()}",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 11.sp,
                letterSpacing = 1.5.sp,
                color = Color(0xFF00F5D4),
                textAlign = TextAlign.Center,
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth(0.86f)
                    .aspectRatio(3f / 4.2f)
                    .offset(y = floatY)
                    .graphicsLayer {
                        rotationY = degY
                        cameraDistance = 12f * density
                    }
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                    ) { extraSpinTurns += 1 },
            ) {
                HardShadowBox(
                    shadowColor = Color(0xFFFD59CA),
                    borderColor = Color(0xFFFD59CA),
                    shadowOffset = 10.dp,
                    borderWidth = 3.dp,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    if (showFront) {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(Color(0xFF09090B))
                                .padding(10.dp)
                                .border(1.dp, Color(0xFF00F5D4), RoundedCornerShape(10.dp)),
                            verticalArrangement = Arrangement.SpaceBetween,
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Spacer(Modifier.height(10.dp))
                            ArchetypeCrestCanvas(archetypeId = arch.id)
                            Column(
                                modifier = Modifier.padding(horizontal = 16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Text(
                                    text = arch.title.uppercase(),
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 27.sp,
                                    lineHeight = 27.sp,
                                    color = Color.White,
                                    textAlign = TextAlign.Center,
                                )
                                Spacer(Modifier.height(8.dp))
                                Text(
                                    text = arch.subtitle,
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 14.sp,
                                    lineHeight = 18.sp,
                                    color = p.inkSecondary,
                                    textAlign = TextAlign.Center,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color(0xFFFD59CA))
                                    .padding(horizontal = 12.dp, vertical = 12.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = arch.highlightStat.uppercase(),
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 12.sp,
                                    color = Color(0xFF09090B),
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(Color(0xFF09090B))
                                .graphicsLayer { rotationY = 180f },
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(
                                    painter = painterResource(NocturnusIcons.Logomark),
                                    contentDescription = null,
                                    tint = Color(0xFFFD59CA),
                                    modifier = Modifier.size(64.dp),
                                )
                                Spacer(Modifier.height(10.dp))
                                Icon(
                                    painter = painterResource(NocturnusIcons.Logotype),
                                    contentDescription = "Nocturnus",
                                    tint = Color(0xFFFD59CA),
                                    modifier = Modifier.height(16.dp),
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(4.dp))
        }
    }
}

// =========================================================================
// SLIDE FINAL (M-06 / A-10) — PÔSTER 9:16 + SELETOR DE 4 PALETAS + AÇÕES
// =========================================================================

@Composable
private fun SlideFinalPoster(
    payload: RetrospectivePayload,
    isAnnual: Boolean,
    selectedThemeIdx: Int,
    onSelectTheme: (Int) -> Unit,
    isExporting: Boolean,
    isSavingPlaylist: Boolean,
    playlistSaved: Boolean,
    onShareInstagram: () -> Unit,
    onSaveGallery: () -> Unit,
    onSavePlaylist: () -> Unit,
) {
    val theme = POSTER_THEME_OPTIONS[selectedThemeIdx]
    val bgColor by animateColorAsState(theme.bg, tween(220), label = "poster_bg")
    val surfaceColor by animateColorAsState(theme.surface, tween(220), label = "poster_surface")
    val inkColor by animateColorAsState(theme.ink, tween(220), label = "poster_ink")
    val accentColor by animateColorAsState(theme.accent, tween(220), label = "poster_accent")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF09090B))
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(start = 16.dp, end = 16.dp, top = 54.dp, bottom = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        // Preview 9:16 fiel à planta baixa 1080x1920
        Box(
            modifier = Modifier
                .weight(1f)
                .padding(vertical = 6.dp)
                .aspectRatio(9f / 16f)
                .clip(RoundedCornerShape(10.dp))
                .background(bgColor),
        ) {
            // Moldura interna fina
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(10.dp)
                    .border(1.dp, inkColor.copy(alpha = 0.22f)),
            )

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 18.dp, vertical = 18.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                // Cabeçalho de identidade
                Column {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.Logomark),
                                contentDescription = null,
                                tint = inkColor,
                                modifier = Modifier.size(12.dp),
                            )
                            Icon(
                                painter = painterResource(NocturnusIcons.Logotype),
                                contentDescription = "Nocturnus",
                                tint = inkColor,
                                modifier = Modifier.height(9.dp),
                            )
                        }
                        Box(
                            modifier = Modifier
                                .background(surfaceColor)
                                .padding(horizontal = 7.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = payload.periodLabel.uppercase(),
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 8.sp,
                                color = theme.surfaceInk,
                            )
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Box(Modifier.fillMaxWidth().height(1.5.dp).background(inkColor))
                }

                // Zona Hero
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val topArt = payload.topArtists.firstOrNull()
                    val topTrk = payload.topTracks.firstOrNull()
                    Box(modifier = Modifier.size(104.dp)) {
                        Box(modifier = Modifier.graphicsLayer { rotationZ = -2f }) {
                            EditorialCoverOrMonogram(
                                imageUrl = ApiClient.coverUrl(topArt?.coverUrl ?: topTrk?.coverUrl),
                                label = topArt?.name ?: topTrk?.title ?: "N",
                                size = 94.dp,
                                accentBg = accentColor,
                                inkColor = Color(0xFF09090B),
                                borderColor = inkColor,
                                shadowColor = surfaceColor,
                                shadowOffset = 4.dp,
                                borderWidth = 1.5.dp,
                            )
                        }
                        if (topTrk != null) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .graphicsLayer { rotationZ = 3f },
                            ) {
                                EditorialCoverOrMonogram(
                                    imageUrl = ApiClient.coverUrl(topTrk.coverUrl, trackId = topTrk.trackId),
                                    label = topTrk.title,
                                    size = 38.dp,
                                    accentBg = surfaceColor,
                                    inkColor = theme.surfaceInk,
                                    borderColor = inkColor,
                                    shadowColor = accentColor,
                                    shadowOffset = 2.dp,
                                    borderWidth = 1.dp,
                                )
                            }
                        }
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "TEMPO NO FONE",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 7.sp,
                            color = inkColor.copy(alpha = 0.7f),
                        )
                        Text(
                            text = formatIntPt(payload.totals.totalMinutes),
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 22.sp,
                            lineHeight = 20.sp,
                            color = inkColor,
                        )
                        val eqDays = payload.totals.totalHours / 24.0
                        Text(
                            text = if (isAnnual || eqDays >= 1.0) "MIN (${formatDecimalPt(eqDays)} DIAS)" else "${formatDecimalPt(payload.totals.totalHours)} HORAS",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 8.sp,
                            color = inkColor,
                        )
                        Spacer(Modifier.height(6.dp))
                        Box(Modifier.width(28.dp).height(1.5.dp).background(inkColor))
                        Spacer(Modifier.height(6.dp))
                        if (isAnnual) {
                            Text(
                                text = payload.archetype.title.uppercase(),
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 9.sp,
                                lineHeight = 10.sp,
                                color = inkColor,
                                maxLines = 2,
                            )
                            Spacer(Modifier.height(3.dp))
                            Box(Modifier.background(accentColor).padding(horizontal = 4.dp, vertical = 1.dp)) {
                                Text(
                                    text = "ERA ${payload.listeningAge?.averageYear ?: 2020}",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 7.sp,
                                    color = Color(0xFF09090B),
                                )
                            }
                        } else {
                            Text(
                                text = payload.rhythm.peakPeriod.period.uppercase(),
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Black,
                                fontSize = 10.sp,
                                color = inkColor,
                            )
                            Box(Modifier.background(accentColor).padding(horizontal = 4.dp, vertical = 1.dp)) {
                                Text(
                                    text = "${payload.rhythm.longestStreakDays} DIAS DE STREAK",
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 7.sp,
                                    color = Color(0xFF09090B),
                                )
                            }
                        }
                    }
                }

                // Duas colunas de ranking
                Column {
                    Box(Modifier.fillMaxWidth().height(1.5.dp).background(inkColor))
                    Spacer(Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("TOP ARTISTAS", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 7.sp, color = inkColor)
                            payload.topArtists.take(5).forEach { a ->
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("0${a.rank}", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 9.sp, color = accentColor)
                                    Text(a.name, fontFamily = OutfitFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 8.sp, color = inkColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                        Box(Modifier.width(1.dp).height(88.dp).background(inkColor.copy(alpha = 0.25f)))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("TOP MÚSICAS", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 7.sp, color = inkColor)
                            payload.topTracks.take(5).forEach { t ->
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("0${t.rank}", fontFamily = OutfitFontFamily, fontWeight = FontWeight.Black, fontSize = 9.sp, color = accentColor)
                                    Text(t.title, fontFamily = OutfitFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 8.sp, color = inkColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }

                // Faixa de assinatura inferior
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(surfaceColor)
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "MINHA RETROSPECTIVA ${payload.periodLabel.uppercase()}",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Black,
                            fontSize = 8.sp,
                            color = theme.surfaceInk,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "NOCTURNUS • PLAYER PESSOAL",
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 6.sp,
                            color = theme.surfaceInk.copy(alpha = 0.8f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(1.5.dp)) {
                        listOf(2, 1, 3, 1, 2, 1, 3, 2, 1, 3).forEach { w ->
                            Box(Modifier.width(w.dp).height(20.dp).background(theme.surfaceInk))
                        }
                    }
                }
            }
        }

        // Seletor ao vivo das 4 paletas
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(vertical = 6.dp),
        ) {
            Text(
                text = "COR DO PÔSTER • ${theme.name.uppercase()}",
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 10.sp,
                letterSpacing = 1.4.sp,
                color = Color(0xFFB4B4C4),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                POSTER_THEME_OPTIONS.forEachIndexed { idx, opt ->
                    val isSelected = idx == selectedThemeIdx
                    Box(
                        modifier = Modifier
                            .size(28.dp)
                            .graphicsLayer {
                                val s = if (isSelected) 1.15f else 1f
                                scaleX = s
                                scaleY = s
                            }
                            .clip(CircleShape)
                            .border(
                                width = if (isSelected) 2.5.dp else 1.5.dp,
                                color = if (isSelected) Color.White else Color.White.copy(alpha = 0.25f),
                                shape = CircleShape,
                            )
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) { onSelectTheme(idx) },
                    ) {
                        Row(modifier = Modifier.fillMaxSize()) {
                            Box(Modifier.weight(1f).fillMaxHeight().background(opt.swatchLeft))
                            Box(Modifier.weight(1f).fillMaxHeight().background(opt.swatchRight))
                        }
                    }
                }
            }
        }

        // Barra de ações exclusiva do último slide
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Button(
                onClick = onShareInstagram,
                enabled = !isExporting,
                modifier = Modifier.fillMaxWidth().height(46.dp),
                shape = CircleShape,
                colors = ButtonDefaults.buttonColors(containerColor = BrandPink, contentColor = BackgroundBase),
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.CameraBold),
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (isExporting) "Gerando Story..." else "Compartilhar nos Stories",
                    fontFamily = OutfitFontFamily,
                    fontWeight = FontWeight.Black,
                    fontSize = 14.sp,
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = onSaveGallery,
                    enabled = !isExporting,
                    modifier = Modifier.weight(1f).height(42.dp),
                    shape = CircleShape,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.DownloadSimpleBold),
                        contentDescription = null,
                        tint = TextPrimary,
                        modifier = Modifier.size(15.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("Salvar imagem", color = TextPrimary, fontSize = 12.sp, maxLines = 1)
                }

                if (payload.topPlaylistTrackIds.isNotEmpty()) {
                    OutlinedButton(
                        onClick = onSavePlaylist,
                        enabled = !isSavingPlaylist && !playlistSaved,
                        modifier = Modifier.weight(1f).height(42.dp),
                        shape = CircleShape,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.PlaylistBold),
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(15.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = when {
                                playlistSaved -> "Salva!"
                                isSavingPlaylist -> "Salvando..."
                                else -> "Salvar playlist"
                            },
                            color = TextPrimary,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

private fun formatIntPt(value: Int): String =
    NumberFormat.getIntegerInstance(Locale("pt", "BR")).format(value)

private fun formatDecimalPt(value: Double): String =
    String.format(Locale("pt", "BR"), "%.1f", value)
