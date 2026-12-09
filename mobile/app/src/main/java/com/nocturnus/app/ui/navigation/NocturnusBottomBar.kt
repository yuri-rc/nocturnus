package com.nocturnus.app.ui.navigation

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import com.nocturnus.app.ui.icons.NocturnusIcons
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.BorderSubtle
import com.nocturnus.app.ui.theme.BrandPink
import com.nocturnus.app.ui.theme.OutfitFontFamily
import com.nocturnus.app.ui.theme.TextPrimary
import com.nocturnus.app.ui.theme.TextSecondary

private data class BottomTab(
    val route: String,
    val label: String,
    @DrawableRes val iconRes: Int
)

private val bottomTabs = listOf(
    BottomTab(
        route = NocturnusRoutes.HOME,
        label = "Início",
        iconRes = NocturnusIcons.HouseLineBold
    ),
    BottomTab(
        route = NocturnusRoutes.SEARCH,
        label = "Buscar",
        iconRes = NocturnusIcons.MagnifyingGlassBold
    ),
    BottomTab(
        route = NocturnusRoutes.LIBRARY,
        label = "Biblioteca",
        iconRes = NocturnusIcons.PlaylistBold
    )
)

@Composable
fun NocturnusBottomBar(
    navController: NavHostController,
    currentRoute: String?,
    modifier: Modifier = Modifier
) {
    val activeTabRoute = when (currentRoute) {
        NocturnusRoutes.SEARCH,
        NocturnusRoutes.DOWNLOADS,
        NocturnusRoutes.DOWNLOAD_SESSION_DETAIL -> NocturnusRoutes.SEARCH
        NocturnusRoutes.LIBRARY,
        NocturnusRoutes.FAVORITES,
        NocturnusRoutes.PLAYLIST_DETAIL,
        NocturnusRoutes.ARTIST_DETAIL,
        NocturnusRoutes.ARTIST_FAVORITES,
        NocturnusRoutes.ARTIST_RADIO -> NocturnusRoutes.LIBRARY
        else -> NocturnusRoutes.HOME
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(BackgroundBase)
            .navigationBarsPadding()
    ) {
        HorizontalDivider(thickness = 1.dp, color = BorderSubtle)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(60.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            bottomTabs.forEach { tab ->
                val isSelected = activeTabRoute == tab.route
                val iconTint = if (isSelected) BrandPink else TextSecondary
                val labelColor = if (isSelected) TextPrimary else TextSecondary
                val labelWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium
                val interactionSource = remember { MutableInteractionSource() }

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clickable(
                            interactionSource = interactionSource,
                            indication = null
                        ) {
                            if (!isSelected) {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            } else if (currentRoute != tab.route) {
                                navController.popBackStack(tab.route, inclusive = false)
                            }
                        },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Icon(
                        painter = painterResource(tab.iconRes),
                        contentDescription = tab.label,
                        tint = iconTint,
                        modifier = Modifier.size(24.dp)
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = tab.label,
                        fontFamily = OutfitFontFamily,
                        fontSize = 12.sp,
                        fontWeight = labelWeight,
                        color = labelColor
                    )
                }
            }
        }
    }
}
