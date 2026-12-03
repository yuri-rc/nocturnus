package com.nocturnus.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.googlefonts.Font
import androidx.compose.ui.text.googlefonts.GoogleFont
import androidx.compose.ui.unit.sp
import com.nocturnus.app.R

private val GoogleFontProvider = GoogleFont.Provider(
    providerAuthority = "com.google.android.gms.fonts",
    providerPackage = "com.google.android.gms",
    certificates = R.array.com_google_android_gms_fonts_certs
)

private val OutfitGoogleFont = GoogleFont("Outfit")

val OutfitFontFamily = FontFamily(
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.Normal
    ),
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.Medium
    ),
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.SemiBold
    ),
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.Bold
    ),
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.ExtraBold
    ),
    Font(
        googleFont = OutfitGoogleFont,
        fontProvider = GoogleFontProvider,
        weight = FontWeight.Black
    )
)

val NocturnusTypography = Typography(
    headlineLarge = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 28.sp,
        lineHeight = 34.sp
    ),
    headlineMedium = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 22.sp,
        lineHeight = 28.sp
    ),
    titleLarge = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.SemiBold,
        fontSize = 20.sp,
        lineHeight = 26.sp
    ),
    titleMedium = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Medium,
        fontSize = 14.sp,
        lineHeight = 19.sp
    ),
    labelMedium = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp
    ),
    labelSmall = TextStyle(
        fontFamily = OutfitFontFamily,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp
    )
)
