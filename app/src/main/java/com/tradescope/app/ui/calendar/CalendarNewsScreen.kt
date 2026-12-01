package com.tradescope.app.ui.calendar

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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.ads.BannerAd
import com.tradescope.app.data.CalendarApi
import com.tradescope.app.data.NewsApi
import com.tradescope.app.engine.EconEvent
import com.tradescope.app.engine.I18n
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.NewsItem
import com.tradescope.app.ui.components.Dot
import com.tradescope.app.ui.components.EmptyBox
import com.tradescope.app.ui.components.ErrorBox
import com.tradescope.app.ui.components.LoadingBox
import com.tradescope.app.ui.components.PillRow
import com.tradescope.app.ui.components.SegmentedTabs
import com.tradescope.app.ui.components.SmallTag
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
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.util.Locale

private val TOPIC_KEYS = listOf("all", "gold", "fx", "crypto", "stocks", "oil", "fed")
val NEWS_TOPICS: List<String> get() = TOPIC_KEYS.map { t("nt_$it") }

class CalendarNewsViewModel : ViewModel() {
    data class UiState(
        val events: List<EconEvent> = emptyList(),
        val evLoading: Boolean = true,
        val evError: Boolean = false,
        val news: List<NewsItem> = emptyList(),
        val newsLoading: Boolean = true,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun loadEvents() {
        _state.update { it.copy(evLoading = true, evError = false) }
        viewModelScope.launch {
            val ev = withContext(Dispatchers.IO) { runCatching { CalendarApi.events() }.getOrDefault(emptyList()) }
            _state.update { it.copy(events = ev, evLoading = false, evError = ev.isEmpty()) }
        }
    }

    fun loadNews(topic: Int) {
        _state.update { it.copy(newsLoading = true) }
        viewModelScope.launch {
            val lang = TradeScopeApp.store.newsLang()
            // từ khóa tìm kiếm theo đúng ngôn ngữ tin tức đang dùng
            val query = when {
                topic == 0 -> null
                lang.code == I18n.lang.code -> t("nq_${TOPIC_KEYS[topic]}")
                else -> EN_QUERIES[topic]
            }
            val list = withContext(Dispatchers.IO) {
                runCatching { if (query == null) NewsApi.market(lang) else NewsApi.search(query, lang) }.getOrDefault(emptyList())
            }
            _state.update { it.copy(news = list, newsLoading = false) }
        }
    }
}

private val EN_QUERIES = listOf("", "gold price", "forex dollar euro", "bitcoin crypto", "stock market", "oil price", "Federal Reserve")
private val CCY_CODES = listOf("", "USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "CNY")
private val CCYS: List<String> get() = listOf(t("all")) + CCY_CODES.drop(1)
private val IMPACTS: List<String> get() = listOf(t("imp_hm"), t("imp_high"), t("all"))

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarNewsScreen(vm: CalendarNewsViewModel = viewModel()) {
    val st by vm.state.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var ccy by rememberSaveable { mutableIntStateOf(0) }
    var imp by rememberSaveable { mutableIntStateOf(0) }
    var topic by rememberSaveable { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { vm.loadEvents() }
    LaunchedEffect(topic) { vm.loadNews(topic) }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(t("tab_calendar"), style = MaterialTheme.typography.headlineMedium)
            Spacer(Modifier.height(10.dp))
            SegmentedTabs(listOf(t("econ_calendar"), t("tab_news")), tab, { tab = it })
            Spacer(Modifier.height(10.dp))
            if (tab == 0) {
                PillRow(IMPACTS, imp, { imp = it })
                Spacer(Modifier.height(8.dp))
                PillRow(CCYS, ccy, { ccy = it })
            } else {
                PillRow(NEWS_TOPICS, topic, { topic = it })
            }
        }
        PullToRefreshBox(
            isRefreshing = if (tab == 0) st.evLoading && st.events.isNotEmpty() else st.newsLoading && st.news.isNotEmpty(),
            onRefresh = { if (tab == 0) vm.loadEvents() else vm.loadNews(topic) },
            modifier = Modifier.weight(1f),
        ) {
            if (tab == 0) CalendarList(st, ccy, imp, onRetry = { vm.loadEvents() }) else NewsList(st)
        }
        BannerAd()
    }
}

private val dayFmt: DateTimeFormatter get() = DateTimeFormatter.ofPattern("EEEE, d MMM", I18n.locale)

@Composable
private fun CalendarList(st: CalendarNewsViewModel.UiState, ccy: Int, imp: Int, onRetry: () -> Unit) {
    if (st.evLoading && st.events.isEmpty()) { LoadingBox(t("loading_cal")); return }
    if (st.events.isEmpty()) { ErrorBox(t("cal_error"), onRetry); return }
    val now = System.currentTimeMillis() / 1000
    val list = st.events.filter { e ->
        (ccy == 0 || e.country == CCY_CODES[ccy]) &&
            when (imp) { 0 -> e.impact == "High" || e.impact == "Medium"; 1 -> e.impact == "High"; else -> true } &&
            e.time >= now - 6 * 3600
    }
    if (list.isEmpty()) { EmptyBox(t("no_events_t"), t("no_events_s")); return }
    val grouped = list.groupBy { Instant.ofEpochSecond(it.time).atZone(Fmt.displayZone).toLocalDate() }
    LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        var n = 0
        grouped.forEach { (d, evs) ->
            // One native ad between day groups (after the first day, then every second day)
            if (n % 2 == 1) { val k = n; item(key = "ad_ev_$k") { NativeAdCard("ev_$k") } }
            n++
            item(key = "h$d") {
                Text(dayFmt.format(d).replaceFirstChar { it.titlecase(I18n.locale) }, style = MaterialTheme.typography.titleSmall,
                    color = Ts.c.brand, modifier = Modifier.padding(top = 8.dp, bottom = 2.dp))
            }
            items(evs, key = { "${it.time}${it.country}${it.title}" }) { e -> EventRow(e, now) }
        }
    }
}

