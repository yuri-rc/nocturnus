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
import androidx.compose.ui.unit.dp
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
fun CreatePlaylistSheet(
    isCreating: Boolean = false,
    onDismiss: () -> Unit,
    onCreate: (name: String, description: String?) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var name by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var nameFocused by remember { mutableStateOf(false) }
    var descFocused by remember { mutableStateOf(false) }

    val canSubmit = name.isNotBlank() && !isCreating

    ModalBottomSheet(
        onDismissRequest = onDismiss,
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
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Nova playlist",
                    style = NocturnusTypography.titleLarge,
                    color = TextPrimary,
                )
                Box(
                    modifier = Modifier
                        .size(44.dp)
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
                        tint = TextSecondary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            Text(
                text = "Nome",
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
            )
            Spacer(modifier = Modifier.height(6.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(BackgroundBase)
                    .border(
                        width = 1.dp,
                        color = if (nameFocused) BrandPink else BorderSubtle,
                        shape = RoundedCornerShape(8.dp),
                    )
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (name.isEmpty()) {
                    Text(
                        text = "Ex.: Favoritas da madrugada",
                        style = NocturnusTypography.bodyLarge,
                        color = TextSecondary,
                    )
                }
                BasicTextField(
                    value = name,
                    onValueChange = { name = it },
                    singleLine = true,
                    textStyle = NocturnusTypography.bodyLarge.copy(color = TextPrimary),
                    cursorBrush = SolidColor(BrandPink),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { nameFocused = it.isFocused },
                )
            }

            Spacer(modifier = Modifier.height(14.dp))

            Text(
                text = "Descrição (opcional)",
                style = NocturnusTypography.bodyMedium,
                color = TextSecondary,
            )
            Spacer(modifier = Modifier.height(6.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(84.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(BackgroundBase)
                    .border(
                        width = 1.dp,
                        color = if (descFocused) BrandPink else BorderSubtle,
                        shape = RoundedCornerShape(8.dp),
                    )
                    .padding(12.dp),
                contentAlignment = Alignment.TopStart,
            ) {
                if (description.isEmpty()) {
                    Text(
                        text = "Descrição opcional",
                        style = NocturnusTypography.bodyMedium,
                        color = TextSecondary,
                    )
                }
                BasicTextField(
                    value = description,
                    onValueChange = { description = it },
                    maxLines = 3,
                    textStyle = NocturnusTypography.bodyMedium.copy(color = TextPrimary),
                    cursorBrush = SolidColor(BrandPink),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { descFocused = it.isFocused },
                )
            }

            Spacer(modifier = Modifier.height(20.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (canSubmit) BrandAccentSurface else BorderSubtle)
                    .clickable(enabled = canSubmit) {
                        onCreate(name.trim(), description.trim().takeIf { it.isNotBlank() })
                    },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (isCreating) "Criando..." else "Criar playlist",
                    style = NocturnusTypography.titleMedium,
                    color = if (canSubmit) TextPrimary else TextSecondary,
                )
            }
        }
    }
}
