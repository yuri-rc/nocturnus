package com.nocturnus.app.ui.devices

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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.ws.NocturnusWsClient
import com.nocturnus.app.ui.components.ServerConfigSheet
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.PlayButtonIconDark
import com.nocturnus.app.ui.theme.ProgressTrackDisabled
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeviceSheet(
    wsClient: NocturnusWsClient,
    onDismiss: () -> Unit,
    isServerReachable: Boolean = true,
    onServerUrlChanged: (() -> Unit)? = null,
) {
    val wsEnabled by wsClient.wsEnabled.collectAsStateWithLifecycle()
    val wsConnected by wsClient.isConnected.collectAsStateWithLifecycle()
    val deviceName by wsClient.deviceName.collectAsStateWithLifecycle()
    val sessionId by wsClient.sessionId.collectAsStateWithLifecycle()
    val role by wsClient.role.collectAsStateWithLifecycle()
    val devices by wsClient.devices.collectAsStateWithLifecycle()
    val sessions by wsClient.sessions.collectAsStateWithLifecycle()
    val currentBaseUrl by ApiClient.baseUrlFlow.collectAsStateWithLifecycle()

    var isEditingName by remember { mutableStateOf(false) }
    var draftName by remember(deviceName) { mutableStateOf(deviceName) }
    var currentSessionExpanded by remember { mutableStateOf(false) }
    var availableSessionsExpanded by remember { mutableStateOf(false) }
    var isServerSheetOpen by remember { mutableStateOf(false) }

    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val sheetShape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        dragHandle = null,
        containerColor = BackgroundBase,
        scrimColor = Color.Black.copy(alpha = 0.65f),
        shape = sheetShape,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, BorderSubtle, sheetShape),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Dispositivos",
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 16.sp,
                            color = TextPrimary,
                        ),
                    )
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(if (wsConnected) BrandPink else ProgressTrackDisabled),
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(CircleShape)
                            .clickable(
                                enabled = wsConnected,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { wsClient.getSessions() },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ArrowCounterClockwiseBold),
                            contentDescription = "Atualizar sessões",
                            tint = if (wsConnected) TextPrimary else ProgressTrackDisabled,
                            modifier = Modifier.size(18.dp),
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(CircleShape)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onDismiss,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.XBold),
                            contentDescription = "Fechar",
                            tint = TextPrimary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }

            HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 16.dp)
                    .navigationBarsPadding(),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Este dispositivo",
                        style = TextStyle(
                            fontFamily = OutfitFontFamily,
                            fontWeight = FontWeight.Medium,
                            fontSize = 15.sp,
                            color = TextPrimary,
                        ),
                    )

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Sincronização entre dispositivos",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 14.sp,
                                    color = TextPrimary,
                                ),
                            )
                            Text(
                                text = if (wsEnabled) {
                                    if (wsConnected) "Conectada ao servidor" else "Conectando..."
                                } else {
                                    "Desativada para economizar dados e bateria"
                                },
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Normal,
                                    fontSize = 12.sp,
                                    color = TextSecondary,
                                ),
                            )
                        }
                        Switch(
                            checked = wsEnabled,
                            onCheckedChange = { enabled ->
                                if (enabled) wsClient.enableAndConnect() else wsClient.disableAndDisconnect()
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = BrandPink,
                                checkedTrackColor = BrandAccentSurface,
                                checkedBorderColor = BrandPink,
                                uncheckedThumbColor = TextSecondary,
                                uncheckedTrackColor = BackgroundBase,
                                uncheckedBorderColor = BorderSubtle,
                            ),
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(SurfaceElevated),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.DeviceMobileBold),
                                contentDescription = null,
                                tint = if (wsConnected) BrandPink else TextSecondary,
                                modifier = Modifier.size(18.dp),
                            )
                        }

                        if (isEditingName) {
                            var isNameFocused by remember { mutableStateOf(false) }
                            Row(
                                modifier = Modifier.weight(1f),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(40.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(BackgroundBase)
                                        .border(
                                            width = 1.dp,
                                            color = if (isNameFocused) BrandPink else BorderSubtle,
                                            shape = RoundedCornerShape(8.dp),
                                        )
                                        .padding(horizontal = 12.dp),
                                    contentAlignment = Alignment.CenterStart,
                                ) {
                                    BasicTextField(
                                        value = draftName,
                                        onValueChange = { draftName = it },
                                        singleLine = true,
                                        textStyle = TextStyle(
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.Normal,
                                            fontSize = 14.sp,
                                            color = TextPrimary,
                                        ),
                                        cursorBrush = SolidColor(BrandPink),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .onFocusChanged { isNameFocused = it.isFocused },
                                    )
                                }

                                Box(
                                    modifier = Modifier
                                        .height(34.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(TextPrimary)
                                        .clickable(
                                            interactionSource = remember { MutableInteractionSource() },
                                            indication = null,
                                            onClick = {
                                                wsClient.setDeviceName(draftName)
                                                isEditingName = false
                                            },
                                        )
                                        .padding(horizontal = 12.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = "Salvar",
                                        style = TextStyle(
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 13.sp,
                                            color = PlayButtonIconDark,
                                        ),
                                    )
                                }

                                Box(
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .clickable(
                                            interactionSource = remember { MutableInteractionSource() },
                                            indication = null,
                                            onClick = {
                                                draftName = deviceName
                                                isEditingName = false
                                            },
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        painter = painterResource(NocturnusIcons.XBold),
                                        contentDescription = "Cancelar edição",
                                        tint = TextSecondary,
                                        modifier = Modifier.size(15.dp),
                                    )
                                }
                            }
                        } else {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = deviceName,
                                        style = TextStyle(
                                            fontFamily = OutfitFontFamily,
                                            fontWeight = FontWeight.Medium,
                                            fontSize = 14.sp,
                                            color = TextPrimary,
                                        ),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Box(
                                        modifier = Modifier
                                            .size(24.dp)
                                            .clip(CircleShape)
                                            .clickable(
                                                interactionSource = remember { MutableInteractionSource() },
                                                indication = null,
                                                onClick = {
                                                    draftName = deviceName
                                                    isEditingName = true
                                                },
                                            ),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(
                                            painter = painterResource(NocturnusIcons.PencilSimpleBold),
                                            contentDescription = "Editar nome do dispositivo",
                                            tint = TextSecondary,
                                            modifier = Modifier.size(15.dp),
                                        )
                                    }
                                }
                                Text(
                                    text = when {
                                        !wsEnabled -> "Ative a sincronização para conectar a outros dispositivos"
                                        !wsConnected -> "Servidor desconectado"
                                        sessionId != null -> "Em sessão compartilhada"
                                        else -> "Reprodução local"
                                    },
                                    style = TextStyle(
                                        fontFamily = OutfitFontFamily,
                                        fontWeight = FontWeight.Normal,
                                        fontSize = 12.sp,
                                        color = TextSecondary,
                                    ),
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(999.dp))
                            .background(SurfaceElevated)
                            .padding(4.dp),
                    ) {
                        val isPlayerRole = role == "player"
                        RolePill(
                            label = "Player",
                            iconRes = NocturnusIcons.SpeakerHighBold,
                            selected = isPlayerRole,
                            onClick = { wsClient.setRole("player") },
                            modifier = Modifier.weight(1f),
                        )
                        RolePill(
                            label = "Controle",
                            iconRes = NocturnusIcons.DeviceMobileBold,
                            selected = !isPlayerRole,
                            onClick = { wsClient.setRole("controller") },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }

                if (sessionId == null) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(40.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(if (wsConnected) TextPrimary else SurfaceElevated)
                            .clickable(
                                enabled = wsConnected,
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { wsClient.startSession() },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.BroadcastBold),
                                contentDescription = null,
                                tint = if (wsConnected) PlayButtonIconDark else TextSecondary,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = "Iniciar sessão",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    color = if (wsConnected) PlayButtonIconDark else TextSecondary,
                                ),
                            )
                        }
                    }
                } else {
                    HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

                    CollapsibleHeader(
                        title = "Nesta sessão (${devices.size})",
                        expanded = currentSessionExpanded,
                        onToggle = { currentSessionExpanded = !currentSessionExpanded },
                    )

                    if (currentSessionExpanded) {
                        if (devices.isEmpty()) {
                            Text(
                                text = "Nenhum dispositivo sincronizado",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Normal,
                                    fontSize = 12.sp,
                                    color = TextSecondary,
                                ),
                            )
                        } else {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                devices.forEach { d ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 8.dp, vertical = 8.dp),
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(36.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(SurfaceElevated),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(
                                                painter = painterResource(
                                                    if (d.role == "player") {
                                                        NocturnusIcons.SpeakerHighBold
                                                    } else {
                                                        NocturnusIcons.DeviceMobileBold
                                                    },
                                                ),
                                                contentDescription = null,
                                                tint = TextPrimary,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        }
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = d.deviceName,
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.Medium,
                                                    fontSize = 14.sp,
                                                    color = TextPrimary,
                                                ),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            Text(
                                                text = if (d.role == "player") "Player" else "Controle",
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.Normal,
                                                    fontSize = 12.sp,
                                                    color = TextSecondary,
                                                ),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(40.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(999.dp))
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { wsClient.leaveSession() },
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.SignOutBold),
                                contentDescription = null,
                                tint = TextSecondary,
                                modifier = Modifier.size(15.dp),
                            )
                            Text(
                                text = "Sair da sessão",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    color = TextPrimary,
                                ),
                            )
                        }
                    }
                }

                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

                val otherSessions = sessions.filter { it.sessionId != sessionId }
                CollapsibleHeader(
                    title = "Sessões disponíveis (${if (wsConnected) otherSessions.size else 0})",
                    expanded = availableSessionsExpanded,
                    onToggle = { availableSessionsExpanded = !availableSessionsExpanded },
                )

                if (availableSessionsExpanded) {
                    when {
                        !wsConnected -> {
                            Text(
                                text = "Conecte-se ao servidor para ver sessões",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Normal,
                                    fontSize = 12.sp,
                                    color = TextSecondary,
                                ),
                            )
                        }
                        otherSessions.isEmpty() -> {
                            Text(
                                text = "Nenhuma outra sessão ativa",
                                style = TextStyle(
                                    fontFamily = OutfitFontFamily,
                                    fontWeight = FontWeight.Normal,
                                    fontSize = 12.sp,
                                    color = TextSecondary,
                                ),
                            )
                        }
                        else -> {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                otherSessions.forEach { s ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(36.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(SurfaceElevated),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(
                                                painter = painterResource(NocturnusIcons.BroadcastBold),
                                                contentDescription = null,
                                                tint = TextPrimary,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        }

                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = s.ownerName,
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.Medium,
                                                    fontSize = 14.sp,
                                                    color = TextPrimary,
                                                ),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            val hasTrack = !s.currentTrack?.title.isNullOrBlank()
                                            Text(
                                                text = if (hasTrack) {
                                                    "${s.currentTrack!!.title} · ${s.currentTrack.artist}"
                                                } else {
                                                    "Nada tocando"
                                                },
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.Normal,
                                                    fontSize = 12.sp,
                                                    color = if (hasTrack) BrandPink else TextSecondary,
                                                ),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            Text(
                                                text = "${s.deviceCount} dispositivo(s)",
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.Normal,
                                                    fontSize = 12.sp,
                                                    color = TextSecondary,
                                                ),
                                            )
                                        }

                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(999.dp))
                                                .background(SurfaceElevated)
                                                .border(1.dp, BorderSubtle, RoundedCornerShape(999.dp))
                                                .clickable(
                                                    interactionSource = remember { MutableInteractionSource() },
                                                    indication = null,
                                                    onClick = { wsClient.joinSession(s.sessionId) },
                                                )
                                                .padding(horizontal = 14.dp, vertical = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = "Conectar",
                                                style = TextStyle(
                                                    fontFamily = OutfitFontFamily,
                                                    fontWeight = FontWeight.SemiBold,
                                                    fontSize = 13.sp,
                                                    color = TextPrimary,
                                                ),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(thickness = 1.dp, color = BorderSubtle)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(SurfaceElevated),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.LinkBold),
                            contentDescription = null,
                            tint = if (isServerReachable) BrandPink else TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Servidor",
                            style = TextStyle(
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Medium,
                                fontSize = 14.sp,
                                color = TextPrimary,
                            ),
                        )
                        Text(
                            text = currentBaseUrl.trimEnd('/'),
                            style = TextStyle(
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.Normal,
                                fontSize = 12.sp,
                                color = TextSecondary,
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(SurfaceElevated)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(999.dp))
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { isServerSheetOpen = true },
                            )
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = "Alterar",
                            style = TextStyle(
                                fontFamily = OutfitFontFamily,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                color = TextPrimary,
                            ),
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))
            }
        }
    }

    if (isServerSheetOpen) {
        ServerConfigSheet(
            onDismiss = { isServerSheetOpen = false },
            onSaved = {
                onServerUrlChanged?.invoke()
            },
        )
    }
}

@Composable
private fun RolePill(
    label: String,
    iconRes: Int,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .height(34.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(if (selected) TextPrimary else Color.Transparent)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            ),
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(iconRes),
            contentDescription = null,
            tint = if (selected) PlayButtonIconDark else TextSecondary,
            modifier = Modifier.size(15.dp),
        )
        Text(
            text = label,
            style = TextStyle(
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.SemiBold,
                fontSize = 13.sp,
                color = if (selected) PlayButtonIconDark else TextSecondary,
            ),
        )
    }
}

@Composable
private fun CollapsibleHeader(
    title: String,
    expanded: Boolean,
    onToggle: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onToggle,
            )
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = TextStyle(
                fontFamily = OutfitFontFamily,
                fontWeight = FontWeight.Medium,
                fontSize = 13.sp,
                color = TextSecondary,
            ),
        )
        Icon(
            painter = painterResource(NocturnusIcons.CaretDownBold),
            contentDescription = if (expanded) "Recolher" else "Expandir",
            tint = TextSecondary,
            modifier = Modifier
                .size(16.dp)
                .rotate(if (expanded) 180f else 0f),
        )
    }
}
