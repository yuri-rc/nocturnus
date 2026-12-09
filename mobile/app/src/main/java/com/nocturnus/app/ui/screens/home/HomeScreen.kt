package com.nocturnus.app.ui.screens.home

import androidx.compose.foundation.Image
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.model.HomeActivityItem
import com.nocturnus.app.data.model.ReleaseItem
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.data.model.UserProfile
import com.nocturnus.app.data.model.WeeklyDiscovery
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCard
import com.nocturnus.app.ui.components.NocturnusCardCover
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.components.ProfileAvatar
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.retrospective.RetrospectiveAudioPrewarmer
import com.nocturnus.app.ui.retrospective.RetrospectiveBannerCard
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandAccentSurface
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    onItemClick: (HomeActivityItem) -> Unit,
    onReleaseClick: (String) -> Unit = {},
    onDiscoverWeeklyClick: () -> Unit = {},
    onOpenRetrospective: (RetrospectiveHighlight) -> Unit = {},
    onOpenSettings: () -> Unit = {},
    activeProfile: UserProfile? = null,
    onOpenProfileSelector: () -> Unit = {},
    modifier: Modifier = Modifier,
    viewModel: HomeViewModel = viewModel()
) {
    ObserveScreenRevalidation(
        domains = HomeViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isProfileMenuOpen by remember { mutableStateOf(false) }
    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }

    LaunchedEffect(isServerReachable, state.retrospectiveHighlight?.periodType, state.retrospectiveHighlight?.periodKey) {
        if (!isServerReachable) return@LaunchedEffect
        val hl = state.retrospectiveHighlight ?: return@LaunchedEffect
        try {
            val payload = AppDependencies.repository.getRetrospective(hl.periodType, hl.periodKey)
            val intro = payload?.soundtrack?.chapters?.get("M-01")
                ?: payload?.soundtrack?.chapters?.get("A-01")
                ?: payload?.soundtrack?.intro
            RetrospectiveAudioPrewarmer.warmUp(context, intro)
        } catch (_: Exception) {
        }
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
        contentPadding = PaddingValues(top = 16.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp)
    ) {
        item(key = "header") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Image(
                    painter = painterResource(NocturnusIcons.Logotype),
                    contentDescription = "Nocturnus",
                    contentScale = ContentScale.FillHeight,
                    modifier = Modifier.height(28.dp)
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (!isServerReachable) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(SurfaceElevated)
                                .border(1.dp, BrandPink, RoundedCornerShape(999.dp))
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                ) {
                                    if (AppDependencies.isOfflineInitialized) {
                                        scope.launch {
                                            val ok = AppDependencies.reachabilityMonitor.checkNow(force = true)
                                            if (ok) {
                                                AppDependencies.outboxManager.flushIfOnline()
                                                viewModel.refresh()
                                            }
                                        }
                                    }
                                }
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "Offline",
                                style = NocturnusTypography.labelMedium,
                                color = TextPrimary,
                            )
                        }
                    }
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { isProfileMenuOpen = true }
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        val profile = activeProfile
                        if (profile != null) {
                            ProfileAvatar(
                                name = profile.name,
                                colorHex = profile.color,
                                size = 28.dp,
                                cornerRadius = 6.dp,
                                fontSize = 13.sp
                            )
                        } else {
                            Icon(
                                painter = painterResource(NocturnusIcons.UserRegular),
                                contentDescription = "Conta e configurações",
                                tint = TextPrimary,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                }
            }
        }

        if (!isServerReachable && state.hasOfflineRetrospectiveAvailable) {
            item(key = "offline_retrospective_notice") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SurfaceElevated)
                        .border(1.dp, BrandPink.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.ClockBold),
                        contentDescription = null,
                        tint = BrandPink,
                        modifier = Modifier.size(22.dp),
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Você tem uma retrospectiva disponível",
                            style = NocturnusTypography.titleMedium,
                            color = TextPrimary,
                        )
                        Text(
                            text = "Fique online para ver",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                        )
                    }
                }
            }
        }

        if (!isServerReachable && state.offlineDownloadedItems.isNotEmpty()) {
            item(key = "offline_downloaded_row") {
                HomeSectionRow(
                    title = "Baixados neste dispositivo",
                    items = state.offlineDownloadedItems,
                    onItemClick = onItemClick,
                )
            }
        }

        val highlight = state.retrospectiveHighlight
        if (isServerReachable && highlight != null) {
            item(key = "retrospective_banner") {
                RetrospectiveBannerCard(
                    highlight = highlight,
                    onClick = { onOpenRetrospective(highlight) },
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        val discoverWeekly = state.discoverWeekly
        if (discoverWeekly != null) {
            item(key = "discover_weekly_card") {
                DiscoverWeeklyHomeCard(
                    discovery = discoverWeekly,
                    onClick = onDiscoverWeeklyClick,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        if (isServerReachable && state.releases.isNotEmpty()) {
            item(key = "releases_row") {
                HomeReleasesRow(
                    releases = state.releases,
                    onReleaseClick = onReleaseClick,
                    onMarkAllSeen = viewModel::markAllReleasesSeen,
                )
            }
        }

        val hasHistory = state.recentlyPlayed.isNotEmpty() || state.frequentlyPlayed.isNotEmpty()

        if (state.recentlyPlayed.isNotEmpty()) {
            item(key = "recently_played") {
                HomeSectionRow(
                    title = "Reproduzidos recentemente",
                    items = state.recentlyPlayed,
                    onItemClick = onItemClick
                )
            }
        }

        if (state.frequentlyPlayed.isNotEmpty()) {
            item(key = "frequently_played") {
                HomeSectionRow(
                    title = "Reproduzidos com frequência",
                    items = state.frequentlyPlayed,
                    onItemClick = onItemClick
                )
            }
        }

        if (!hasHistory) {
            if (state.recentAlbums.isNotEmpty()) {
                item(key = "discover_albums") {
                    HomeSectionRow(
                        title = "Adicionados recentemente",
                        items = state.recentAlbums,
                        onItemClick = onItemClick
                    )
                }
            }
            if (state.discoverArtists.isNotEmpty()) {
                item(key = "discover_artists") {
                    HomeSectionRow(
                        title = "Artistas",
                        items = state.discoverArtists,
                        onItemClick = onItemClick
                    )
                }
            }
            if (state.sharedPlaylists.isNotEmpty()) {
                item(key = "discover_shared_playlists") {
                    HomeSectionRow(
                        title = "Playlists compartilhadas",
                        items = state.sharedPlaylists,
                        onItemClick = onItemClick
                    )
                }
            }
            if (isServerReachable &&
                !state.isLoading &&
                state.recentAlbums.isEmpty() &&
                state.discoverArtists.isEmpty() &&
                state.sharedPlaylists.isEmpty()
            ) {
                item(key = "empty_home") {
                    Text(
                        text = "Sua biblioteca ainda está vazia. Use a busca para começar.",
                        fontFamily = OutfitFontFamily,
                        fontSize = 14.sp,
                        color = com.nocturnus.app.ui.theme.TextSecondary,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            } else if (!isServerReachable &&
                !state.isLoading &&
                state.offlineDownloadedItems.isEmpty()
            ) {
                item(key = "empty_home_offline") {
                    Text(
                        text = "Nenhuma música baixada neste dispositivo",
                        fontFamily = OutfitFontFamily,
                        fontSize = 14.sp,
                        color = com.nocturnus.app.ui.theme.TextSecondary,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            }
        }
    }

    if (isProfileMenuOpen) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { isProfileMenuOpen = false },
            sheetState = sheetState,
            containerColor = SurfaceElevated,
            dragHandle = {
                Box(
                    modifier = Modifier
                        .padding(top = 10.dp, bottom = 6.dp)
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
                    .padding(bottom = 16.dp),
            ) {
                if (activeProfile != null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        ProfileAvatar(
                            name = activeProfile.name,
                            colorHex = activeProfile.color,
                            size = 36.dp,
                            cornerRadius = 8.dp,
                            fontSize = 15.sp,
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = activeProfile.name,
                                style = NocturnusTypography.titleMedium,
                                color = TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "Perfil ativo",
                                style = NocturnusTypography.labelMedium,
                                color = TextSecondary,
                            )
                        }
                    }
                    HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
                    Spacer(modifier = Modifier.height(6.dp))
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            isProfileMenuOpen = false
                            onOpenSettings()
                        }
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.GearSixBold),
                        contentDescription = null,
                        tint = TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = "Configurações",
                        style = NocturnusTypography.bodyLarge,
                        color = TextPrimary,
                    )
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            isProfileMenuOpen = false
                            onOpenProfileSelector()
                        }
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.UserRegular),
                        contentDescription = null,
                        tint = TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = "Trocar perfil",
                        style = NocturnusTypography.bodyLarge,
                        color = TextPrimary,
                    )
                }
            }
        }
    }
}

