package com.nocturnus.app.ui.components

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nocturnus.app.data.model.DownloadTrackItem
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManualLinkSheet(
    track: DownloadTrackItem,
    isSubmitting: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (String) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var urlText by remember(track.jobId) { mutableStateOf(track.sourceUrl.orEmpty()) }
    var isFocused by remember { mutableStateOf(false) }

    val trimmed = urlText.trim()
    val isValidUrl = remember(trimmed) { isValidHttpUrl(trimmed) }
    val showValidationError = trimmed.isNotEmpty() && !isValidUrl
    val canSubmit = trimmed.isNotEmpty() && isValidUrl && !isSubmitting

    ModalBottomSheet(
        onDismissRequest = { if (!isSubmitting) onDismiss() },
        sheetState = sheetState,
        containerColor = SurfaceElevated,
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(vertical = 12.dp)
                    .width(36.dp)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(BorderSubtle),
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = 24.dp)
                .padding(bottom = 24.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Link manual",
                    style = NocturnusTypography.titleLarge,
                    color = TextPrimary,
                )
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clickable(
                            enabled = !isSubmitting,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onDismiss,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.XBold),
                        contentDescription = "Fechar",
                        tint = TextSecondary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(4.dp))

            Text(
                text = track.title,
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )

            Spacer(modifier = Modifier.height(16.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(BackgroundBase)
                    .border(
                        width = 1.dp,
                        color = if (isFocused) BrandPink else BorderSubtle,
                        shape = RoundedCornerShape(8.dp),
                    )
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (urlText.isEmpty()) {
                    Text(
                        text = "https://...",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
                BasicTextField(
                    value = urlText,
                    onValueChange = { urlText = it },
                    singleLine = true,
                    enabled = !isSubmitting,
                    textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                    cursorBrush = SolidColor(BrandPink),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { isFocused = it.isFocused },
                )
            }

            if (showValidationError) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "Informe uma URL válida começando com http:// ou https://",
                    style = NocturnusTypography.labelSmall,
                    color = BrandPink,
                )
            }

            Spacer(modifier = Modifier.height(20.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (canSubmit) BrandAccentSurface else BorderSubtle)
                    .clickable(enabled = canSubmit) { onSubmit(trimmed) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (isSubmitting) "Enviando..." else "Enviar link",
                    style = NocturnusTypography.titleMedium,
                    color = if (canSubmit) TextPrimary else TextSecondary,
                )
            }
        }
    }
}

private fun isValidHttpUrl(value: String): Boolean {
    if (value.isBlank()) return false
    val lower = value.lowercase()
    if (!lower.startsWith("http://") && !lower.startsWith("https://")) return false
    return try {
        val uri = Uri.parse(value)
        !uri.host.isNullOrBlank()
    } catch (_: Exception) {
        false
    }
}
