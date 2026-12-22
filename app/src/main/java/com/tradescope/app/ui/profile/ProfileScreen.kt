package com.tradescope.app.ui.profile

import androidx.compose.material.icons.rounded.Bolt
import com.tradescope.app.ui.analysis.AlertRow
import com.tradescope.app.ads.BannerAd
import com.tradescope.app.ads.NativeAdCard
import com.tradescope.app.ads.AdConfig
import androidx.compose.foundation.lazy.itemsIndexed
import com.tradescope.app.engine.t
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Policy
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.tradescope.app.BuildConfig
import com.tradescope.app.MainActivity
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.ads.AdManager
import com.tradescope.app.data.AnalysisService
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.I18n
import com.tradescope.app.engine.Journal
import com.tradescope.app.engine.JournalEntry
import com.tradescope.app.ui.components.SmallTag
import com.tradescope.app.ui.components.StatTile
import com.tradescope.app.ui.components.TsCard
import com.tradescope.app.ui.components.VerdictBadge
import com.tradescope.app.ui.findActivity
import com.tradescope.app.ui.openAnalysis
import com.tradescope.app.ui.openUrl
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class ProfileViewModel : ViewModel() {
    val store = TradeScopeApp.store

    data class UiState(val entries: List<JournalEntry> = emptyList(), val stats: Journal.Stats? = null, val grading: Boolean = false)

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            val list = withContext(Dispatchers.IO) { store.journal() }
            _state.update { it.copy(entries = list.reversed(), stats = Journal.stats(list)) }
        }
    }

    /** Chấm kết quả các báo cáo chưa xong bằng giá thật (M15). */
    fun grade() {
        if (_state.value.grading) return
        _state.update { it.copy(grading = true) }
        viewModelScope.launch {
            val list = withContext(Dispatchers.IO) { store.journal() }
            val now = System.currentTimeMillis() / 1000
            val todo = list.filter { !it.done }
            for ((sym, group) in todo.groupBy { it.symbol }) {
                val start = group.minOf { it.t }
                val bars = AnalysisService.barsSince(sym, start)
                if (bars.isEmpty()) continue
                withContext(Dispatchers.Default) { group.forEach { Journal.grade(it, bars, now) } }
            }
            val saved = withContext(Dispatchers.IO) { store.mergeJournal(list) }
            _state.update { it.copy(entries = saved.reversed(), stats = Journal.stats(saved), grading = false) }
        }
    }

    fun clear() {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { store.clearJournal() }
            load()
        }
    }
}