@Composable
private fun HomeSectionRow(
    title: String,
    items: List<HomeActivityItem>,
    onItemClick: (HomeActivityItem) -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = title,
            fontFamily = OutfitFontFamily,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
            color = TextPrimary,
            modifier = Modifier.padding(horizontal = 16.dp)
        )
        Spacer(modifier = Modifier.height(12.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(
                items = items,
                key = { "${it.type}-${it.id}" }
            ) { item ->
                val isArtist = item.type == "artist"
                val cardSrc = if (item.type == "playlist" && item.covers.distinct().size >= 4) {
                    null
                } else {
                    item.coverPath
                }
                NocturnusCard(
                    title = item.title,
                    subtitle = if (isArtist) null else item.subtitle.ifBlank { null },
                    src = cardSrc,
                    covers = item.covers,
                    shape = if (isArtist) NocturnusCoverShape.Circle else NocturnusCoverShape.Square,
                    coverSize = 152.dp,
                    alignCenter = isArtist,
                    onClick = { onItemClick(item) }
                )
            }
        }
    }
}

@Composable
private fun HomeReleasesRow(
    releases: List<ReleaseItem>,
    onReleaseClick: (String) -> Unit,
    onMarkAllSeen: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Lançamentos",
                fontFamily = OutfitFontFamily,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = TextPrimary,
            )
            Text(
                text = "Marcar tudo como visto",
                style = NocturnusTypography.labelMedium,
                color = TextSecondary,
                modifier = Modifier
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onMarkAllSeen,
                    )
                    .padding(vertical = 4.dp, horizontal = 4.dp),
            )
        }
        Spacer(modifier = Modifier.height(12.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(
                items = releases,
                key = { "release-${it.id}" },
            ) { rel ->
                val typeLabel = when (rel.releaseType) {
                    "ep" -> "EP"
                    "single" -> "Single"
                    else -> "Álbum"
                }
                Box {
                    NocturnusCard(
                        title = rel.title,
                        subtitle = "${rel.artistName} • $typeLabel",
                        src = rel.coverUrl,
                        shape = NocturnusCoverShape.Square,
                        coverSize = 152.dp,
                        alignCenter = false,
                        onClick = { onReleaseClick(rel.id) },
                    )
                    Box(
                        modifier = Modifier
                            .padding(start = 16.dp, top = 16.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(BrandAccentSurface)
                            .border(1.dp, BrandPink, RoundedCornerShape(6.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = "NOVO",
                            style = NocturnusTypography.labelSmall,
                            color = TextPrimary,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscoverWeeklyHomeCard(
    discovery: WeeklyDiscovery,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val covers = discovery.covers
    val primarySrc = if (covers.size >= 4) null else covers.firstOrNull()
    val subtitle = if (discovery.status == "generating") {
        "Preparando novidades • ${discovery.readyCount}/${discovery.targetCount} prontas"
    } else {
        "Sua seleção semanal • Atualizada segunda"
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(
                Brush.horizontalGradient(listOf(BrandPurple, BrandAccentSurface)),
            )
            .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(modifier = Modifier.size(56.dp)) {
            if (primarySrc != null || covers.isNotEmpty()) {
                NocturnusCardCover(
                    src = primarySrc,
                    covers = covers,
                    contentDescription = "Descobertas da Semana",
                    shape = NocturnusCoverShape.Square,
                    size = 56.dp,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)),
                )
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(8.dp))
                        .background(SurfaceElevated),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painter = painterResource(NocturnusIcons.BroadcastBold),
                        contentDescription = null,
                        tint = BrandPink,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }

            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .size(20.dp)
                    .clip(CircleShape)
                    .background(BackgroundBase)
                    .border(1.5.dp, SurfaceElevated, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painter = painterResource(NocturnusIcons.BroadcastBold),
                    contentDescription = null,
                    tint = BrandPink,
                    modifier = Modifier.size(11.dp),
                )
            }
        }

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = "TODA SEGUNDA",
                style = NocturnusTypography.labelSmall,
                color = BrandPink,
                maxLines = 1,
            )
            Text(
                text = "Descobertas da Semana",
                style = NocturnusTypography.titleMedium,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                style = NocturnusTypography.labelMedium,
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
