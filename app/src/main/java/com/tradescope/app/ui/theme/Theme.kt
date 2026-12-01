package com.tradescope.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Màu ngữ nghĩa dùng riêng cho app tài chính. */
@Immutable
data class TsColors(
    val bull: Color,
    val bear: Color,
    val wait: Color,
    val muted: Color,
    val card: Color,
    val cardAlt: Color,
    val stroke: Color,
    val brand: Color,
    val brand2: Color,
    val grid: Color,
    val isDark: Boolean,
) {
    fun dir(d: Int) = if (d > 0) bull else if (d < 0) bear else wait
    fun verdict(v: String) = when (v) { "BUY" -> bull; "SELL" -> bear; else -> wait }
}

private val DarkTs = TsColors(
    bull = Color(0xFF16C784), bear = Color(0xFFF6465D), wait = Color(0xFFF5A524), muted = Color(0xFF8A94A8),
    card = Color(0xFF121A2B), cardAlt = Color(0xFF1A2337), stroke = Color(0xFF243049),
    brand = Color(0xFF4F7CFF), brand2 = Color(0xFF00D4AA), grid = Color(0x1FFFFFFF), isDark = true,
)
private val LightTs = TsColors(
    bull = Color(0xFF0E9F6E), bear = Color(0xFFE0243A), wait = Color(0xFFD98A00), muted = Color(0xFF64748B),
    card = Color(0xFFFFFFFF), cardAlt = Color(0xFFF1F4FA), stroke = Color(0xFFE2E8F0),
    brand = Color(0xFF3563F0), brand2 = Color(0xFF00A889), grid = Color(0x14000000), isDark = false,
)

val LocalTs = staticCompositionLocalOf { DarkTs }

private val DarkScheme = darkColorScheme(
    primary = Color(0xFF4F7CFF), onPrimary = Color.White,
    secondary = Color(0xFF00D4AA), onSecondary = Color(0xFF00231C),
    background = Color(0xFF0A0E1A), onBackground = Color(0xFFE6EAF2),
    surface = Color(0xFF0A0E1A), onSurface = Color(0xFFE6EAF2),
    surfaceVariant = Color(0xFF1A2337), onSurfaceVariant = Color(0xFF9AA4B8),
    surfaceContainer = Color(0xFF111827), surfaceContainerHigh = Color(0xFF162036),
    surfaceContainerLow = Color(0xFF0E1424), outline = Color(0xFF2A3650), outlineVariant = Color(0xFF1E2840),
    error = Color(0xFFF6465D),
)
private val LightScheme = lightColorScheme(
    primary = Color(0xFF3563F0), onPrimary = Color.White,
    secondary = Color(0xFF00A889), onSecondary = Color.White,
    background = Color(0xFFF5F7FB), onBackground = Color(0xFF0F172A),
    surface = Color(0xFFF5F7FB), onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFEEF2F8), onSurfaceVariant = Color(0xFF5B6678),
    surfaceContainer = Color(0xFFFFFFFF), surfaceContainerHigh = Color(0xFFF1F4FA),
    surfaceContainerLow = Color(0xFFFFFFFF), outline = Color(0xFFD5DCE8), outlineVariant = Color(0xFFE6EBF3),
    error = Color(0xFFE0243A),
)

/** Chữ số dạng bảng (căn thẳng cột giá). */
val Tnum = TextStyle(fontFeatureSettings = "tnum")

private val AppTypography = Typography().let { t ->
    t.copy(
        headlineLarge = t.headlineLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp),
        headlineMedium = t.headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
        titleLarge = t.titleLarge.copy(fontWeight = FontWeight.SemiBold),
        titleMedium = t.titleMedium.copy(fontWeight = FontWeight.SemiBold),
        labelLarge = t.labelLarge.copy(fontWeight = FontWeight.SemiBold),
    )
}

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp), small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(22.dp), extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun TradeScopeTheme(themeMode: Int = 0, content: @Composable () -> Unit) {
    val dark = when (themeMode) { 1 -> true; 2 -> false; else -> isSystemInDarkTheme() }
    CompositionLocalProvider(LocalTs provides if (dark) DarkTs else LightTs) {
        MaterialTheme(
            colorScheme = if (dark) DarkScheme else LightScheme,
            typography = AppTypography,
            shapes = AppShapes,
            content = content,
        )
    }
}

object Ts {
    val c: TsColors @Composable get() = LocalTs.current
}
