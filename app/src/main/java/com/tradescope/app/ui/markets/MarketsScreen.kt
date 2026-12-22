package com.tradescope.app.ui.markets

import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import com.tradescope.app.ui.components.LiveDot
import com.tradescope.app.ui.components.FlashingPrice
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.tradescope.app.ads.NativeAdCard
import com.tradescope.app.ads.AdConfig
import androidx.compose.foundation.lazy.itemsIndexed
import com.tradescope.app.engine.t
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.tradescope.app.R
import com.tradescope.app.ads.BannerAd
import com.tradescope.app.data.Quote
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Fmt
import com.tradescope.app.ui.components.AssetAvatar
import com.tradescope.app.ui.components.ChangePill
import com.tradescope.app.ui.components.Dot
import com.tradescope.app.ui.components.EmptyBox
import com.tradescope.app.ui.components.PillRow
import com.tradescope.app.ui.components.Sparkline
import com.tradescope.app.ui.openAnalysis
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import java.time.DayOfWeek
import java.time.ZoneId
import java.time.ZonedDateTime

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarketsScreen(nav: NavHostController, vm: MarketsViewModel = viewModel()) {
    val ctx = LocalContext.current
    val st by vm.state.collectAsStateWithLifecycle()
    val favs by vm.store.favorites.collectAsStateWithLifecycle()
    val custom by vm.store.custom.collectAsStateWithLifecycle()
    var cat by rememberSaveable { mutableIntStateOf(0) }
    val favAssets = remember(favs, custom) { vm.store.favoriteAssets() }
    val list = remember(cat, favAssets) { assetsOf(cat, favAssets) }

    LaunchedEffect(list) { vm.load(list) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(list) { lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { vm.autoRefresh { list } } }
    LaunchedEffect(list) { lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { vm.liveLoop(list) } }

    Column(Modifier.fillMaxSize()) {
        PullToRefreshBox(
            isRefreshing = st.refreshing,
            onRefresh = { vm.load(list, manual = true) },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(
                Modifier.fillMaxSize().statusBarsPadding(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item { Header(onSearch = { nav.navigate("search") }) }
                item { MarketStatus() }
                val movers = list.mapNotNull { st.quotes[it.symbol] }.filter { it.changePct != null }
                    .sortedByDescending { kotlin.math.abs(it.changePct!!) }.take(6)
                if (movers.isNotEmpty()) {
                    item {
                        Text(t("top_movers"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 6.dp))
                    }
                    item {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(movers, key = { it.asset.symbol }) { q -> MoverCard(q) { nav.openAnalysis(ctx, q.asset) } }
                        }
                    }
                }
                item { PillRow(CATEGORIES, cat, { cat = it }, Modifier.padding(top = 6.dp)) }
                if (list.isEmpty()) {
                    item { EmptyBox(t("empty_fav_t"), t("empty_fav_s")) }
                }
                itemsIndexed(list, key = { _, a -> a.symbol }) { i, a ->
                    Column {
                        AssetRow(
                            a = a, q = st.quotes[a.symbol], failed = a.symbol in st.failed, fav = a.symbol in favs,
                            onClick = { nav.openAnalysis(ctx, a) },
                            onFav = { vm.store.toggleFavorite(a) },
                        )
                        if (list.size >= 4 && AdConfig.nativeAt(i, 3, 8)) {
                            Spacer(Modifier.height(10.dp))
                            NativeAdCard("mk_${cat}_$i")
                        }
                    }
                }
                if (st.updated > 0) item {
                    Text(t("updated_at", Fmt.time(st.updated)),
                        color = Ts.c.muted, style = MaterialTheme.typography.labelSmall, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
                }
            }
        }
        BannerAd()
    }
}

@Composable
private fun Header(onSearch: () -> Unit) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(40.dp).clip(RoundedCornerShape(12.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF1B2A5C), Color(0xFF0A0E1A)))),
                contentAlignment = Alignment.Center,
            ) {
                // Launcher artwork has a wide safe margin, so it is drawn larger than its box and clipped
                Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, modifier = Modifier.requiredSize(62.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Aupip", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(t("tagline"), color = Ts.c.muted, style = MaterialTheme.typography.labelMedium)
            }
        }
        Spacer(Modifier.height(14.dp))
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Ts.c.cardAlt).clickable(onClick = onSearch)
                .padding(horizontal = 14.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Search, null, tint = Ts.c.muted)
            Spacer(Modifier.width(10.dp))
            Text(t("search_hint"), color = Ts.c.muted, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

/** Trạng thái các phiên giao dịch theo giờ hiện tại. */
@Composable
private fun MarketStatus() {
    val now = ZonedDateTime.now(ZoneId.of("UTC"))
    val ny = now.withZoneSameInstant(ZoneId.of("America/New_York"))
    val ldn = now.withZoneSameInstant(ZoneId.of("Europe/London"))
    val tky = now.withZoneSameInstant(ZoneId.of("Asia/Tokyo"))
    val fxOpen = when (ny.dayOfWeek) {
        DayOfWeek.SATURDAY -> false
        DayOfWeek.SUNDAY -> ny.hour >= 17
        DayOfWeek.FRIDAY -> ny.hour < 17
        else -> true
    }
    fun wk(z: ZonedDateTime) = z.dayOfWeek != DayOfWeek.SATURDAY && z.dayOfWeek != DayOfWeek.SUNDAY
    val asia = fxOpen && wk(tky) && tky.hour in 8..16
    val eu = fxOpen && wk(ldn) && ldn.hour in 8..16
    val us = fxOpen && wk(ny) && ny.hour in 8..16
    val mins = ny.hour * 60 + ny.minute
    val usStock = wk(ny) && mins in (9 * 60 + 30) until (16 * 60)
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatusChip("Forex", fxOpen)
        StatusChip(t("sess_asia"), asia)
        StatusChip(t("sess_london"), eu)
        StatusChip(t("sess_ny"), us)
        StatusChip(t("us_stocks"), usStock)
        StatusChip("Crypto 24/7", true)
    }
}