@Composable
private fun EventRow(e: EconEvent, now: Long) {
    val col = when (e.impact) { "High" -> Ts.c.bear; "Medium" -> Ts.c.wait; "Holiday" -> Ts.c.brand; else -> Ts.c.muted }
    val past = e.time < now
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Ts.c.card).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.width(54.dp)) {
            Text(Fmt.time(e.time), style = MaterialTheme.typography.labelLarge.merge(Tnum), color = if (past) Ts.c.muted else MaterialTheme.colorScheme.onSurface)
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) { Dot(col, 7.dp); Spacer(Modifier.width(4.dp)); Text(e.country, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold) }
        }
        Column(Modifier.weight(1f)) {
            Text(e.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis,
                color = if (past) Ts.c.muted else MaterialTheme.colorScheme.onSurface)
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (e.actual.isNotBlank()) Text(t("ev_actual", e.actual), style = MaterialTheme.typography.labelSmall, color = Ts.c.brand)
                Text(t("ev_forecast", e.forecast.ifBlank { "—" }), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                Text(t("ev_previous", e.previous.ifBlank { "—" }), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
            }
        }
        SmallTag(t(when (e.impact) { "High" -> "imp_h"; "Medium" -> "imp_m"; "Holiday" -> "imp_hol"; else -> "imp_l" }), col)
    }
}

@Composable
private fun NewsList(st: CalendarNewsViewModel.UiState) {
    if (st.newsLoading && st.news.isEmpty()) { LoadingBox(t("loading_news")); return }
    if (st.news.isEmpty()) { EmptyBox(t("no_news_t"), t("no_news_s")); return }
    LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        itemsIndexed(st.news, key = { _, n -> n.link + n.title }) { i, n ->
            Column {
                NewsCard(n)
                if (AdConfig.nativeAt(i, 3, 5)) { Spacer(Modifier.height(8.dp)); NativeAdCard("news_$i", media = i < 10) }
            }
        }
    }
}

@Composable
fun NewsCard(n: NewsItem) {
    val ctx = LocalContext.current
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Ts.c.card).clickable { openUrl(ctx, n.link) }.padding(14.dp),
    ) {
        Text(n.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 3, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(n.source, style = MaterialTheme.typography.labelSmall, color = Ts.c.brand, maxLines = 1)
            n.time?.let {
                Text(" · " + ago(it), style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
            }
        }
    }
}

fun ago(time: Long): String {
    val d = System.currentTimeMillis() / 1000 - time
    return when {
        d < 3600 -> t("min_ago", (d / 60).coerceAtLeast(1))
        d < 86400 -> t("hours_ago", d / 3600)
        else -> Fmt.timeDate(time)
    }
}
