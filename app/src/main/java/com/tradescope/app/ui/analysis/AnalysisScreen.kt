package com.tradescope.app.ui.analysis

import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.IntrinsicSize
import kotlin.math.min
import kotlin.math.max
import com.tradescope.app.ui.components.LiveDot
import com.tradescope.app.ui.components.LiveBadge
import com.tradescope.app.ui.components.FlashingPrice
import com.tradescope.app.engine.Candle
import com.tradescope.app.data.plausible
import com.tradescope.app.data.Tick
import androidx.compose.material.icons.rounded.AddAlert
import com.tradescope.app.Telemetry
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import com.tradescope.app.ads.NativeAdCard
import com.tradescope.app.ads.AdManager
import com.tradescope.app.ads.AdConfig
import com.tradescope.app.engine.t
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Calculate
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.tradescope.app.MainActivity
import com.tradescope.app.ads.BannerAd
import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.MarketData
import com.tradescope.app.engine.Plan
import com.tradescope.app.engine.Tf
import com.tradescope.app.ui.components.AssetAvatar
import com.tradescope.app.ui.components.CandleChart
import com.tradescope.app.ui.components.ChangePill
import com.tradescope.app.ui.components.ChartLine
import com.tradescope.app.ui.components.ChartZone
import com.tradescope.app.ui.components.Disclaimer
import com.tradescope.app.ui.components.ErrorBox
import com.tradescope.app.ui.components.KeyValue
import com.tradescope.app.ui.components.LoadingBox
import com.tradescope.app.ui.components.PillRow
import com.tradescope.app.ui.components.ProbabilityBar
import com.tradescope.app.ui.components.ScoreGauge
import com.tradescope.app.ui.components.SegmentedTabs
import com.tradescope.app.ui.components.SmallTag
import com.tradescope.app.ui.components.StatTile
import com.tradescope.app.ui.components.TsCard
import com.tradescope.app.ui.components.VerdictBadge
import com.tradescope.app.ui.findActivity
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import kotlinx.coroutines.launch
import kotlin.math.abs

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AnalysisScreen(symbol: String, nav: NavHostController) {
    val vm: AnalysisViewModel = viewModel(key = "an_$symbol") { AnalysisViewModel(symbol) }
    val st by vm.state.collectAsStateWithLifecycle()
    val favs by vm.store.favorites.collectAsStateWithLifecycle()
    val tracked by vm.store.tracked.collectAsStateWithLifecycle()
    val a = vm.asset
    val ctx = LocalContext.current
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var calcPlan by remember { mutableStateOf<Plan?>(null) }
    val isTracked = a.symbol in tracked
    var askTrackUnlock by remember { mutableStateOf(false) }
    var showAlert by remember { mutableStateOf(false) }
    /** Level waiting for the rewarded unlock (free users keep a few price alerts). */
    var pendingAlert by remember { mutableStateOf<Double?>(null) }
    val priceAlerts by vm.store.priceAlerts.collectAsStateWithLifecycle()
    val hasAlert = priceAlerts.any { it.symbol == a.symbol }
    val liveRaw by vm.live.collectAsStateWithLifecycle()
    val spot by vm.spot.collectAsStateWithLifecycle()
    // ignore a live price that clearly belongs to another instrument (e.g. same ticker on another market)
    val live = liveRaw?.takeIf { st.analysis?.spot?.price?.let { ref -> it.plausible(ref) } ?: true }
    LaunchedEffect(live) { live?.let { com.tradescope.app.work.ForegroundAlerts.onTick(ctx.applicationContext, it) } }
    val rewardedReady by AdManager.rewardedReady.collectAsStateWithLifecycle()

    fun applyTrack(on: Boolean) {
        vm.setTracking(on)
        if (on) (ctx.findActivity() as? MainActivity)?.requestNotificationPermission()
        scope.launch { snack.showSnackbar(if (on) t("track_on") else t("track_off", a.name)) }
    }
    // Free users track a few assets; watching a rewarded ad unlocks unlimited tracking for 24 h.
    val requestTrack: (Boolean) -> Unit = { on ->
        if (on && !isTracked && tracked.size >= AdConfig.FREE_TRACK_LIMIT && !vm.store.trackUnlocked) askTrackUnlock = true
        else applyTrack(on)
    }
    fun createAlert(level: Double) {
        val an = st.analysis ?: return
        vm.store.addPriceAlert(a, level, an.spot.price)
        (ctx.findActivity() as? MainActivity)?.requestNotificationPermission()
        Telemetry.event("price_alert_add", "symbol" to a.symbol)
        scope.launch { snack.showSnackbar(t("pa_created")) }
    }
    val requestAlert: (Double) -> Unit = { level ->
        showAlert = false
        if (priceAlerts.size >= AdConfig.FREE_ALERT_LIMIT && !vm.store.trackUnlocked) pendingAlert = level
        else createAlert(level)
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                navigationIcon = { IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, t("back")) } },
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AssetAvatar(a, 34.dp)
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(a.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(a.symbol + " · " + a.type.label, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                },
                actions = {
                    IconButton(onClick = { if (st.analysis != null) showAlert = true }) {
                        Icon(Icons.Rounded.AddAlert, t("pa_title"), tint = if (hasAlert) Ts.c.brand else MaterialTheme.colorScheme.onSurface)
                    }
                    IconButton(onClick = {
                        if (st.analysis == null) return@IconButton
                        requestTrack(!isTracked)
                    }) {
                        Icon(if (isTracked) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsNone, t("track_signal"),
                            tint = if (isTracked) Ts.c.brand else MaterialTheme.colorScheme.onSurface)
                    }
                    IconButton(onClick = { vm.store.toggleFavorite(a) }) {
                        val fav = a.symbol in favs
                        Icon(if (fav) Icons.Rounded.Star else Icons.Rounded.StarBorder, t("favorite"), tint = if (fav) Ts.c.wait else MaterialTheme.colorScheme.onSurface)
                    }
                    IconButton(onClick = { vm.load() }) { Icon(Icons.Rounded.Refresh, t("reanalyze")) }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(top = pad.calculateTopPadding())) {
            Box(Modifier.weight(1f)) {
                val an = st.analysis
                when {
                    st.loading && an == null -> LoadingBox(t("analyzing", a.name))
                    an == null -> ErrorBox(st.error ?: t("analysis_failed"), onRetry = { vm.load() })
                    else -> AnalysisContent(an, st.data, st, isTracked, live, spot,
                        onTrack = requestTrack,
                        onCalc = { calcPlan = it })
                }
            }
            BannerAd(collapsible = true)
        }
    }
    if (askTrackUnlock) AlertDialog(
        onDismissRequest = { askTrackUnlock = false },
        title = { Text(t("trk_limit_t")) },
        text = { Text(t("trk_limit_s", AdConfig.FREE_TRACK_LIMIT)) },
        confirmButton = {
            TextButton(onClick = {
                askTrackUnlock = false
                val act = ctx.findActivity() ?: return@TextButton
                AdManager.showRewarded(act, onReward = {
                    vm.store.trackUnlockUntil = System.currentTimeMillis() + AdConfig.TRACK_UNLOCK_MS
                    Telemetry.event("rewarded_unlock", "kind" to "tracking")
                    applyTrack(true)
                    scope.launch { snack.showSnackbar(t("trk_unlocked")) }
                }, onUnavailable = { scope.launch { snack.showSnackbar(t("ad_not_ready")) } })
            }) { Text(if (rewardedReady) t("watch_unlock") else t("ad_loading")) }
        },
        dismissButton = { TextButton(onClick = { askTrackUnlock = false }) { Text(t("cancel")) } },
    )
    if (showAlert) st.analysis?.let { an ->
        PriceAlertDialog(an, vm.store, onCreate = requestAlert, onDismiss = { showAlert = false })
    }
    pendingAlert?.let { level ->
        AlertDialog(
            onDismissRequest = { pendingAlert = null },
            title = { Text(t("trk_limit_t")) },
            text = { Text(t("pa_limit_s", AdConfig.FREE_ALERT_LIMIT)) },
            confirmButton = {
                TextButton(onClick = {
                    pendingAlert = null
                    val act = ctx.findActivity() ?: return@TextButton
                    AdManager.showRewarded(act, onReward = {
                        vm.store.trackUnlockUntil = System.currentTimeMillis() + AdConfig.TRACK_UNLOCK_MS
                        Telemetry.event("rewarded_unlock", "kind" to "alerts")
                        createAlert(level)
                    }, onUnavailable = { scope.launch { snack.showSnackbar(t("ad_not_ready")) } })
                }) { Text(if (rewardedReady) t("watch_unlock") else t("ad_loading")) }
            },
            dismissButton = { TextButton(onClick = { pendingAlert = null }) { Text(t("cancel")) } },
        )
    }
    calcPlan?.let { p -> PositionSizeDialog(a, p, vm.store) { calcPlan = null } }
}

