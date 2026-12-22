package com.tradescope.app.ui.scanner

import com.tradescope.app.ads.BannerAd
import com.tradescope.app.ads.NativeAdCard
import com.tradescope.app.ads.AdConfig
import androidx.compose.foundation.lazy.itemsIndexed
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.ads.AdManager
import com.tradescope.app.ads.AdSwitch
import com.tradescope.app.data.AnalysisService
import com.tradescope.app.data.AssetCatalog
import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.TrackedSignal
import com.tradescope.app.ui.components.AssetAvatar
import com.tradescope.app.ui.components.DivergingBar
import com.tradescope.app.ui.components.EmptyBox
import com.tradescope.app.ui.components.SegmentedTabs
import com.tradescope.app.ui.components.SmallTag
import com.tradescope.app.ui.components.TsCard
import com.tradescope.app.ui.components.VerdictBadge
import com.tradescope.app.ui.findActivity
import com.tradescope.app.ui.openAnalysis
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlin.math.abs

class ScannerViewModel : ViewModel() {
    val store = TradeScopeApp.store

    data class ScanRow(val asset: Asset, val an: Analysis)
    data class UiState(
        val running: Boolean = false,
        val done: Int = 0,
        val total: Int = 0,
        val rows: List<ScanRow> = emptyList(),
        val scanned: Long = 0,
        val signals: List<TrackedSignal> = emptyList(),
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()
    private var job: Job? = null

    fun loadSignals() {
        viewModelScope.launch {
            val s = withContext(Dispatchers.IO) { store.loadSignals() }
            _state.update { it.copy(signals = s.sortedByDescending { x -> x.reportT }) }
        }
    }

    fun scan(list: List<Asset>) {
        com.tradescope.app.Telemetry.event("scan_run", "count" to list.size)
        if (_state.value.running) return
        job = viewModelScope.launch {
            _state.update { it.copy(running = true, done = 0, total = list.size, rows = emptyList()) }
            val gate = Semaphore(3)
            val jobs = list.map { a ->
                launch {
                    gate.withPermit {
                        val res = runCatching { AnalysisService.analyze(a).first }.getOrNull()
                        if (res != null && res.ok) {
                            withContext(Dispatchers.IO) { runCatching { store.record(res); store.refreshTracked(res) } }
                            _state.update { st -> st.copy(rows = (st.rows + ScanRow(a, res)).sortedWith(rowOrder)) }
                        }
                        _state.update { it.copy(done = it.done + 1) }
                    }
                }
            }
            jobs.forEach { it.join() }
            _state.update { it.copy(running = false, scanned = System.currentTimeMillis() / 1000) }
        }
    }

    fun stop() { job?.cancel(); _state.update { it.copy(running = false) } }

    private val rowOrder = compareBy<ScanRow>(
        { if (it.an.rv?.verdict == "WAIT") 1 else 0 },
        { -abs(it.an.score?.total ?: 0.0) },
    )
}

@Composable
fun ScannerScreen(nav: NavHostController, vm: ScannerViewModel = viewModel()) {
    val st by vm.state.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    var scope by rememberSaveable { mutableIntStateOf(0) }
    val adsOn by AdSwitch.enabledFlow.collectAsStateWithLifecycle()
    var unlocked by remember(adsOn) { mutableStateOf(vm.store.unlocked) }
    var adMsg by remember { mutableStateOf<String?>(null) }
    val rewardedReady by AdManager.rewardedReady.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.loadSignals() }
    // Finished scan = natural break → frequency-capped interstitial before the user reads the results
    var wasRunning by remember { mutableStateOf(false) }
    LaunchedEffect(st.running) {
        if (wasRunning && !st.running && st.rows.isNotEmpty()) AdManager.maybeShowInterstitial(ctx.findActivity()) {}
        wasRunning = st.running
    }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
    LazyColumn(
        Modifier.weight(1f),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Text(t("tab_signals"), style = MaterialTheme.typography.headlineMedium)
            Text(t("scan_sub"), color = Ts.c.muted, style = MaterialTheme.typography.bodyMedium)
        }
        item {
            TsCard {
                SegmentedTabs(listOf(t("cat_fav"), t("scan_all")), scope, { scope = it })
                Spacer(Modifier.height(12.dp))
                val list = if (scope == 0) vm.store.favoriteAssets() else AssetCatalog.ALL
                if (scope == 1 && !unlocked) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Lock, null, tint = Ts.c.wait)
                        Spacer(Modifier.width(8.dp))
                        Text(t("unlock_info", list.size),
                            style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(onClick = {
                        val act = ctx.findActivity() ?: return@Button
                        AdManager.showRewarded(act, onReward = {
                            vm.store.unlockUntil = System.currentTimeMillis() + AdConfig.SCAN_UNLOCK_MS
                            com.tradescope.app.Telemetry.event("rewarded_unlock", "kind" to "scan")
                            unlocked = true
                        }, onUnavailable = { adMsg = t("ad_not_ready") })
                    }, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Rounded.LockOpen, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp))
                        Text(if (rewardedReady) t("watch_unlock") else t("ad_loading"))
                    }
                    adMsg?.let { Text(it, color = Ts.c.wait, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(top = 6.dp)) }
                } else {
                    Text(t("scan_count", list.size), style = MaterialTheme.typography.labelMedium, color = Ts.c.muted)
                    Spacer(Modifier.height(10.dp))
                    if (st.running) {
                        LinearProgressIndicator(progress = { if (st.total == 0) 0f else st.done.toFloat() / st.total }, modifier = Modifier.fillMaxWidth())
                        Spacer(Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(t("scanning", st.done, st.total), style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
                            OutlinedButton(onClick = { vm.stop() }) { Text(t("stop")) }
                        }
                    } else {
                        Button(onClick = { vm.scan(list) }, modifier = Modifier.fillMaxWidth(), enabled = list.isNotEmpty()) {
                            Icon(Icons.Rounded.Bolt, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text(t("scan_now"))
                        }
                    }
                }
            }
        }
        if (st.signals.isNotEmpty()) {
            item { Text(t("tracking_24h"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 6.dp)) }
            items(st.signals, key = { "sig_" + it.symbol }) { s -> SignalCard(s) { vm.store.asset(s.symbol)?.let { nav.openAnalysis(ctx, it) } } }
        }
        if (st.rows.isNotEmpty()) {
            item {
                Text(t("scan_results") + if (st.scanned > 0) " · ${Fmt.time(st.scanned)}" else "", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 6.dp))
            }
            itemsIndexed(st.rows, key = { _, r -> r.asset.symbol }) { i, r ->
                Column {
                    ResultRow(r.an) { nav.openAnalysis(ctx, r.asset) }
                    if (AdConfig.nativeAt(i, 3, 6)) { Spacer(Modifier.height(10.dp)); NativeAdCard("scan_$i") }
                }
            }
        } else if (!st.running && st.signals.isEmpty()) {
            item { EmptyBox(t("scan_empty_t"), t("scan_empty_s")) }
            item { NativeAdCard("scan_empty", media = true) }
        }
    }
    BannerAd()
    }
}

