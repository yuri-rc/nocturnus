package com.nocturnus.app.ui.screens.home

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.model.HomeActivityItem
import com.nocturnus.app.data.model.RetrospectiveHighlight
import com.nocturnus.app.data.model.UserProfile
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.NocturnusCard
import com.nocturnus.app.ui.components.NocturnusCoverShape
import com.nocturnus.app.ui.components.ProfileAvatar
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.retrospective.RetrospectiveAudioPrewarmer
import com.nocturnus.app.ui.retrospective.RetrospectiveBannerCard
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.TextPrimary

@Composable
fun HomeScreen(
    onItemClick: (HomeActivityItem) -> Unit,
    onOpenRetrospective: (RetrospectiveHighlight) -> Unit = {},
    isDeviceModalOpen: Boolean = false,
    onOpenDevices: () -> Unit = {},
    activeProfile: UserProfile? = null,
    onOpenProfileSelector: () -> Unit = {},
    refreshSignal: Int = 0,
    modifier: Modifier = Modifier,
    viewModel: HomeViewModel = viewModel()
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current

    LaunchedEffect(state.retrospectiveHighlight?.periodType, state.retrospectiveHighlight?.periodKey) {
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

    LaunchedEffect(refreshSignal) {
        if (refreshSignal > 0) {
            viewModel.refresh()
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
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onOpenDevices
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.MonitorBold),
                            contentDescription = "Dispositivos",
                            tint = if (isDeviceModalOpen) BrandPink else TextPrimary,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                    if (activeProfile != null) {
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = onOpenProfileSelector
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            ProfileAvatar(
                                name = activeProfile.name,
                                colorHex = activeProfile.color,
                                size = 28.dp,
                                cornerRadius = 6.dp,
                                fontSize = 13.sp
                            )
                        }
                    }
                }
            }
        }

        val highlight = state.retrospectiveHighlight
        if (highlight != null) {
            item(key = "retrospective_banner") {
                RetrospectiveBannerCard(
                    highlight = highlight,
                    onClick = { onOpenRetrospective(highlight) },
                    modifier = Modifier.padding(horizontal = 16.dp),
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
            if (!state.isLoading &&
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
                NocturnusCard(
                    title = item.title,
                    subtitle = if (isArtist) null else item.subtitle.ifBlank { null },
                    src = item.coverPath,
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