@Composable
private fun AnalysisContent(
    an: Analysis,
    md: MarketData?,
    st: AnalysisViewModel.UiState,
    tracked: Boolean,
    live: Tick?,
    spot: Tick?,
    onTrack: (Boolean) -> Unit,
    onCalc: (Plan) -> Unit,
) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { PriceHeader(an, st.loading, live, spot) }
        if (md != null) item { ChartCard(an, md, live) }
        item { VerdictCard(an) }
        item { PlanCard(an, tracked, onTrack, onCalc) }
        item { ScenarioCard(an) }
        item { NativeAdCard("an_mid_${an.asset.symbol}", media = true) }
        item {
            PillRow(listOf(t("tab_overview"), t("tab_score"), t("tab_mtf"), t("tab_levels"), t("tab_stats"), t("tab_risk"), t("tab_news")), tab, { tab = it },
                Modifier.padding(top = 4.dp))
        }
        when (tab) {
            0 -> overviewTab(an)
            1 -> scoreTab(an)
            2 -> mtfTab(an)
            3 -> levelsTab(an)
            4 -> statsTab(an)
            5 -> riskTab(an)
            else -> newsTab(an, st)
        }
        item { NativeAdCard("an_end_${an.asset.symbol}") }
        item { Disclaimer() }
    }
}