@Composable
private fun StatusChip(label: String, open: Boolean) {
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(Ts.c.cardAlt).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Dot(if (open) Ts.c.bull else Ts.c.muted, 7.dp)
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = if (open) MaterialTheme.colorScheme.onSurface else Ts.c.muted)
    }
}

@Composable
private fun MoverCard(q: Quote, onClick: () -> Unit) {
    Column(
        Modifier.width(150.dp).clip(RoundedCornerShape(18.dp)).background(Ts.c.card).clickable(onClick = onClick).padding(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AssetAvatar(q.asset, 28.dp)
            Spacer(Modifier.width(8.dp))
            Text(q.asset.name, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.height(8.dp))
        Sparkline(q.spark, Modifier.fillMaxWidth().height(34.dp))
        Spacer(Modifier.height(8.dp))
        Text(Fmt.price(q.asset, q.price), style = MaterialTheme.typography.titleSmall.merge(Tnum), fontWeight = FontWeight.Bold)
        ChangePill(q.changePct, filled = false, modifier = Modifier.padding(top = 2.dp))
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun AssetRow(a: Asset, q: Quote?, failed: Boolean, fav: Boolean, onClick: () -> Unit, onFav: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Ts.c.card)
            .combinedClickable(onClick = onClick, onLongClick = onFav)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AssetAvatar(a)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(a.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(a.desc, color = Ts.c.muted, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (q != null) {
            // Sparkline only when there is room (hidden with a large system font / narrow screen)
            if (LocalDensity.current.fontScale <= 1.15f && LocalConfiguration.current.screenWidthDp >= 360)
                Sparkline(q.spark, Modifier.width(56.dp).height(28.dp))
            Spacer(Modifier.width(10.dp))
        }
        Column(horizontalAlignment = Alignment.End, modifier = Modifier.width(96.dp)) {
            when {
                q != null -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (q.live) { LiveDot(6.dp); Spacer(Modifier.width(5.dp)) }
                        FlashingPrice(Fmt.price(a, q.price), q.price, MaterialTheme.typography.titleSmall.merge(Tnum), FontWeight.Bold)
                    }
                    Spacer(Modifier.height(3.dp))
                    ChangePill(q.changePct)
                }
                failed -> Text(t("no_data"), color = Ts.c.muted, style = MaterialTheme.typography.labelSmall)
                else -> Text("…", color = Ts.c.muted)
            }
        }
        IconButton(onClick = onFav, modifier = Modifier.size(32.dp)) {
            Icon(if (fav) Icons.Rounded.Star else Icons.Rounded.StarBorder, t("favorite"),
                tint = if (fav) Ts.c.wait else Ts.c.muted, modifier = Modifier.size(20.dp))
        }
    }
}
