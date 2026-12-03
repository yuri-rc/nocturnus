package com.nocturnus.app.ui.components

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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.launch

private enum class ServerTestStatus {
    IDLE,
    OK,
    ERROR,
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServerConfigSheet(
    onDismiss: () -> Unit,
    onSaved: (normalizedUrl: String) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    var draft by remember { mutableStateOf(ApiClient.cleanBaseUrl()) }
    var isFocused by remember { mutableStateOf(false) }
    var isTesting by remember { mutableStateOf(false) }
    var testStatus by remember { mutableStateOf(ServerTestStatus.IDLE) }
    var feedbackMessage by remember { mutableStateOf("") }

    val normalizedDraft = ApiClient.normalizeBaseUrl(draft)
    val canSubmit = normalizedDraft != null && !isTesting
    val showReset = (normalizedDraft ?: draft.trim()) != ApiClient.DEFAULT_BASE_URL
    val showForceSave = testStatus == ServerTestStatus.ERROR && normalizedDraft != null

    fun runTestOnly() {
        if (isTesting || draft.isBlank()) return
        scope.launch {
            isTesting = true
            testStatus = ServerTestStatus.IDLE
            feedbackMessage = ""
            val result = ApiClient.testConnection(draft)
            isTesting = false
            result.onSuccess { normalized ->
                draft = normalized.trimEnd('/')
                testStatus = ServerTestStatus.OK
                feedbackMessage = "Servidor alcançável"
            }.onFailure { err ->
                testStatus = ServerTestStatus.ERROR
                feedbackMessage = if (err is IllegalArgumentException) {
                    "Endereço inválido. Ex.: http://192.168.0.10:3000"
                } else {
                    "Não foi possível conectar ao servidor."
                }
            }
        }
    }

    fun runSaveAndConnect() {
        if (!canSubmit) return
        scope.launch {
            isTesting = true
            testStatus = ServerTestStatus.IDLE
            feedbackMessage = ""
            val result = ApiClient.testConnection(draft)
            isTesting = false
            result.onSuccess { normalized ->
                ApiClient.baseUrl = normalized
                onSaved(normalized)
                onDismiss()
            }.onFailure { err ->
                testStatus = ServerTestStatus.ERROR
                feedbackMessage = if (err is IllegalArgumentException) {
                    "Endereço inválido. Ex.: http://192.168.0.10:3000"
                } else {
                    "Não foi possível conectar ao servidor."
                }
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = SurfaceElevated,
        scrimColor = Color.Black.copy(alpha = 0.65f),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(vertical = 10.dp)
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
                .navigationBarsPadding()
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
                    text = "Endereço do servidor",
                    style = NocturnusTypography.titleLarge,
                    color = TextPrimary,
                )
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onDismiss,
                        ),
                    contentAlignment = Alignment.CenterEnd,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.XBold),
                        contentDescription = "Fechar",
                        tint = TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            Row(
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
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.LinkBold),
                    contentDescription = null,
                    tint = if (isFocused) BrandPink else TextSecondary,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(10.dp))
                Box(
                    modifier = Modifier.weight(1f),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (draft.isEmpty()) {
                        Text(
                            text = "http://localhost:3000",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    BasicTextField(
                        value = draft,
                        onValueChange = {
                            draft = it
                            if (testStatus != ServerTestStatus.IDLE) {
                                testStatus = ServerTestStatus.IDLE
                                feedbackMessage = ""
                            }
                        },
                        singleLine = true,
                        textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                        cursorBrush = SolidColor(BrandPink),
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Done,
                            autoCorrectEnabled = false,
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { runSaveAndConnect() },
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .onFocusChanged { isFocused = it.isFocused },
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "Informe o IP ou domínio e a porta do seu servidor (LAN ou Tailscale).",
                style = NocturnusTypography.labelSmall,
                color = TextSecondary,
            )

            if (isTesting || testStatus != ServerTestStatus.IDLE) {
                Spacer(modifier = Modifier.height(12.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(BackgroundBase)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    when {
                        isTesting -> {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = BrandPink,
                            )
                            Text(
                                text = "Testando conexão...",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                            )
                        }
                        testStatus == ServerTestStatus.OK -> {
                            Icon(
                                painter = painterResource(NocturnusIcons.CheckCircleBold),
                                contentDescription = null,
                                tint = BrandPink,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = feedbackMessage,
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                            )
                        }
                        else -> {
                            Icon(
                                painter = painterResource(NocturnusIcons.WarningCircleBold),
                                contentDescription = null,
                                tint = TextSecondary,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = feedbackMessage,
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .alpha(if (canSubmit) 1f else 0.45f)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Brush.horizontalGradient(listOf(BrandPink, BrandPurple)))
                    .clickable(enabled = canSubmit, onClick = { runSaveAndConnect() }),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "Salvar e conectar",
                    style = NocturnusTypography.titleMedium,
                    color = TextPrimary,
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(44.dp)
                    .alpha(if (!isTesting && draft.isNotBlank()) 1f else 0.45f)
                    .clip(RoundedCornerShape(22.dp))
                    .background(BackgroundBase)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(22.dp))
                    .clickable(enabled = !isTesting && draft.isNotBlank(), onClick = { runTestOnly() }),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "Testar conexão",
                    style = NocturnusTypography.bodyMedium,
                    color = TextPrimary,
                )
            }

            if (showReset || showForceSave) {
                Spacer(modifier = Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (showReset) {
                        Text(
                            text = "Restaurar padrão",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            modifier = Modifier.clickable(enabled = !isTesting) {
                                ApiClient.baseUrl = ApiClient.DEFAULT_BASE_URL
                                onSaved(ApiClient.DEFAULT_BASE_URL)
                                onDismiss()
                            },
                        )
                    } else {
                        Spacer(modifier = Modifier.width(1.dp))
                    }

                    if (showForceSave && normalizedDraft != null) {
                        Text(
                            text = "Salvar mesmo assim",
                            style = NocturnusTypography.bodyMedium,
                            color = TextPrimary,
                            modifier = Modifier.clickable(enabled = !isTesting) {
                                ApiClient.baseUrl = normalizedDraft
                                onSaved(normalizedDraft)
                                onDismiss()
                            },
                        )
                    }
                }
            }
        }
    }
}