// ----------------------------------------------------------------------------- header
@Composable
private fun PriceHeader(an: Analysis, refreshing: Boolean, live: Tick?, spot: Tick?) {
    val s = an.spot
    val a = an.asset
    val price = live?.price ?: s.price
    // daily change follows the live price: same previous close, new price
    val prevClose = s.dayChangePct?.let { pct -> s.price / (1 + pct / 100) }
    val chg = if (live != null && prevClose != null && prevClose > 0) (price / prevClose - 1) * 100 else s.dayChangePct
    Column(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            FlashingPrice(Fmt.price(a, price), price, MaterialTheme.typography.headlineLarge.merge(Tnum))
            Spacer(Modifier.width(10.dp))
            ChangePill(chg, Modifier.padding(bottom = 6.dp))
        }
        Spacer(Modifier.height(4.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            LiveBadge(live, s.isOpen, s.stale)
            Spacer(Modifier.width(8.dp))
            val info = when {
                live != null -> listOfNotNull(
                    if (live.bid != null && live.ask != null) t("live_bidask", Fmt.price(a, live.bid), Fmt.price(a, live.ask)) else null,
                    live.source,
                ).joinToString(" · ")
                else -> (if (refreshing) t("updating") + " · " else "") + t("last_candle", Fmt.timeDate(s.lastT)) + " · ${an.source}"
            }
            Text(info, style = MaterialTheme.typography.labelSmall.merge(Tnum), color = Ts.c.muted, maxLines = 1)
        }
        if (spot != null && spot.isLive) {
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                LiveDot()
                Spacer(Modifier.width(6.dp))
                Text(t("live_spot", spot.symbol, Fmt.price(a, spot.price)), style = MaterialTheme.typography.labelMedium.merge(Tnum),
                    color = MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

// ----------------------------------------------------------------------------- chart
@Composable
private fun ChartCard(an: Analysis, md: MarketData, live: Tick?) {
    val tfs = listOf(Tf.M15, Tf.H1, Tf.H4, Tf.D1).filter { (md.frames[it]?.size ?: 0) > 20 }
    if (tfs.isEmpty()) return
    var sel by rememberSaveable { mutableIntStateOf(tfs.indexOf(Tf.H1).coerceAtLeast(0)) }
    var showPlan by rememberSaveable { mutableStateOf(true) }
    var showLiq by rememberSaveable { mutableStateOf(false) }
    val c = Ts.c
    val tf = tfs[sel.coerceIn(0, tfs.size - 1)]
    val raw = md.frames[tf].orEmpty()
    // live: the last candle moves with the price (new candle when its period starts)
    val bars = remember(raw, live?.price, live?.exchangeMs, tf) { if (live == null) raw else withLive(raw, live, tf) }
    val pick = an.rv?.pick ?: listOfNotNull(an.buy, an.sell).firstOrNull { it.ok && it.valid }
    val zones = ArrayList<ChartZone>()
    val lines = ArrayList<ChartLine>()
    if (showPlan && pick != null && pick.ok) {
        val col = c.dir(pick.dir)
        zones.add(ChartZone(pick.zoneLo, pick.zoneHi, t(if (pick.dir > 0) "zone_buy" else "zone_sell"), col))
        lines.add(ChartLine(pick.sl, "SL", c.bear))
        lines.add(ChartLine(pick.tps[0].price, "TP1", c.bull, dashed = true))
        lines.add(ChartLine(pick.tps[1].price, "TP2", c.bull, dashed = true))
    }
    if (showLiq) {
        an.liq?.above?.take(3)?.forEach { lines.add(ChartLine(it.price, it.name.substringBefore(" +").take(16), c.muted, true)) }
        an.liq?.below?.take(3)?.forEach { lines.add(ChartLine(it.price, it.name.substringBefore(" +").take(16), c.muted, true)) }
    }
    TsCard(padding = PaddingValues(12.dp)) {
        SegmentedTabs(tfs.map { it.label }, sel, { sel = it })
        Spacer(Modifier.height(10.dp))
        CandleChart(bars, an.asset, Modifier.fillMaxWidth(), lines, zones)
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            ToggleChip(t("chip_plan"), showPlan) { showPlan = !showPlan }
            Spacer(Modifier.width(8.dp))
            ToggleChip(t("chip_liq"), showLiq) { showLiq = !showLiq }
            Spacer(Modifier.weight(1f))
            Text(t("chart_hint"), style = MaterialTheme.typography.labelSmall, color = c.muted)
        }
    }
}

@Composable
private fun ToggleChip(label: String, on: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.clip(RoundedCornerShape(50)).background(if (on) Ts.c.brand.copy(alpha = 0.18f) else Ts.c.cardAlt)
            .clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 6.dp),
    ) { Text(label, style = MaterialTheme.typography.labelMedium, color = if (on) Ts.c.brand else Ts.c.muted) }
}

// ----------------------------------------------------------------------------- verdict
@Composable
private fun VerdictCard(an: Analysis) {
    val rv = an.rv ?: return
    val sc = an.score ?: return
    TsCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(t("recommendation"), style = MaterialTheme.typography.labelMedium, color = Ts.c.muted)
                Spacer(Modifier.height(6.dp))
                VerdictBadge(rv.verdict, large = true)
                Spacer(Modifier.height(10.dp))
                Text(sc.cls, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = Ts.c.dir(if (sc.total > 0.05) 1 else if (sc.total < -0.05) -1 else 0))
                Text(t("conf_cov", rv.conf, (sc.coverage * 100).toInt()), style = MaterialTheme.typography.labelMedium, color = Ts.c.muted)
            }
            ScoreGauge(sc.total, Modifier.width(150.dp).height(96.dp))
        }
        Spacer(Modifier.height(12.dp))
        HorizontalDivider(color = Ts.c.stroke)
        Spacer(Modifier.height(10.dp))
        an.summary.firstOrNull()?.let { Text(it, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium) }
        if (rv.verdict == "WAIT" && rv.reasons.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            rv.reasons.take(2).forEach { Bullet(it, Ts.c.wait) }
        } else if (rv.reasons.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            rv.reasons.forEach { Bullet(it, Ts.c.wait) }
        }
    }
}