@Composable
fun ProfileScreen(nav: NavHostController, vm: ProfileViewModel = viewModel()) {
    val st by vm.state.collectAsStateWithLifecycle()
    val settings by vm.store.settings.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    var confirmClear by remember { mutableStateOf(false) }
    var showAbout by remember { mutableStateOf(false) }
    var showLang by remember { mutableStateOf(false) }
    var versionTaps by remember { mutableStateOf(0) }
    val priceAlerts by vm.store.priceAlerts.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.load(); vm.grade() }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
    LazyColumn(
        Modifier.weight(1f),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { Text(t("tab_profile"), style = MaterialTheme.typography.headlineMedium) }
        item { PremiumCard() }
        item {
            val s = st.stats
            TsCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(t("perf_title"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    if (st.grading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else IconButton(onClick = { vm.grade() }) { Icon(Icons.Rounded.Refresh, t("regrade")) }
                }
                Text(t("perf_sub"),
                    style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatTile(t("win_rate"), s?.win?.let { "${it.toInt()}%" } ?: "—", Modifier.weight(1f), sub = t("closed_trades", s?.trades ?: 0))
                    StatTile(t("avg_trade"), s?.avgR?.let { Fmt.signed(it) + "R" } ?: "—", Modifier.weight(1f),
                        color = Ts.c.dir(com.tradescope.app.engine.sgn(s?.avgR)))
                    StatTile(t("total"), s?.totalR?.let { Fmt.signed(it, 1) + "R" } ?: "—", Modifier.weight(1f),
                        color = Ts.c.dir(com.tradescope.app.engine.sgn(s?.totalR)))
                }
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatTile(t("dir_acc"), s?.dirAcc?.let { "${it.toInt()}%" } ?: "—", Modifier.weight(1f), sub = t("dir_acc_sub", s?.dirN ?: 0))
                    StatTile(t("reports"), "${s?.total ?: 0}", Modifier.weight(1f), sub = t("reports_sub", s?.buy ?: 0, s?.sell ?: 0, s?.wait ?: 0))
                }
                if ((s?.trades ?: 0) < 30) Text(t("need_30"),
                    style = MaterialTheme.typography.labelSmall, color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
            }
        }
        item { Text(t("pa_active"), style = MaterialTheme.typography.titleMedium) }
        if (priceAlerts.isEmpty()) item {
            Text(t("pa_none"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
        }
        items(priceAlerts, key = { "pa${it.id}" }) { al ->
            val asset = vm.store.asset(al.symbol)
            AlertRow(
                levelText = asset?.let { Fmt.price(it, al.level) } ?: al.level.toString(), above = al.above,
                title = asset?.name ?: al.symbol,
                onClick = { asset?.let { nav.openAnalysis(ctx, it) } },
                onDelete = { vm.store.removePriceAlert(al.id) },
            )
        }
        item { Text(t("journal"), style = MaterialTheme.typography.titleMedium) }
        if (st.entries.isEmpty()) item {
            Text(t("journal_empty"), color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
        }
        if (st.entries.size < 2) item { NativeAdCard("journal_top") }
        itemsIndexed(st.entries.take(50), key = { _, e -> e.id }) { i, e ->
            Column {
                JournalRow(e) { vm.store.asset(e.symbol)?.let { nav.openAnalysis(ctx, it) } }
                if (AdConfig.nativeAt(i, 2, 10)) { Spacer(Modifier.height(12.dp)); NativeAdCard("journal_$i") }
            }
        }
        item { Text(t("settings"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp)) }
        item {
            TsCard(padding = PaddingValues(vertical = 4.dp)) {
                SettingRow(Icons.Rounded.Translate, t("language"), if (settings.lang.isBlank()) t("lang_system") + " · " + I18n.lang.native else I18n.lang.native) {
                    showLang = true
                }
                Divider()
                SettingRow(Icons.Rounded.DarkMode, t("appearance"), listOf(t("th_system"), t("th_dark"), t("th_light"))[settings.theme]) {
                    vm.store.updateSettings { it.copy(theme = (it.theme + 1) % 3) }
                }
                Divider()
                SwitchRow(Icons.Rounded.Language, t("news_english"), t("news_english_s"), settings.newsEnglish) { on ->
                    vm.store.updateSettings { it.copy(newsEnglish = on) }
                }
                Divider()
                SwitchRow(Icons.Rounded.Bolt, t("live_setting"), t("live_setting_s"), settings.livePrices) { on ->
                    vm.store.updateSettings { it.copy(livePrices = on) }
                }
                Divider()
                SwitchRow(Icons.Rounded.Notifications, t("ch_signal"), t("ch_signal_d"), settings.alerts) { on ->
                    vm.store.updateSettings { it.copy(alerts = on) }
                    if (on) (ctx.findActivity() as? MainActivity)?.requestNotificationPermission()
                }
                Divider()
                SwitchRow(Icons.Rounded.Schedule, t("ch_news"), t("news_alert_s"), settings.newsAlerts) { on ->
                    vm.store.updateSettings { it.copy(newsAlerts = on) }
                    if (on) (ctx.findActivity() as? MainActivity)?.requestNotificationPermission()
                }
            }
        }
        item {
            TsCard(padding = PaddingValues(vertical = 4.dp)) {
                if (AdManager.privacyOptionsRequired) {
                    SettingRow(Icons.Rounded.Shield, t("ad_privacy"), "") { ctx.findActivity()?.let { AdManager.showPrivacyOptions(it) } }
                    Divider()
                }
                SettingRow(Icons.Rounded.Policy, t("privacy_policy"), "") { openUrl(ctx, BuildConfig.PRIVACY_POLICY_URL) }
                Divider()
                SettingRow(Icons.Rounded.Star, t("rate_app"), "") { openUrl(ctx, "https://play.google.com/store/apps/details?id=${ctx.packageName}") }
                Divider()
                SettingRow(Icons.Rounded.Info, t("about"), "") { showAbout = true }
                Divider()
                SettingRow(Icons.Rounded.DeleteOutline, t("clear_journal"), "") { confirmClear = true }
            }
        }
        item {
            Text("TradeScope ${BuildConfig.VERSION_NAME} · " + t("data_sources"),
                style = MaterialTheme.typography.labelSmall, color = Ts.c.muted,
                modifier = Modifier.fillMaxWidth().clickable { versionTaps++ }.padding(8.dp))
        }
    }
    BannerAd()
    }

    // Hidden developer tool: tap the version line 7 times to see why ads do or don't load
    if (versionTaps >= 7) AdDiagDialog(onDismiss = { versionTaps = 0 })
    if (confirmClear) AlertDialog(
        onDismissRequest = { confirmClear = false },
        title = { Text(t("clear_q")) },
        text = { Text(t("clear_msg")) },
        confirmButton = { TextButton(onClick = { vm.clear(); confirmClear = false }) { Text(t("delete"), color = Ts.c.bear) } },
        dismissButton = { TextButton(onClick = { confirmClear = false }) { Text(t("cancel")) } },
    )
    if (showAbout) AlertDialog(
        onDismissRequest = { showAbout = false },
        title = { Text(t("about_title")) },
        text = { Text(t("about_body")) },
        confirmButton = { TextButton(onClick = { showAbout = false }) { Text(t("got_it")) } },
    )
    if (showLang) AlertDialog(
        onDismissRequest = { showLang = false },
        title = { Text(t("language")) },
        text = {
            LazyColumn {
                item {
                    LangRow(t("lang_system"), settings.lang.isBlank()) {
                        showLang = false; (ctx.findActivity() as? MainActivity)?.changeLanguage("")
                    }
                }
                items(I18n.LANGS, key = { it.code }) { l ->
                    LangRow(l.native, settings.lang == l.code) {
                        showLang = false; (ctx.findActivity() as? MainActivity)?.changeLanguage(l.code)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { showLang = false }) { Text(t("close")) } },
    )
}

@Composable
private fun LangRow(label: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f),
            color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
        if (selected) Icon(Icons.Rounded.Check, null, tint = MaterialTheme.colorScheme.primary)
    }
}

@Composable
private fun Divider() = HorizontalDivider(color = Ts.c.stroke, modifier = Modifier.padding(horizontal = 16.dp))

@Composable
private fun SettingRow(icon: ImageVector, title: String, value: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = Ts.c.brand, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(14.dp))
        Text(title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        if (value.isNotEmpty()) Text(value, color = Ts.c.muted, style = MaterialTheme.typography.bodySmall)
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Ts.c.muted)
    }
}

