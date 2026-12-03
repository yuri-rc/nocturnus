package com.nocturnus.app.ui.screens.profiles

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.UserProfile
import com.nocturnus.app.ui.components.ConfirmDeleteDialog
import com.nocturnus.app.ui.components.ProfileAvatar
import com.nocturnus.app.ui.components.ServerConfigSheet
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.BrandPurple
import com.nocturnus.app.ui.theme.NocturnusTypography
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileSelectorScreen(
    activeProfileId: String?,
    onSelectProfile: (UserProfile) -> Unit,
    onDismiss: (() -> Unit)? = null,
    onServerUrlChanged: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    viewModel: ProfileSelectorViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    var isCreateSheetOpen by remember { mutableStateOf(false) }
    var isServerSheetOpen by remember { mutableStateOf(false) }
    var isManaging by remember { mutableStateOf(false) }
    var pendingDeleteProfile by remember { mutableStateOf<UserProfile?>(null) }
    var newName by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        if (state.profiles.isNotEmpty()) {
            viewModel.loadProfiles()
        }
    }

    if (onDismiss != null || isManaging) {
        BackHandler(enabled = !isCreateSheetOpen && pendingDeleteProfile == null) {
            if (isManaging) {
                isManaging = false
            } else {
                onDismiss?.invoke()
            }
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(BackgroundBase)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (onDismiss != null && !isManaging) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.CenterStart)
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onDismiss,
                            ),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.CaretLeftBold),
                            contentDescription = "Voltar",
                            tint = TextPrimary,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                Image(
                    painter = painterResource(NocturnusIcons.Logotype),
                    contentDescription = "Nocturnus",
                    contentScale = ContentScale.FillHeight,
                    modifier = Modifier.height(28.dp),
                )

                if (!isManaging) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.CenterEnd)
                            .size(44.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { isServerSheetOpen = true },
                            ),
                        contentAlignment = Alignment.CenterEnd,
                    ) {
                        Icon(
                            painter = painterResource(NocturnusIcons.LinkBold),
                            contentDescription = "Configurar servidor",
                            tint = TextSecondary,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            val isEmpty = !state.isLoading && !state.hasError && state.profiles.isEmpty()

            Text(
                text = when {
                    isEmpty -> "Crie seu primeiro perfil"
                    isManaging -> "Gerenciar perfis"
                    else -> "Quem está ouvindo?"
                },
                style = NocturnusTypography.headlineLarge,
                color = TextPrimary,
                textAlign = TextAlign.Center,
            )

            if (isEmpty) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "Separe seus favoritos, playlists e histórico.",
                    style = NocturnusTypography.bodyMedium,
                    color = TextSecondary,
                    textAlign = TextAlign.Center,
                )
            }

            Spacer(modifier = Modifier.height(32.dp))

            when {
                state.isLoading && state.profiles.isEmpty() -> {
                    LazyVerticalGrid(
                        columns = GridCells.Fixed(2),
                        modifier = Modifier.widthIn(max = 320.dp),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                        verticalArrangement = Arrangement.spacedBy(24.dp),
                        contentPadding = PaddingValues(bottom = 24.dp),
                    ) {
                        items(4) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(112.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(SurfaceElevated),
                                )
                                Box(
                                    modifier = Modifier
                                        .width(72.dp)
                                        .height(14.dp)
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(SurfaceElevated),
                                )
                            }
                        }
                    }
                }

                state.hasError && state.profiles.isEmpty() -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(
                            text = "Não foi possível carregar os perfis.",
                            style = NocturnusTypography.bodyMedium,
                            color = TextSecondary,
                            textAlign = TextAlign.Center,
                        )
                        Text(
                            text = "Servidor: ${ApiClient.cleanBaseUrl()}",
                            style = NocturnusTypography.labelSmall,
                            color = TextSecondary,
                            textAlign = TextAlign.Center,
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Box(
                            modifier = Modifier
                                .height(44.dp)
                                .clip(RoundedCornerShape(22.dp))
                                .background(Brush.horizontalGradient(listOf(BrandPink, BrandPurple)))
                                .clickable(onClick = { isServerSheetOpen = true })
                                .padding(horizontal = 24.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "Configurar servidor",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .height(44.dp)
                                .clip(RoundedCornerShape(22.dp))
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, RoundedCornerShape(22.dp))
                                .clickable(onClick = viewModel::loadProfiles)
                                .padding(horizontal = 20.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "Tentar novamente",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                            )
                        }
                    }
                }

                else -> {
                    LazyVerticalGrid(
                        columns = GridCells.Fixed(2),
                        modifier = Modifier
                            .widthIn(max = 320.dp)
                            .weight(1f, fill = false),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                        verticalArrangement = Arrangement.spacedBy(24.dp),
                        contentPadding = PaddingValues(bottom = 24.dp),
                    ) {
                        items(state.profiles, key = { it.id }) { profile ->
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = {
                                        if (isManaging) {
                                            pendingDeleteProfile = profile
                                        } else {
                                            onSelectProfile(profile)
                                        }
                                    },
                                ),
                            ) {
                                Box(modifier = Modifier.size(112.dp)) {
                                    ProfileAvatar(
                                        name = profile.name,
                                        colorHex = profile.color,
                                        size = 112.dp,
                                        cornerRadius = 12.dp,
                                        fontSize = 42.sp,
                                        isActive = !isManaging && activeProfileId == profile.id,
                                    )
                                    if (isManaging) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxSize()
                                                .clip(RoundedCornerShape(12.dp))
                                                .background(Color.Black.copy(alpha = 0.55f))
                                                .border(
                                                    width = 1.dp,
                                                    color = BorderSubtle,
                                                    shape = RoundedCornerShape(12.dp),
                                                ),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(
                                                painter = painterResource(NocturnusIcons.TrashBold),
                                                contentDescription = "Remover perfil",
                                                tint = TextPrimary,
                                                modifier = Modifier.size(28.dp),
                                            )
                                        }
                                    }
                                }
                                Text(
                                    text = profile.name,
                                    style = NocturnusTypography.bodyMedium,
                                    color = TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }

                        if (!isManaging) {
                            item(key = "new_profile") {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.clickable(
                                        interactionSource = remember { MutableInteractionSource() },
                                        indication = null,
                                        onClick = {
                                            newName = ""
                                            viewModel.clearCreateError()
                                            isCreateSheetOpen = true
                                        },
                                    ),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(112.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(SurfaceElevated)
                                            .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp)),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(
                                            painter = painterResource(NocturnusIcons.PlusBold),
                                            contentDescription = "Novo perfil",
                                            tint = TextSecondary,
                                            modifier = Modifier.size(32.dp),
                                        )
                                    }
                                    Text(
                                        text = "Novo perfil",
                                        style = NocturnusTypography.bodyMedium,
                                        color = TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }

                    if (state.profiles.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(16.dp))
                        Box(
                            modifier = Modifier
                                .height(40.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(SurfaceElevated)
                                .border(1.dp, BorderSubtle, RoundedCornerShape(20.dp))
                                .clickable { isManaging = !isManaging }
                                .padding(horizontal = 20.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (isManaging) "Concluir" else "Gerenciar perfis",
                                style = NocturnusTypography.bodyMedium,
                                color = TextPrimary,
                            )
                        }
                    }
                }
            }
        }
    }

    val toDelete = pendingDeleteProfile
    if (toDelete != null) {
        ConfirmDeleteDialog(
            title = "Remover perfil",
            message = "Tem certeza que deseja remover o perfil \"${toDelete.name}\"?",
            confirmLabel = "Remover",
            onDismiss = { pendingDeleteProfile = null },
            onConfirm = {
                val target = toDelete
                pendingDeleteProfile = null
                viewModel.deleteProfile(target) {
                    if (activeProfileId == target.id) {
                        ApiClient.clearActiveProfile()
                    }
                }
            },
        )
    }

    if (isCreateSheetOpen) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        var isFocused by remember { mutableStateOf(false) }

        ModalBottomSheet(
            onDismissRequest = {
                if (!state.isCreating) {
                    isCreateSheetOpen = false
                }
            },
            sheetState = sheetState,
            containerColor = SurfaceElevated,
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
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Novo perfil",
                        style = NocturnusTypography.titleLarge,
                        color = TextPrimary,
                    )
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = {
                                    if (!state.isCreating) isCreateSheetOpen = false
                                },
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

                Spacer(modifier = Modifier.height(20.dp))

                ProfileAvatar(
                    name = newName,
                    colorHex = "#521A41",
                    size = 64.dp,
                    cornerRadius = 12.dp,
                    fontSize = 24.sp,
                )

                Spacer(modifier = Modifier.height(10.dp))

                Text(
                    text = "A cor do perfil é escolhida automaticamente.",
                    style = NocturnusTypography.labelSmall,
                    color = TextSecondary,
                    textAlign = TextAlign.Center,
                )

                Spacer(modifier = Modifier.height(20.dp))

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
                    Box(modifier = Modifier.weight(1f)) {
                        if (newName.isEmpty()) {
                            Text(
                                text = "Nome do perfil",
                                style = NocturnusTypography.bodyMedium,
                                color = TextSecondary,
                            )
                        }
                        BasicTextField(
                            value = newName,
                            onValueChange = { input ->
                                if (input.length <= 32) {
                                    newName = input
                                    viewModel.clearCreateError()
                                }
                            },
                            singleLine = true,
                            textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                            cursorBrush = SolidColor(BrandPink),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(
                                onDone = {
                                    if (!state.isCreating) {
                                        viewModel.createProfile(newName) { created ->
                                            isCreateSheetOpen = false
                                            onSelectProfile(created)
                                        }
                                    }
                                },
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .onFocusChanged { isFocused = it.isFocused },
                        )
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "${newName.length}/32",
                        style = NocturnusTypography.labelSmall,
                        color = TextSecondary,
                    )
                }

                if (state.createError != null) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = state.createError ?: "",
                        style = NocturnusTypography.labelSmall,
                        color = TextSecondary,
                        modifier = Modifier.fillMaxWidth().padding(start = 8.dp),
                    )
                }

                Spacer(modifier = Modifier.height(20.dp))

                val canSubmit = newName.trim().isNotEmpty() && !state.isCreating
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .alpha(if (canSubmit) 1f else 0.45f)
                        .clip(RoundedCornerShape(24.dp))
                        .background(Brush.horizontalGradient(listOf(BrandPink, BrandPurple)))
                        .clickable(enabled = canSubmit) {
                            viewModel.createProfile(newName) { created ->
                                isCreateSheetOpen = false
                                onSelectProfile(created)
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (state.isCreating) "Criando..." else "Criar perfil",
                        style = NocturnusTypography.titleMedium,
                        color = TextPrimary,
                    )
                }
            }
        }
    }

    if (isServerSheetOpen) {
        ServerConfigSheet(
            onDismiss = { isServerSheetOpen = false },
            onSaved = {
                onServerUrlChanged?.invoke()
                viewModel.loadProfiles()
            },
        )
    }
}