@Composable
private fun Bullet(text: String, color: Color = Ts.c.brand) {
    Row(Modifier.padding(vertical = 3.dp)) {
        Box(Modifier.padding(top = 7.dp).size(6.dp).clip(RoundedCornerShape(3.dp)).background(color))
        Spacer(Modifier.width(8.dp))
        Text(text, style = MaterialTheme.typography.bodySmall)
    }
}

// ----------------------------------------------------------------------------- plan
@Composable
private fun PlanCard(an: Analysis, tracked: Boolean, onTrack: (Boolean) -> Unit, onCalc: (Plan) -> Unit) {
    val buy = an.buy ?: return
    val sell = an.sell ?: return
    val a = an.asset
    val pickDir = an.rv?.pick?.dir ?: if ((an.score?.total ?: 0.0) < 0) -1 else 1
    var sel by rememberSaveable { mutableIntStateOf(if (pickDir > 0) 0 else 1) }
    val p = if (sel == 0) buy else sell
    val c = Ts.c
    TsCard {
        SectionTitle2(t("trade_plan"))
        SegmentedTabs(listOf(t("plan_buy"), t("plan_sell")), sel, { sel = it })
        Spacer(Modifier.height(12.dp))
        if (!p.ok) {
            Text(p.why, color = c.muted, style = MaterialTheme.typography.bodyMedium)
        } else {
            val isPick = an.rv?.pick?.dir == p.dir
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(if (p.valid) Icons.Rounded.CheckCircle else Icons.Rounded.Error, null, tint = if (p.valid) c.bull else c.wait, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    when {
                        isPick -> t("plan_pick")
                        p.valid -> t("plan_ref")
                        else -> t("plan_bad_rr")
                    },
                    style = MaterialTheme.typography.labelLarge, color = if (isPick) c.bull else c.wait,
                )
            }
            Spacer(Modifier.height(10.dp))
            Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(c.dir(p.dir).copy(alpha = 0.10f)).padding(12.dp)) {
                Column {
                    Text(t(if (p.dir > 0) "zone_buy" else "zone_sell"), style = MaterialTheme.typography.labelMedium, color = c.muted)
                    Text("${Fmt.price(a, p.zoneLo)} – ${Fmt.price(a, p.zoneHi)}", style = MaterialTheme.typography.titleLarge.merge(Tnum), color = c.dir(p.dir))
                    Text(t("dist_from_price", Fmt.dist(a, p.dist, an.spot.price)) + " · ${p.why}", style = MaterialTheme.typography.labelSmall, color = c.muted)
                }
            }
            Spacer(Modifier.height(8.dp))
            KeyValue(t("entry_ref"), Fmt.price(a, p.entry))
            KeyValue(t("stop_loss"), "${Fmt.price(a, p.sl)}  (${Fmt.dist(a, p.risk, p.entry)})", valueColor = c.bear)
            p.tps.forEachIndexed { i, tp ->
                KeyValue(t("take_profit", i + 1), "${Fmt.price(a, tp.price)}  (${Fmt.num(p.rr.getOrNull(i), 1)}R)", valueColor = c.bull)
            }
            Text(t("targets_lbl") + " " + p.tps.joinToString(" → ") { it.name }, style = MaterialTheme.typography.labelSmall, color = c.muted)
            if (p.others.isNotEmpty()) Text(t("other_zones") + " " + p.others.joinToString("; "), style = MaterialTheme.typography.labelSmall, color = c.muted, modifier = Modifier.padding(top = 4.dp))
            Spacer(Modifier.height(10.dp))
            Text(t(if (p.dir > 0) "how_enter_buy" else "how_enter_sell"),
                style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { onCalc(p) }, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Rounded.Calculate, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)); Text(t("position_size"))
                }
                Button(
                    onClick = { onTrack(!tracked) }, modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = if (tracked) c.cardAlt else MaterialTheme.colorScheme.primary,
                        contentColor = if (tracked) MaterialTheme.colorScheme.onSurface else Color.White),
                ) {
                    Icon(if (tracked) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsNone, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp)); Text(if (tracked) t("tracking") else t("alert_me"))
                }
            }
        }
    }
}