@Composable
private fun SwitchRow(icon: ImageVector, title: String, sub: String, on: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = Ts.c.brand, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium)
            Text(sub, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
        }
        Switch(checked = on, onCheckedChange = onChange)
    }
}

@Composable
private fun JournalRow(e: JournalEntry, onClick: () -> Unit) {
    val a = TradeScopeApp.store.asset(e.symbol)
    val statusCol = when (e.status) {
        "tp2", "tp1_be" -> Ts.c.bull
        "sl" -> Ts.c.bear
        "timeout" -> if ((e.r ?: 0.0) >= 0) Ts.c.bull else Ts.c.bear
        "pending", "open" -> Ts.c.brand
        else -> Ts.c.muted
    }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Ts.c.card).clickable(onClick = onClick).padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(a?.name ?: e.name, style = MaterialTheme.typography.titleSmall)
                Text(t("journal_line", Fmt.timeDate(e.t), a?.let { Fmt.price(it, e.price) } ?: e.price, Fmt.signed(e.score)),
                    style = MaterialTheme.typography.labelSmall.merge(Tnum), color = Ts.c.muted)
            }
            VerdictBadge(e.verdict)
        }
        if (e.dir != 0 || e.p1d != null) {
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (e.dir != 0) SmallTag(Journal.statusName(e.status), statusCol)
                e.r?.let { SmallTag("${Fmt.signed(it, 2)}R", if (it >= 0) Ts.c.bull else Ts.c.bear) }
                e.p1d?.let { p ->
                    val ok = com.tradescope.app.engine.sgn(p - e.price) == com.tradescope.app.engine.sgn(e.score)
                    if (kotlin.math.abs(e.score) >= 0.2) SmallTag(t(if (ok) "dir_right" else "dir_wrong"), if (ok) Ts.c.bull else Ts.c.bear)
                }
            }
        }
    }
}

