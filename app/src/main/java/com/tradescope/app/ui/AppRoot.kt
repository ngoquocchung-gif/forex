package com.tradescope.app.ui

import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
import com.tradescope.app.engine.t
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CandlestickChart
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Radar
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.ads.AdManager
import com.tradescope.app.engine.Asset
import com.tradescope.app.ui.analysis.AnalysisScreen
import com.tradescope.app.ui.calendar.CalendarNewsScreen
import com.tradescope.app.ui.markets.MarketsScreen
import com.tradescope.app.ui.markets.SearchScreen
import com.tradescope.app.ui.profile.ProfileScreen
import com.tradescope.app.ui.scanner.ScannerScreen
import com.tradescope.app.ui.theme.Ts

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("markets", "tab_markets", Icons.Rounded.CandlestickChart),
    Tab("scanner", "tab_signals", Icons.Rounded.Radar),
    Tab("calendar", "tab_calendar", Icons.Rounded.CalendarMonth),
    Tab("profile", "tab_profile", Icons.Rounded.Person),
)

fun Context.findActivity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) { if (c is Activity) return c; c = c.baseContext }
    return null
}

fun openUrl(ctx: Context, url: String) {
    AdManager.suppressNextAppOpen()
    runCatching { CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(ctx, Uri.parse(url)) }
}

private const val ANALYSIS_ROUTE = "analysis/{sym}"

/** Điều hướng tới màn phân tích. Không chèn quảng cáo ở đây: Google Play cấm quảng cáo bất ngờ khi người dùng vừa bấm mở nội dung. */
@Suppress("UNUSED_PARAMETER")
fun NavHostController.openAnalysis(ctx: Context, a: Asset) {
    TradeScopeApp.store.register(a)
    com.tradescope.app.Telemetry.event("analysis_open", "symbol" to a.symbol, "type" to a.type.name)
    navigate("analysis/${Uri.encode(a.symbol)}") { launchSingleTop = true }
}

@Composable
fun AppRoot(pendingSymbol: String?, onPendingConsumed: () -> Unit) {
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val showBar = TABS.any { it.route == route }

    // Closing an analysis = the user finished reading → natural break for a frequency-capped interstitial
    val ctx = LocalContext.current
    var lastRoute by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(route) {
        if (route == null) return@LaunchedEffect
        val closedAnalysis = lastRoute == ANALYSIS_ROUTE && route != ANALYSIS_ROUTE
        lastRoute = route
        if (closedAnalysis) AdManager.maybeShowInterstitial(ctx.findActivity()) {}
    }

    LaunchedEffect(pendingSymbol) {
        if (pendingSymbol != null) {
            nav.navigate("analysis/${Uri.encode(pendingSymbol)}") { launchSingleTop = true }
            onPendingConsumed()
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            if (showBar) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer, tonalElevation = 0.dp) {
                    TABS.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = t(tab.label)) },
                            // Labels keep one line even with a very large system font: size is capped at 1.15×
                            label = {
                                val fs = LocalDensity.current.fontScale
                                Text(
                                    t(tab.label), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                                    style = MaterialTheme.typography.labelMedium.copy(fontSize = (12f * minOf(fs, 1.15f) / fs).sp),
                                )
                            },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.primary,
                                selectedTextColor = MaterialTheme.colorScheme.primary,
                                indicatorColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f),
                                unselectedIconColor = Ts.c.muted,
                                unselectedTextColor = Ts.c.muted,
                            ),
                        )
                    }
                }
            }
        },
    ) { pad ->
        NavHost(
            navController = nav,
            startDestination = "markets",
            modifier = Modifier.padding(bottom = pad.calculateBottomPadding()),
            enterTransition = { fadeIn() },
            exitTransition = { fadeOut() },
        ) {
            composable("markets") { MarketsScreen(nav) }
            composable("scanner") { ScannerScreen(nav) }
            composable("calendar") { CalendarNewsScreen() }
            composable("profile") { ProfileScreen(nav) }
            composable("search",
                enterTransition = { slideInHorizontally { it } }, exitTransition = { slideOutHorizontally { it } }) { SearchScreen(nav) }
            composable(
                ANALYSIS_ROUTE,
                arguments = listOf(navArgument("sym") { type = NavType.StringType }),
                enterTransition = { slideInHorizontally { it } },
                popExitTransition = { slideOutHorizontally { it } },
            ) { be ->
                val sym = be.arguments?.getString("sym").orEmpty()
                AnalysisScreen(sym, nav)
            }
        }
    }
}