@Composable
private fun SectionTitle2(t: String) {
    Text(t, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 10.dp))
}

// ----------------------------------------------------------------------------- scenarios
@Composable
private fun ScenarioCard(an: Analysis) {
    val sc = an.sc ?: return
    val a = an.asset
    TsCard {
        SectionTitle2(t("scenarios"))
        ProbabilityBar(sc.pBull, sc.pSide, sc.pBear)
        Spacer(Modifier.height(12.dp))
        ScenarioRow(t("sc_up"), Ts.c.bull, t("h1_close_above", Fmt.price(a, sc.bull.trigger)),
            sc.bull.targets.take(2).joinToString(" → ") { Fmt.price(a, it.price) }.ifEmpty { "—" })
        ScenarioRow(t("sc_side"), Ts.c.wait, t("range_fmt", Fmt.price(a, sc.sideLo), Fmt.price(a, sc.sideHi)), t("range_trade"))
        ScenarioRow(t("sc_down"), Ts.c.bear, t("h1_close_below", Fmt.price(a, sc.bear.trigger)),
            sc.bear.targets.take(2).joinToString(" → ") { Fmt.price(a, it.price) }.ifEmpty { "—" })
        Text(sc.basis, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun ScenarioRow(name: String, col: Color, trigger: String, target: String) {
    // Stacked (name / condition / target) so nothing gets squeezed, whatever the font size or language
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(vertical = 6.dp)) {
        Box(Modifier.width(4.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(col))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.labelLarge, color = col)
            Text(trigger, style = MaterialTheme.typography.bodySmall)
            Text(target, style = MaterialTheme.typography.labelMedium.merge(Tnum), color = Ts.c.muted)
        }
    }
}

// ----------------------------------------------------------------------------- tabs
private fun LazyListScope.overviewTab(an: Analysis) {
    item {
        TsCard {
            SectionTitle2(t("plain_view"))
            an.summary.drop(1).forEach { Bullet(it) }
        }
    }
    item {
        val s = an.spot
        val a = an.asset
        TsCard {
            SectionTitle2(t("intraday"))
            Text(s.state, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
            Text(s.control, style = MaterialTheme.typography.bodySmall, color = Ts.c.muted)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatTile(t("day_open"), Fmt.price(a, s.dailyOpen), Modifier.weight(1f))
                StatTile(t("day_high"), Fmt.price(a, s.dayHigh), Modifier.weight(1f))
                StatTile(t("day_low"), Fmt.price(a, s.dayLow), Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatTile("ADR 20", s.adr20?.let { Fmt.dist(a, it, s.price) } ?: "—", Modifier.weight(1f))
                StatTile(t("adr_used"), s.adrUsed?.let { "${it.toInt()}%" } ?: "—", Modifier.weight(1f))
                StatTile("ATR H1", s.atrH1?.let { Fmt.dist(a, it, s.price) } ?: "—", Modifier.weight(1f))
            }
            if (s.sessions.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                s.sessions.values.forEach {
                    KeyValue(t("sess_" + it.name) + if (it.done) "" else " (${t("running")})", "${Fmt.price(a, it.low)} – ${Fmt.price(a, it.high)}")
                }
            }
            s.sweeps.forEach { Bullet(it, Ts.c.wait) }
        }
    }
}

private fun LazyListScope.scoreTab(an: Analysis) {
    val sc = an.score ?: return
    item {
        TsCard {
            SectionTitle2(t("group_scores"))
            sc.groups.forEach { g ->
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(g.name, style = MaterialTheme.typography.labelLarge)
                        Text(if (g.score == null) t("no_data") else t("weight_fmt", (g.wNorm * 100).toInt(), g.n),
                            style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                    }
                    com.tradescope.app.ui.components.DivergingBar(g.score, Modifier.width(110.dp))
                    Text(Fmt.signed(g.score), style = MaterialTheme.typography.labelLarge.merge(Tnum), modifier = Modifier.width(52.dp).padding(start = 8.dp),
                        color = Ts.c.dir(com.tradescope.app.engine.sgn(g.score, 0.05)))
                }
            }
            HorizontalDivider(color = Ts.c.stroke, modifier = Modifier.padding(vertical = 8.dp))
            KeyValue(t("composite_score"), Fmt.signed(sc.total), valueColor = Ts.c.dir(com.tradescope.app.engine.sgn(sc.total, 0.05)))
            KeyValue(t("agree_against"), "${sc.agree.size} / ${sc.against.size} / ${sc.neutral.size}")
        }
    }
    items(sc.rows) { r ->
        val col = if (!r.has) Ts.c.muted else Ts.c.dir(r.sig ?: 0)
        TsCard(padding = PaddingValues(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(r.name, style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
                SmallTag(if (!r.has) t("not_scored") else when (r.sig) { 1 -> t("sig_up"); -1 -> t("sig_down"); else -> t("sig_neutral") }, col)
                if (r.has) {
                    Spacer(Modifier.width(6.dp))
                    SmallTag(t("conf_pct", (r.conf * 100).toInt()), Ts.c.muted)
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(r.why, style = MaterialTheme.typography.bodySmall, color = Ts.c.muted)
        }
    }
}

private fun LazyListScope.mtfTab(an: Analysis) {
    val tech = an.tech ?: return
    item {
        TsCard {
            SectionTitle2(t("mtf_title"))
            Row(Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                listOf(t("col_tf") to 0.7f, t("col_trend") to 1.3f, "RSI" to 0.7f, "MACD" to 0.8f, t("col_score") to 0.8f).forEach { (h, w) ->
                    Text(h, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.weight(w))
                }
            }
            tech.tfs.values.forEach { r ->
                Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(r.tf.label, style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(0.7f))
                    Box(Modifier.weight(1.3f)) {
                        if (r.ok) SmallTag(r.verdict, Ts.c.dir(r.dir)) else Text("—", color = Ts.c.muted)
                    }
                    Text(Fmt.num(r.rsi, 0), style = MaterialTheme.typography.bodySmall.merge(Tnum), modifier = Modifier.weight(0.7f),
                        color = when { (r.rsi ?: 50.0) > 70 -> Ts.c.bear; (r.rsi ?: 50.0) < 30 -> Ts.c.bull; else -> MaterialTheme.colorScheme.onSurface })
                    Text(if (r.macdS > 0) "▲" else if (r.macdS < 0) "▼" else "–", modifier = Modifier.weight(0.8f), color = Ts.c.dir(r.macdS))
                    Text(Fmt.signed(r.composite), style = MaterialTheme.typography.bodySmall.merge(Tnum), modifier = Modifier.weight(0.8f), color = Ts.c.dir(com.tradescope.app.engine.sgn(r.composite, 0.35)))
                }
            }
            Text(t("tech_composite", Fmt.signed(tech.composite)),
                style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
        }
    }
    item {
        TsCard {
            SectionTitle2(t("smc_title"))
            listOf(Tf.D1, Tf.H4, Tf.H1).forEach { tf ->
                val r = tech.tfs[tf] ?: return@forEach
                if (!r.ok) return@forEach
                KeyValue(tf.label, r.ms.trend)
                if (r.ms.seq.isNotBlank()) Text(t("swing_seq", r.ms.seq), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                r.ms.events.lastOrNull()?.let {
                    Text(t("last_event", it.type, Fmt.price(an.asset, it.level), Fmt.timeDate(it.t)), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                }
            }
            HorizontalDivider(color = Ts.c.stroke, modifier = Modifier.padding(vertical = 8.dp))
            KeyValue(t("pd_zone_h4"), t(when (tech.pdZone) { 1 -> "pd_premium"; -1 -> "pd_discount"; else -> "pd_na" }),
                valueColor = if (tech.pdZone > 0) Ts.c.bear else if (tech.pdZone < 0) Ts.c.bull else Ts.c.muted)
            if (!tech.pdPos.isNaN()) Text(t("pd_pos", (tech.pdPos * 100).toInt()) + " – " + t(if (tech.pdZone > 0) "pd_premium_hint" else "pd_discount_hint"),
                style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
            tech.fib?.let { f ->
                Spacer(Modifier.height(8.dp))
                Text(t(if (f.upLeg) "fib_up" else "fib_down", Fmt.price(an.asset, f.from.price), Fmt.price(an.asset, f.to.price)), style = MaterialTheme.typography.labelLarge)
                f.retracement.forEach { (k, v) -> KeyValue(t("fib_ret", k), Fmt.price(an.asset, v)) }
                f.extension.forEach { (k, v) -> KeyValue(t("fib_ext", k), Fmt.price(an.asset, v)) }
            }
        }
    }
}

private fun LazyListScope.levelsTab(an: Analysis) {
    val liq = an.liq ?: return
    val a = an.asset
    item {
        TsCard {
            SectionTitle2(t("liq_ladder"))
            liq.above.reversed().forEach { LevelRow(a, it.name, it.price, it.dist, an.spot.price, Ts.c.bear) }
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp).clip(RoundedCornerShape(10.dp)).background(Ts.c.brand.copy(alpha = 0.15f)).padding(10.dp)) {
                Text(t("current_price"), style = MaterialTheme.typography.labelLarge, color = Ts.c.brand, modifier = Modifier.weight(1f))
                Text(Fmt.price(a, an.spot.price), style = MaterialTheme.typography.labelLarge.merge(Tnum), color = Ts.c.brand)
            }
            liq.below.forEach { LevelRow(a, it.name, it.price, it.dist, an.spot.price, Ts.c.bull) }
            Text(t("liq_hint"),
                style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
        }
    }
    val tech = an.tech ?: return
    item {
        TsCard {
            SectionTitle2(t("ob_fvg_title"))
            val zs = (tech.obs + tech.fvgs).sortedBy { abs(it.mid - an.spot.price) }.take(10)
            if (zs.isEmpty()) Text(t("no_zones"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
            zs.forEach { z ->
                Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    SmallTag("${z.kind} ${z.tf}", Ts.c.dir(z.dir))
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text("${Fmt.price(a, z.bottom)} – ${Fmt.price(a, z.top)}", style = MaterialTheme.typography.bodySmall.merge(Tnum))
                        Text(t(if (z.dir > 0) "demand" else "supply") + " · ${Fmt.timeDate(z.t)} · " + t(if (z.mitigated) "tested" else "untested"),
                            style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                    }
                    Text(Fmt.signedDist(a, z.mid - an.spot.price, an.spot.price), style = MaterialTheme.typography.labelMedium.merge(Tnum), color = Ts.c.muted)
                }
            }
        }
    }
}

@Composable
private fun LevelRow(a: Asset, name: String, price: Double, dist: Double, ref: Double, col: Color) {
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(col))
        Spacer(Modifier.width(10.dp))
        Text(name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f), maxLines = 2)
        Column(horizontalAlignment = Alignment.End) {
            Text(Fmt.price(a, price), style = MaterialTheme.typography.labelLarge.merge(Tnum))
            Text(Fmt.signedDist(a, dist, ref), style = MaterialTheme.typography.labelSmall.merge(Tnum), color = Ts.c.muted)
        }
    }
}

private fun LazyListScope.statsTab(an: Analysis) {
    val s = an.stats
    item {
        TsCard {
            SectionTitle2(t("grp_stats"))
            if (s == null || !s.ok) {
                Text(t("no_history"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
            } else {
                s.prob1d?.let { p ->
                    Text(t("when_d1", Fmt.signed(s.signal, 1), s.n, s.years), style = MaterialTheme.typography.labelLarge)
                    Spacer(Modifier.height(8.dp))
                    Text(t("next_session"), style = MaterialTheme.typography.labelMedium, color = Ts.c.muted)
                    ProbabilityBar(p.first.toInt(), p.third.toInt(), p.second.toInt(), Modifier.padding(vertical = 6.dp))
                    s.prob5d?.let { q ->
                        Text(t("next_5"), style = MaterialTheme.typography.labelMedium, color = Ts.c.muted)
                        ProbabilityBar(q.first.toInt(), q.third.toInt(), q.second.toInt(), Modifier.padding(vertical = 6.dp))
                    }
                }
                KeyValue(t("month_up"), s.monthUp?.let { t("month_up_v", it.toInt(), s.monthN) } ?: "—")
                KeyValue(t("month_avg"), Fmt.pct(s.monthMean))
                KeyValue(t("weekday_up"), s.weekdayUp?.let { "${it.toInt()}%" } ?: "—")
            }
        }
    }
    if (s != null && s.ok) item {
        TsCard {
            SectionTitle2(t("bt_title"))
            Text(s.btRule, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
            Spacer(Modifier.height(8.dp))
            listOf(t("bt_ins") to s.btIns, t("bt_oos") to s.btOos).forEach { (n, b) ->
                Text(n, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 6.dp))
                if (b == null) Text(t("bt_few"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
                else Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                    StatTile(t("trades"), "${b.n}", Modifier.weight(1f))
                    StatTile(t("wins"), "${b.win.toInt()}%", Modifier.weight(1f))
                    StatTile(t("avg_trade"), "${Fmt.signed(b.avgR)}R", Modifier.weight(1f), color = Ts.c.dir(com.tradescope.app.engine.sgn(b.avgR)))
                    StatTile("PF", Fmt.num(b.pf), Modifier.weight(1f))
                }
            }
            Text(t("bt_note"), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
        }
    }
    val inter = an.inter
    if (inter != null && inter.ok) item {
        TsCard {
            SectionTitle2(t("row_inter"))
            Row(Modifier.fillMaxWidth().padding(bottom = 4.dp)) {
                listOf(t("col_asset") to 1.4f, t("col_5d") to 0.9f, "Corr20" to 0.8f, "Corr60" to 0.8f).forEach { (h, w) ->
                    Text(h, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.weight(w))
                }
            }
            inter.rows.forEach { r ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Text(r.name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1.4f), maxLines = 1)
                    Text(if (r.unit == "%") Fmt.pct(r.chg5) else Fmt.signed(r.chg5), style = MaterialTheme.typography.bodySmall.merge(Tnum),
                        modifier = Modifier.weight(0.9f), color = Ts.c.dir(com.tradescope.app.engine.sgn(r.chg5)))
                    Text(Fmt.signed(r.c20), style = MaterialTheme.typography.bodySmall.merge(Tnum), modifier = Modifier.weight(0.8f))
                    Text(Fmt.signed(r.c60), style = MaterialTheme.typography.bodySmall.merge(Tnum), modifier = Modifier.weight(0.8f))
                }
            }
            Text(t("driver", inter.driver), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 6.dp))
            inter.divergences.forEach { Bullet(it, Ts.c.wait) }
        }
    }
}

private fun LazyListScope.riskTab(an: Analysis) {
    val rv = an.rv ?: return
    item {
        TsCard {
            SectionTitle2(t("risks_title"))
            if (rv.risks.isEmpty()) Text(t("no_risks"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
            rv.risks.forEach { r ->
                Row(Modifier.padding(vertical = 4.dp)) {
                    Icon(Icons.Rounded.WarningAmber, null, tint = Ts.c.wait, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(r, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
    item {
        TsCard {
            SectionTitle2(t("invalid_title"))
            rv.invalid.forEach { Bullet(it, Ts.c.bear) }
        }
    }
    if (an.events.isNotEmpty()) item {
        TsCard {
            SectionTitle2(t("related_events", an.asset.currencies.joinToString("/")))
            an.events.filter { it.impact == "High" || it.impact == "Medium" }.take(12).forEach { e ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(Fmt.timeDate(e.time), style = MaterialTheme.typography.labelMedium.merge(Tnum), color = Ts.c.muted, modifier = Modifier.width(84.dp))
                    SmallTag(e.country, if (e.impact == "High") Ts.c.bear else Ts.c.wait)
                    Spacer(Modifier.width(8.dp))
                    Text(e.title, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f), maxLines = 2)
                }
            }
        }
    }
}

private fun LazyListScope.newsTab(an: Analysis, st: AnalysisViewModel.UiState) {
    if (st.newsLoading && st.news.isEmpty()) item { LoadingBox(t("loading_news")) }
    else if (st.news.isEmpty()) item { Text(t("no_news_for", an.asset.name), color = Ts.c.muted, modifier = Modifier.padding(8.dp)) }
    items(st.news) { n -> com.tradescope.app.ui.calendar.NewsCard(n) }
}

/** Last candle updated with a live price; intraday frames get a new candle when the period rolls over. */
internal fun withLive(bars: List<Candle>, live: Tick, tf: Tf): List<Candle> {
    if (bars.isEmpty()) return bars
    val last = bars.last()
    val tSec = live.exchangeMs / 1000
    val len = tf.minutes * 60L
    if (tSec < last.t) return bars
    return if (tSec < last.t + len || tf.minutes >= 1440) {
        bars.dropLast(1) + last.copy(h = max(last.h, live.price), l = min(last.l, live.price), c = live.price)
    } else {
        val start = last.t + ((tSec - last.t) / len) * len
        bars + Candle(start, last.c, max(last.c, live.price), min(last.c, live.price), live.price)
    }
}
