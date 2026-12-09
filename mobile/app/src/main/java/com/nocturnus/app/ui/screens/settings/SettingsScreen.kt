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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.ui.components.ObserveScreenRevalidation
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

private enum class SettingsSection {
    RADIO,
}

@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: SettingsViewModel = viewModel(),
) {
    ObserveScreenRevalidation(
        domains = SettingsViewModel.DOMAINS,
        onRevalidate = { viewModel.revalidateIfNeeded() },
    )
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    var selectedSection by remember { mutableStateOf<SettingsSection?>(null) }

    BackHandler(enabled = selectedSection != null) {
        selectedSection = null
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding(),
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
                                if (selectedSection != null) {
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
}
