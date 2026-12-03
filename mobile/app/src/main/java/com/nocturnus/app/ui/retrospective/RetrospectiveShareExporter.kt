package com.nocturnus.app.ui.retrospective

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.TextPaint
import android.text.TextUtils
import androidx.compose.ui.graphics.toArgb
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.graphics.drawable.DrawableCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import com.nocturnus.app.BuildConfig
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.RetrospectivePayload
import com.nocturnus.app.ui.icons.NocturnusIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.text.NumberFormat
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.math.cos
import kotlin.math.sin

object RetrospectiveShareExporter {
    private const val INSTAGRAM_PACKAGE = "com.instagram.android"
    private const val ACTION_ADD_TO_STORY = "com.instagram.share.ADD_TO_STORY"

    private fun shareDir(context: Context): File {
        val dir = File(context.cacheDir, "retrospective_share")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun uriForFile(context: Context, file: File): Uri {
        return FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file,
        )
    }

    fun isInstagramInstalled(context: Context): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    INSTAGRAM_PACKAGE,
                    PackageManager.PackageInfoFlags.of(0),
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(INSTAGRAM_PACKAGE, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun generateSummaryPng(
        context: Context,
        payload: RetrospectivePayload,
        theme: PosterThemeOption = POSTER_THEME_OPTIONS.first(),
    ): File = withContext(Dispatchers.IO) {
        val width = 1080
        val height = 1920
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)

        val bgCol = theme.bg.toArgb()
        val surfaceCol = theme.surface.toArgb()
        val surfaceInkCol = theme.surfaceInk.toArgb()
        val inkCol = theme.ink.toArgb()
        val accentCol = theme.accent.toArgb()

        // 1. Fundo sólido + grade sutil + estrela 16 pontas no canto superior direito
        canvas.drawColor(bgCol)
        val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            alpha = 20
            strokeWidth = 2f
        }
        for (c in 1..3) {
            val x = width * (c / 4f)
            canvas.drawLine(x, 0f, x, height.toFloat(), gridPaint)
        }
        for (r in 1..5) {
            val y = height * (r / 6f)
            canvas.drawLine(0f, y, width.toFloat(), y, gridPaint)
        }

