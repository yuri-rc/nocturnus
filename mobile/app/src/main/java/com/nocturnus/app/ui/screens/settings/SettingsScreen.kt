package com.nocturnus.app.ui.screens.settings

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.launch

private enum class SettingsSection {
    RADIO,
    RELEASES,
    SERVER,
}

@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    openServerSectionDirectly: Boolean = false,
    onServerUrlChanged: (() -> Unit)? = null,
    viewModel: SettingsViewModel = viewModel(),
) {
    if (!openServerSectionDirectly) {
        ObserveScreenRevalidation(
            domains = SettingsViewModel.DOMAINS,
            onRevalidate = { viewModel.revalidateIfNeeded() },
        )
    }
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val currentBaseUrl by ApiClient.baseUrlFlow.collectAsStateWithLifecycle()
    var selectedSection by remember(openServerSectionDirectly) {
        mutableStateOf(if (openServerSectionDirectly) SettingsSection.SERVER else null)
    }

    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }
    var releaseSearch by remember { mutableStateOf("") }
    var selectedReleaseArtistId by remember { mutableStateOf("") }
    val focusManager = LocalFocusManager.current
    val serverFocusRequester = remember { FocusRequester() }
    var serverDraft by remember(currentBaseUrl) { mutableStateOf(currentBaseUrl.trimEnd('/')) }
    var isServerFocused by remember { mutableStateOf(false) }
    var isTestingServer by remember { mutableStateOf(false) }
    var isSavingServer by remember { mutableStateOf(false) }
    var serverFeedback by remember { mutableStateOf("") }
    var serverFeedbackOk by remember { mutableStateOf(false) }

    BackHandler(enabled = selectedSection != null) {
        if (openServerSectionDirectly) {
            onBack()
        } else {
            selectedSection = null
        }
    }

    LaunchedEffect(selectedSection) {
        if (selectedSection == SettingsSection.RELEASES && state.libraryArtists.isEmpty()) {
            viewModel.loadLibraryArtists()
        }
    }

    Box(modifier = modifier.fillMaxSize().background(BackgroundBase)) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item(key = "top_bar") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = {
                                if (selectedSection != null && !openServerSectionDirectly) {
                                    selectedSection = null
                                } else {
                                    onBack()
                                }
                            },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.CaretLeftBold),
                        contentDescription = "Voltar",
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Text(
                    text = when (selectedSection) {
                        SettingsSection.RADIO -> "Rádio e recomendações"
                        SettingsSection.RELEASES -> "Radar de Lançamentos"
                        SettingsSection.SERVER -> "Servidor"
                        null -> "Configurações"
                    },
                    style = NocturnusTypography.headlineMedium,
                    color = TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        if (selectedSection == null) {
            item(key = "hub_categories") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp)),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { selectedSection = SettingsSection.RADIO },
                            )
                            .padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.BroadcastBold),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(22.dp),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "Rádio e recomendações",
                                style = NocturnusTypography.titleMedium,
                                color = TextPrimary,
                            )
                            Text(
                                text = "Artistas ocultos e preferências de mix",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Icon(
                            painter = painterResource(NocturnusIcons.CaretRightBold),
                            contentDescription = null,
                            tint = TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { selectedSection = SettingsSection.RELEASES },
                            )
                            .padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.ArrowCounterClockwiseBold),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(22.dp),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "Radar de Lançamentos",
                                style = NocturnusTypography.titleMedium,
                                color = TextPrimary,
                            )
                            Text(
                                text = "Atualização automática diária às 06:30",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Icon(
                            painter = painterResource(NocturnusIcons.CaretRightBold),
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    serverDraft = currentBaseUrl.trimEnd('/')
                                    serverFeedback = ""
                                    serverFeedbackOk = false
                                    selectedSection = SettingsSection.SERVER
                                },
                            )
                            .padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.LinkBold),
                            contentDescription = null,
                            tint = BrandPink,
                            modifier = Modifier.size(22.dp),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "Servidor",
                                style = NocturnusTypography.titleMedium,
                                color = TextPrimary,
                            )
                            Text(
                                text = currentBaseUrl.trimEnd('/'),
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Icon(
                            painter = painterResource(NocturnusIcons.CaretRightBold),
                            contentDescription = null,
                            tint = TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        } else if (selectedSection == SettingsSection.RELEASES) {
            item(key = "releases_section_header") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Verificar artista",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                    Text(
                        text = "Verificação automática diária às 06:30. Selecione um artista da biblioteca para atualizar agora.",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }

            item(key = "releases_card") {
                val filteredArtists = remember(state.libraryArtists, releaseSearch) {
                    val q = releaseSearch.trim().lowercase()
                    val list = if (q.isEmpty()) {
                        state.libraryArtists
                    } else {
                        state.libraryArtists.filter { it.name.lowercase().contains(q) }
                    }
                    list.take(50)
                }
                val selectedArtist = remember(state.libraryArtists, selectedReleaseArtistId) {
                    state.libraryArtists.firstOrNull { it.id == selectedReleaseArtistId }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (!isServerReachable) {
                        Text(
                            text = "Conecte-se ao servidor para verificar lançamentos manualmente.",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(BackgroundBase)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(10.dp))
                            .padding(horizontal = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.MagnifyingGlassBold),
                            contentDescription = null,
                            tint = TextSecondary,
                            modifier = Modifier.size(16.dp),
                        )
                        BasicTextField(
                            value = releaseSearch,
                            onValueChange = { releaseSearch = it },
                            singleLine = true,
                            textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                            cursorBrush = SolidColor(BrandPink),
                            modifier = Modifier.weight(1f),
                            decorationBox = { inner ->
                                if (releaseSearch.isEmpty()) {
                                    Text(
                                        text = "Buscar artista na biblioteca...",
                                        style = NocturnusTypography.bodyMedium,
                                        color = TextSecondary,
                                    )
                                }
                                inner()
                            },
                        )
                    }

                    when {
                        state.isLoadingArtists -> {
                            Text(
                                text = "Carregando artistas...",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                            )
                        }
                        filteredArtists.isEmpty() -> {
                            Text(
                                text = "Nenhum artista encontrado na biblioteca.",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                            )
                        }
                        else -> {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 220.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(BackgroundBase)
                                    .border(1.dp, BorderSubtle, RoundedCornerShape(10.dp))
                                    .verticalScroll(rememberScrollState()),
                            ) {
                                filteredArtists.forEachIndexed { idx, artist ->
                                    val isSelected = artist.id == selectedReleaseArtistId
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .background(if (isSelected) BrandAccentSurface else BackgroundBase)
                                            .clickable { selectedReleaseArtistId = artist.id }
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            text = artist.name,
                                            style = NocturnusTypography.bodyMedium,
                                            color = TextPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        if (isSelected) {
                                            Icon(
                                                painter = painterResource(NocturnusIcons.CheckBold),
                                                contentDescription = null,
                                                tint = BrandPink,
                                                modifier = Modifier.size(16.dp),
                                            )
                                        }
                                    }
                                    if (idx < filteredArtists.lastIndex) {
                                        HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                                    }
                                }
                            }
                        }
                    }

                    val canSync = isServerReachable && selectedArtist != null && !state.isSyncingReleases
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                            .clip(RoundedCornerShape(22.dp))
                            .background(if (canSync) SurfaceElevated else BackgroundBase)
                            .border(
                                1.dp,
                                if (canSync) BrandPink else BorderSubtle,
                                RoundedCornerShape(22.dp),
                            )
                            .alpha(if (canSync) 1f else 0.45f)
                            .clickable(enabled = canSync) {
                                selectedArtist?.let { artist ->
                                    viewModel.syncArtistReleases(artist.id) { msg ->
                                        scope.launch { snackbarHostState.showSnackbar(msg) }
                                    }
                                }
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = if (state.isSyncingReleases) "Verificando..." else "Verificar lançamentos",
                            style = NocturnusTypography.titleMedium,
                            color = TextPrimary,
                        )
                    }
                }
            }
        } else if (selectedSection == SettingsSection.SERVER) {
            item(key = "server_section_header") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Endereço do servidor",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                    Text(
                        text = "Informe o IP ou domínio e a porta do seu servidor Nocturnus (LAN ou Tailscale).",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }

            item(key = "server_form_card") {
                val normalizedDraft = ApiClient.normalizeBaseUrl(serverDraft)
                val isServerBusy = isTestingServer || isSavingServer
                val canSave = normalizedDraft != null && !isServerBusy
                val canTest = serverDraft.isNotBlank() && !isServerBusy

                fun testConnectionOnly() {
                    if (!canTest) return
                    focusManager.clearFocus()
                    scope.launch {
                        isTestingServer = true
                        serverFeedback = ""
                        serverFeedbackOk = false
                        val result = ApiClient.testConnection(serverDraft)
                        isTestingServer = false
                        result.onSuccess { normalized ->
                            serverDraft = normalized.trimEnd('/')
                            serverFeedbackOk = true
                            serverFeedback = "Servidor alcançável."
                        }.onFailure { err ->
                            serverFeedbackOk = false
                            serverFeedback = if (err is IllegalArgumentException) {
                                "Endereço inválido. Ex.: http://192.168.0.10:3000"
                            } else {
                                "Não foi possível conectar ao servidor."
                            }
                            serverFocusRequester.requestFocus()
                        }
                    }
                }

                fun saveAndConnect() {
                    if (!canSave) return
                    focusManager.clearFocus()
                    scope.launch {
                        isSavingServer = true
                        serverFeedback = ""
                        serverFeedbackOk = false
                        val result = ApiClient.testConnection(serverDraft)
                        isSavingServer = false
                        result.onSuccess { normalized ->
                            ApiClient.baseUrl = normalized
                            serverDraft = normalized.trimEnd('/')
                            serverFeedbackOk = true
                            serverFeedback = "Servidor conectado."
                            onServerUrlChanged?.invoke()
                        }.onFailure { err ->
                            serverFeedbackOk = false
                            serverFeedback = if (err is IllegalArgumentException) {
                                "Endereço inválido. Ex.: http://192.168.0.10:3000"
                            } else {
                                "Não foi possível conectar ao servidor."
                            }
                            serverFocusRequester.requestFocus()
                        }
                    }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "URL do servidor",
                            style = NocturnusTypography.labelMedium,
                            color = TextSecondary,
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(BackgroundBase)
                                .border(
                                    width = 1.dp,
                                    color = if (isServerFocused) BrandPink else BorderSubtle,
                                    shape = RoundedCornerShape(8.dp),
                                )
                                .padding(horizontal = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                painter = painterResource(NocturnusIcons.LinkBold),
                                contentDescription = null,
                                tint = if (isServerFocused) BrandPink else TextSecondary,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Box(
                                modifier = Modifier.weight(1f),
                                contentAlignment = Alignment.CenterStart,
                            ) {
                                if (serverDraft.isEmpty()) {
                                    Text(
                                        text = "http://localhost:3000",
                                        style = NocturnusTypography.bodyMedium,
                                        color = TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                BasicTextField(
                                    value = serverDraft,
                                    onValueChange = { input ->
                                        serverDraft = input
                                        if (serverFeedback.isNotEmpty()) {
                                            serverFeedback = ""
                                            serverFeedbackOk = false
                                        }
                                    },
                                    singleLine = true,
                                    textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                                    cursorBrush = SolidColor(BrandPink),
                                    keyboardOptions = KeyboardOptions(
                                        keyboardType = KeyboardType.Uri,
                                        imeAction = ImeAction.Done,
                                    ),
                                    keyboardActions = KeyboardActions(
                                        onDone = { saveAndConnect() },
                                    ),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .focusRequester(serverFocusRequester)
                                        .onFocusChanged { isServerFocused = it.isFocused },
                                )
                            }
                        }

                        if (serverFeedback.isNotEmpty()) {
                            Text(
                                text = serverFeedback,
                                style = NocturnusTypography.labelSmall,
                                color = if (serverFeedbackOk) BrandPink else TextSecondary,
                                modifier = Modifier.padding(start = 2.dp, top = 2.dp),
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(44.dp)
                                .alpha(if (canTest) 1f else 0.45f)
                                .clip(RoundedCornerShape(22.dp))
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, RoundedCornerShape(22.dp))
                                .clickable(enabled = canTest) { testConnectionOnly() },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (isTestingServer) "Testando..." else "Testar conexão",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(44.dp)
                                .alpha(if (canSave) 1f else 0.45f)
                                .clip(RoundedCornerShape(22.dp))
                                .background(Brush.horizontalGradient(listOf(BrandPink, BrandPurple)))
                                .clickable(enabled = canSave) { saveAndConnect() },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (isSavingServer) "Conectando..." else "Salvar e conectar",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        } else {
            item(key = "blocked_section_header") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Artistas ocultos",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                    Text(
                        text = "Estes artistas não aparecerão nas suas rádios nem na reprodução automática.",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
            }

            item(key = "blocked_list") {
                when {
                    state.isLoading -> {
                        Text(
                            text = "Carregando...",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                        )
                    }

                    state.blockedArtists.isEmpty() -> {
                        Text(
                            text = "Nenhum artista bloqueado.",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                        )
                    }

                    else -> {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp)),
                        ) {
                            state.blockedArtists.forEachIndexed { index, item ->
                                val isUnblocking = state.unblockingNorm == item.artistNameNorm
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 16.dp, vertical = 14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        text = item.artistName,
                                        style = NocturnusTypography.bodyLarge,
                                        color = TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier
                                            .weight(1f)
                                            .padding(end = 12.dp),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(SurfaceElevated)
                                            .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                                            .alpha(if (state.unblockingNorm == null) 1f else 0.5f)
                                            .clickable(
                                                enabled = state.unblockingNorm == null,
                                                interactionSource = remember { MutableInteractionSource() },
                                                indication = null,
                                                onClick = { viewModel.unblock(item) },
                                            )
                                            .padding(horizontal = 12.dp, vertical = 8.dp),
                                    ) {
                                        Text(
                                            text = if (isUnblocking) "Desbloqueando..." else "Desbloquear",
                                            style = NocturnusTypography.labelMedium,
                                            color = TextPrimary,
                                        )
                                    }
                                }
                                if (index < state.blockedArtists.lastIndex) {
                                    HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                                }
                            }
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }
                }
            }
        }
    }
    SnackbarHost(
        hostState = snackbarHostState,
        modifier = Modifier
            .align(Alignment.BottomCenter)
            .navigationBarsPadding()
            .padding(16.dp),
    )
    }
}