@Composable
private fun ResultRow(an: Analysis, onClick: () -> Unit) {
    val a = an.asset
    val rv = an.rv ?: return
    val sc = an.score ?: return
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Ts.c.card).clickable(onClick = onClick).padding(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AssetAvatar(a, 38.dp)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(a.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(Fmt.price(a, an.spot.price), style = MaterialTheme.typography.labelMedium.merge(Tnum), color = Ts.c.muted)
            }
            VerdictBadge(rv.verdict)
        }
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            DivergingBar(sc.total, Modifier.weight(1f))
            Spacer(Modifier.width(10.dp))
            Text(Fmt.signed(sc.total), style = MaterialTheme.typography.labelLarge.merge(Tnum), fontWeight = FontWeight.Bold,
                color = Ts.c.dir(com.tradescope.app.engine.sgn(sc.total, 0.05)))
        }
        rv.pick?.let { p ->
            Text(t(if (p.dir > 0) "zone_buy" else "zone_sell") + " ${Fmt.price(a, p.zoneLo)} – ${Fmt.price(a, p.zoneHi)} · SL ${Fmt.price(a, p.sl)} · TP2 ${Fmt.num(p.rr.getOrNull(1), 1)}R",
                style = MaterialTheme.typography.labelMedium.merge(Tnum), modifier = Modifier.padding(top = 8.dp))
        } ?: Text(sc.cls + " · " + (rv.reasons.firstOrNull() ?: ""), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted,
            maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun SignalCard(s: TrackedSignal, onClick: () -> Unit) {
    val a = TradeScopeApp.store.asset(s.symbol)
    TsCard(onClick = onClick, padding = PaddingValues(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (a != null) AssetAvatar(a, 34.dp) else Box(Modifier.size(34.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(a?.name ?: s.name, style = MaterialTheme.typography.titleSmall)
                Text(t("report_bias", Fmt.timeDate(s.reportT), com.tradescope.app.ui.components.verdictVn(s.verdict)),
                    style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
            }
            Icon(Icons.Rounded.NotificationsActive, null, tint = Ts.c.brand, modifier = Modifier.size(18.dp))
        }
        s.plans.forEach { p ->
            val stt = when {
                p.dead -> t("trk_st_dead") to Ts.c.bear
                p.confT != null -> t("trk_st_conf") to Ts.c.bull
                p.touchT != null -> t("trk_st_touch") to Ts.c.wait
                else -> t("trk_st_wait") to Ts.c.muted
            }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                SmallTag(t(if (p.dir > 0) "act_buy" else "act_sell"), Ts.c.dir(p.dir))
                Spacer(Modifier.width(8.dp))
                Text(if (a != null) "${Fmt.price(a, p.zoneLo)} – ${Fmt.price(a, p.zoneHi)}" else "", style = MaterialTheme.typography.labelMedium.merge(Tnum), modifier = Modifier.weight(1f))
                SmallTag(stt.first, stt.second)
            }
        }
    }
}