        val starPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accentCol
            alpha = 36
        }
        canvas.drawPath(buildCanvasStarPath(980f, 210f, 220f, 136f, 16), starPaint)

        // Moldura interna fina
        val framePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            alpha = 56
            style = Paint.Style.STROKE
            strokeWidth = 3f
        }
        canvas.drawRect(44f, 44f, 1036f, 1876f, framePaint)

        val blackTypeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        val regularTypeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)

        // 2. Cabeçalho de Identidade com Logomark + Logotype oficiais
        drawVectorIcon(context, NocturnusIcons.Logomark, inkCol, 84, 114, 44, 44, canvas)
        drawVectorIcon(context, NocturnusIcons.Logotype, inkCol, 144, 120, 220, 32, canvas)

        val periodPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = surfaceInkCol
            textSize = 30f
            typeface = blackTypeface
        }
        val periodText = payload.periodLabel.uppercase()
        val badgeW = periodPaint.measureText(periodText) + 48f
        val badgeLeft = 996f - badgeW
        val badgeTop = 98f
        val badgeH = 68f
        canvas.drawRect(badgeLeft + 6f, badgeTop + 6f, badgeLeft + badgeW + 6f, badgeTop + badgeH + 6f, Paint().apply { color = accentCol })
        canvas.drawRect(badgeLeft, badgeTop, badgeLeft + badgeW, badgeTop + badgeH, Paint().apply { color = surfaceCol })
        canvas.drawText(periodText, badgeLeft + 24f, badgeTop + 44f, periodPaint)

        canvas.drawRect(84f, 204f, 996f, 208f, Paint().apply { color = inkCol })

        // 3. Zona Hero — Artista #1 + Capa Música #1 + Tempo no Fone
        val topArt = payload.topArtists.firstOrNull()
        val topTrk = payload.topTracks.firstOrNull()
        val artBmp = loadCoverBitmap(ApiClient.coverUrl(topArt?.coverUrl ?: topTrk?.coverUrl))
        val trkBmp = topTrk?.let { loadCoverBitmap(ApiClient.coverUrl(it.coverUrl, trackId = it.trackId)) }

        drawEditorialCover(
            canvas = canvas,
            bitmap = artBmp,
            label = topArt?.name ?: topTrk?.title ?: "N",
            left = 84f,
            top = 252f,
            size = 460f,
            rotationDeg = -2f,
            borderColor = inkCol,
            shadowColor = surfaceCol,
            shadowOffset = 16f,
            fallbackBg = accentCol,
            fallbackInk = Color.parseColor("#09090B"),
            typeface = blackTypeface,
        )

        if (topTrk != null) {
            drawEditorialCover(
                canvas = canvas,
                bitmap = trkBmp,
                label = topTrk.title,
                left = 410f,
                top = 556f,
                size = 184f,
                rotationDeg = 3f,
                borderColor = inkCol,
                shadowColor = accentCol,
                shadowOffset = 10f,
                fallbackBg = surfaceCol,
                fallbackInk = surfaceInkCol,
                typeface = blackTypeface,
            )
        }

        // Coluna Lateral Direita do Hero
        val eyebrowPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            alpha = 178
            textSize = 24f
            typeface = blackTypeface
        }
        canvas.drawText("TEMPO NO FONE", 616f, 296f, eyebrowPaint)

        val minPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            textSize = 92f
            typeface = blackTypeface
        }
        val minText = NumberFormat.getIntegerInstance(Locale("pt", "BR")).format(payload.totals.totalMinutes)
        canvas.drawText(minText, 616f, 392f, minPaint)

        val eqDays = payload.totals.totalHours / 24.0
        val eqText = if (payload.periodType == "annual" || eqDays >= 1.0) {
            "MIN (${String.format(Locale("pt", "BR"), "%.1f", eqDays)} DIAS)"
        } else {
            "${String.format(Locale("pt", "BR"), "%.1f", payload.totals.totalHours)} HORAS"
        }
        val unitPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            textSize = 28f
            typeface = blackTypeface
        }
        canvas.drawText(eqText, 616f, 438f, unitPaint)

        canvas.drawRect(616f, 474f, 736f, 478f, Paint().apply { color = inkCol })

        if (payload.periodType == "annual") {
            canvas.drawText("ARQUÉTIPO", 616f, 526f, eyebrowPaint)
            val archPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = inkCol
                textSize = 34f
                typeface = blackTypeface
            }
            val archLines = TextUtils.ellipsize(payload.archetype.title.uppercase(), archPaint, 380f, TextUtils.TruncateAt.END).toString()
            canvas.drawText(archLines, 616f, 576f, archPaint)

            val eraText = "ERA ${payload.listeningAge?.averageYear ?: 2020}"
            val eraW = unitPaint.measureText(eraText) + 28f
            canvas.drawRect(616f, 606f, 616f + eraW, 654f, Paint().apply { color = accentCol })
            canvas.drawText(eraText, 630f, 640f, TextPaint(unitPaint).apply { color = Color.parseColor("#09090B") })
        } else {
            canvas.drawText("RITMO DOMINANTE", 616f, 526f, eyebrowPaint)
            val rhyPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = inkCol
                textSize = 36f
                typeface = blackTypeface
            }
            canvas.drawText(payload.rhythm.peakPeriod.period.uppercase(), 616f, 578f, rhyPaint)
            val strText = "${payload.rhythm.longestStreakDays} DIAS DE STREAK"
            val strW = unitPaint.measureText(strText) + 28f
            canvas.drawRect(616f, 606f, 616f + strW, 654f, Paint().apply { color = accentCol })
            canvas.drawText(strText, 630f, 640f, TextPaint(unitPaint).apply { color = Color.parseColor("#09090B") })
        }

        // 4. Duas Colunas Editoriais de Ranking
        canvas.drawRect(84f, 816f, 996f, 820f, Paint().apply { color = inkCol })
        val colHeaderPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            textSize = 26f
            typeface = blackTypeface
        }
        canvas.drawText("TOP ARTISTAS", 84f, 874f, colHeaderPaint)
        canvas.drawText("TOP MÚSICAS", 568f, 874f, colHeaderPaint)
        canvas.drawRect(540f, 836f, 542f, 1548f, Paint().apply { color = inkCol; alpha = 64 })

        val rankPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accentCol
            textSize = 40f
            typeface = blackTypeface
        }
        val itemPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            textSize = 32f
            typeface = blackTypeface
        }
        val subItemPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = inkCol
            alpha = 184
            textSize = 22f
            typeface = regularTypeface
        }

        payload.topArtists.take(5).forEachIndexed { idx, a ->
            val y = 954f + idx * 124f
            canvas.drawText("0${a.rank}", 84f, y, rankPaint)
            val txt = TextUtils.ellipsize(a.name, itemPaint, 340f, TextUtils.TruncateAt.END).toString()
            canvas.drawText(txt, 158f, y, itemPaint)
        }

        payload.topTracks.take(5).forEachIndexed { idx, t ->
            val y = 954f + idx * 124f
            canvas.drawText("0${t.rank}", 568f, y, rankPaint)
            val title = TextUtils.ellipsize(t.title, itemPaint, 340f, TextUtils.TruncateAt.END).toString()
            val artist = TextUtils.ellipsize(t.artistName, subItemPaint, 340f, TextUtils.TruncateAt.END).toString()
            canvas.drawText(title, 642f, y - 6f, itemPaint)
            canvas.drawText(artist, 642f, y + 26f, subItemPaint)
        }

        // 5. Faixa de Assinatura & Código Gráfico de Ingresso
        canvas.drawRect(84f, 1616f, 996f, 1812f, Paint().apply { color = surfaceCol })
        val ticketTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = surfaceInkCol
            textSize = 32f
            typeface = blackTypeface
        }
        val ticketSubPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = surfaceInkCol
            textSize = 22f
            typeface = blackTypeface
        }
        canvas.drawText("MINHA RETROSPECTIVA ${payload.periodLabel.uppercase()}", 120f, 1700f, ticketTitlePaint)
        canvas.drawText("NOCTURNUS • PLAYER PESSOAL", 120f, 1746f, ticketSubPaint)

        val bars = listOf(3, 6, 10, 3, 6, 3, 10, 6, 3, 3, 10, 6, 3, 6, 10, 3, 3, 6, 10, 3, 6, 3)
        var bx = 960f
        val barPaint = Paint().apply { color = surfaceInkCol }
        for (bw in bars.reversed()) {
            bx -= bw.toFloat()
            canvas.drawRect(bx, 1658f, bx + bw.toFloat(), 1770f, barPaint)
            bx -= 6f
        }

        val outFile = File(shareDir(context), "summary_${payload.periodKey}_${theme.id}.png")
        FileOutputStream(outFile).use { fos ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, fos)
        }
        bitmap.recycle()
        outFile
    }

    private fun drawVectorIcon(
        context: Context,
        resId: Int,
        tintColor: Int,
        left: Int,
        top: Int,
        width: Int,
        height: Int,
        targetCanvas: Canvas,
    ) {
        val drawable = ContextCompat.getDrawable(context, resId)?.mutate() ?: return
        DrawableCompat.setTint(drawable, tintColor)
        drawable.setBounds(left, top, left + width, top + height)
        drawable.draw(targetCanvas)
    }

    private fun drawEditorialCover(
        canvas: Canvas,
        bitmap: Bitmap?,
        label: String,
        left: Float,
        top: Float,
        size: Float,
        rotationDeg: Float,
        borderColor: Int,
        shadowColor: Int,
        shadowOffset: Float,
        fallbackBg: Int,
        fallbackInk: Int,
        typeface: Typeface,
    ) {
        val cx = left + size / 2f
        val cy = top + size / 2f
        val save = canvas.save()
        canvas.rotate(rotationDeg, cx, cy)

        // Sombra sólida dura
        canvas.drawRect(left + shadowOffset, top + shadowOffset, left + size + shadowOffset, top + size + shadowOffset, Paint().apply { color = shadowColor })

        val rect = RectF(left, top, left + size, top + size)
        if (bitmap != null) {
            canvas.drawBitmap(bitmap, null, rect, Paint(Paint.FILTER_BITMAP_FLAG))
        } else {
            canvas.drawRect(rect, Paint().apply { color = fallbackBg })
            val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = fallbackInk
                alpha = 56
                style = Paint.Style.STROKE
                strokeWidth = 4f
            }
            canvas.drawCircle(cx, cy, size * 0.40f, ringPaint)
            canvas.drawCircle(cx, cy, size * 0.24f, ringPaint)
            val initials = label.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2).joinToString("") { it.first().uppercaseChar().toString() }.ifEmpty { "N" }
            val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = fallbackInk
                textSize = size * 0.34f
                this.typeface = typeface
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText(initials, cx, cy + size * 0.12f, textPaint)
        }

        val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = borderColor
            style = Paint.Style.STROKE
            strokeWidth = 4f
        }
        canvas.drawRect(rect, borderPaint)
        canvas.restoreToCount(save)
    }

    private fun buildCanvasStarPath(cx: Float, cy: Float, outerR: Float, innerR: Float, points: Int): Path {
        val path = Path()
        for (i in 0 until points * 2) {
            val r = if (i % 2 == 0) outerR else innerR
            val angle = i * Math.PI / points - Math.PI / 2.0
            val x = cx + (r * cos(angle)).toFloat()
            val y = cy + (r * sin(angle)).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        return path
    }

    private fun loadCoverBitmap(url: String): Bitmap? {
        if (url.isBlank()) return null
        return try {
            val req = Request.Builder().url(url).build()
            ApiClient.okHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val bytes = resp.body?.bytes() ?: return null
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }
        } catch (_: Exception) {
            null
        }
    }

    suspend fun generateSummaryMp4(
        context: Context,
        payload: RetrospectivePayload,
        theme: PosterThemeOption = POSTER_THEME_OPTIONS.first(),
    ): File? {
        val pngFile = generateSummaryPng(context, payload, theme)
        val soundtrack = payload.soundtrack.summary ?: payload.soundtrack.topTrack ?: return null
        val streamUrl = ApiClient.streamUrl(soundtrack.trackId)
        val startMs = (soundtrack.startSeconds * 1000.0).toLong().coerceAtLeast(0L)
        val endMs = startMs + 15_000L

        val outFile = File(shareDir(context), "summary_${payload.periodKey}_${theme.id}.mp4")
        if (outFile.exists()) outFile.delete()

        return withContext(Dispatchers.Main) {
            suspendCancellableCoroutine { cont ->
                val imageMediaItem = MediaItem.Builder()
                    .setUri(Uri.fromFile(pngFile))
                    .setImageDurationMs(15_000L)
                    .build()
                val editedImage = EditedMediaItem.Builder(imageMediaItem)
                    .setFrameRate(30)
                    .build()

                val audioMediaItem = MediaItem.Builder()
                    .setUri(streamUrl)
                    .setClippingConfiguration(
                        MediaItem.ClippingConfiguration.Builder()
                            .setStartPositionMs(startMs)
                            .setEndPositionMs(endMs)
                            .build(),
                    )
                    .build()
                val editedAudio = EditedMediaItem.Builder(audioMediaItem).build()

                val composition = Composition.Builder(
                    listOf(
                        EditedMediaItemSequence.Builder(listOf(editedImage)).build(),
                        EditedMediaItemSequence.Builder(listOf(editedAudio)).build(),
                    ),
                ).build()

                val transformer = Transformer.Builder(context)
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .addListener(object : Transformer.Listener {
                        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                            if (cont.isActive) cont.resume(outFile)
                        }

                        override fun onError(
                            composition: Composition,
                            exportResult: ExportResult,
                            exportException: ExportException,
                        ) {
                            if (cont.isActive) cont.resume(null)
                        }
                    })
                    .build()

                transformer.start(composition, outFile.absolutePath)
                cont.invokeOnCancellation {
                    transformer.cancel()
                }
            }
        }
    }

    fun shareToInstagramStory(
        context: Context,
        file: File,
        mimeType: String,
    ) {
        val uri = uriForFile(context, file)
        if (!isInstagramInstalled(context)) {
            shareGeneric(context, uri, mimeType)
            return
        }

        val intent = Intent(ACTION_ADD_TO_STORY).apply {
            setDataAndType(uri, mimeType)
            putExtra("source_application", BuildConfig.META_APP_ID)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.grantUriPermission(
            INSTAGRAM_PACKAGE,
            uri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION,
        )
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            shareGeneric(context, uri, mimeType)
        }
    }

    private fun shareGeneric(context: Context, uri: Uri, mimeType: String) {
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Compartilhar Retrospectiva"))
    }

    suspend fun savePngToGallery(
        context: Context,
        payload: RetrospectivePayload,
        theme: PosterThemeOption = POSTER_THEME_OPTIONS.first(),
    ): Boolean = withContext(Dispatchers.IO) {
        try {
            val file = generateSummaryPng(context, payload, theme)
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, "nocturnus-retrospectiva-${payload.periodKey}-${theme.id}.png")
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Nocturnus")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return@withContext false
            resolver.openOutputStream(uri)?.use { out ->
                file.inputStream().use { it.copyTo(out) }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }
            true
        } catch (_: Exception) {
            false
        }
    }
}
