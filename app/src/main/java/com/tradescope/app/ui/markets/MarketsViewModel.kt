package com.tradescope.app.ui.markets

import com.tradescope.app.engine.t
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.data.AssetCatalog
import com.tradescope.app.data.Quote
import com.tradescope.app.data.LiveFeed
import com.tradescope.app.data.SearchHit
import com.tradescope.app.data.YahooApi
import com.tradescope.app.engine.Asset
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

val CATEGORIES: List<String> get() = listOf(t("cat_fav"), t("type_FOREX"), t("type_METAL"), t("type_ENERGY"), t("type_INDEX"), t("type_STOCK"), t("type_CRYPTO"), t("type_COMMODITY"))

fun assetsOf(cat: Int, favorites: List<Asset>): List<Asset> = when (cat) {
    0 -> favorites
    1 -> AssetCatalog.FOREX
    2 -> AssetCatalog.METALS
    3 -> AssetCatalog.ENERGY
    4 -> AssetCatalog.INDICES
    5 -> AssetCatalog.STOCKS
    6 -> AssetCatalog.CRYPTO
    else -> AssetCatalog.COMMODITIES
}

class MarketsViewModel : ViewModel() {
    val store = TradeScopeApp.store

    data class UiState(
        val quotes: Map<String, Quote> = emptyMap(),
        val failed: Set<String> = emptySet(),
        val refreshing: Boolean = false,
        val updated: Long = 0,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()
    private val gate = Semaphore(6)
    private var job: Job? = null

    fun load(list: List<Asset>, manual: Boolean = false) {
        job?.cancel()
        job = viewModelScope.launch {
            if (manual) _state.update { it.copy(refreshing = true) }
            val jobs = list.map { a ->
                launch {
                    gate.withPermit {
                        val q = withContext(Dispatchers.IO) { runCatching { YahooApi.quote(a) }.getOrNull() }
                        _state.update {
                            if (q != null) {
                                // don't let a slower snapshot overwrite a newer live price
                                val old = it.quotes[a.symbol]
                                val merged = if (old != null && old.live && old.t >= q.t)
                                    q.withLive(com.tradescope.app.data.Tick(a.symbol, old.price, old.t * 1000, "live")) else q
                                it.copy(quotes = it.quotes + (a.symbol to merged), failed = it.failed - a.symbol)
                            }
                            else it.copy(failed = it.failed + a.symbol)
                        }
                    }
                }
            }
            jobs.forEach { it.join() }
            _state.update { it.copy(refreshing = false, updated = System.currentTimeMillis() / 1000) }
        }
    }

    /**
     * Real-time prices for the visible list. Runs only while the caller is active
     * (the screen collects it with repeatOnLifecycle), so nothing runs in the background.
     */
    suspend fun liveLoop(list: List<Asset>) {
        if (!store.settings.value.livePrices || list.isEmpty()) return
        LiveFeed.many(list.take(40)).collect { ticks ->
            val ctx = TradeScopeApp.instance
            ticks.values.forEach { com.tradescope.app.work.ForegroundAlerts.onTick(ctx, it) }
            _state.update { st ->
                var q = st.quotes
                for ((sym, tick) in ticks) q[sym]?.let { old -> q = q + (sym to old.withLive(tick)) }
                st.copy(quotes = q)
            }
        }
    }

    /** Tự làm mới mỗi 60 giây khi màn hình đang mở. */
    suspend fun autoRefresh(list: () -> List<Asset>) {
        while (true) {
            delay(60_000)
            load(list())
        }
    }

    // --------------------------------------------------------------- tìm kiếm
    private val _hits = MutableStateFlow<List<Asset>>(emptyList())
    val hits: StateFlow<List<Asset>> = _hits.asStateFlow()
    private val _searching = MutableStateFlow(false)
    val searching: StateFlow<Boolean> = _searching.asStateFlow()
    private var searchJob: Job? = null

    fun search(q: String) {
        searchJob?.cancel()
        val query = q.trim()
        if (query.isEmpty()) { _hits.value = emptyList(); _searching.value = false; return }
        val local = (AssetCatalog.ALL + store.custom.value).filter {
            it.symbol.contains(query, true) || it.name.contains(query, true) || it.desc.contains(query, true)
        }
        _hits.value = local
        searchJob = viewModelScope.launch {
            delay(350)
            _searching.value = true
            val remote: List<SearchHit> = withContext(Dispatchers.IO) { runCatching { YahooApi.search(query) }.getOrDefault(emptyList()) }
            val extra = remote.filter { h -> local.none { it.symbol.equals(h.symbol, true) } }
                .map { AssetCatalog.fromSearch(it.symbol, it.name, it.quoteType, it.exchange) }
            _hits.value = (local + extra).distinctBy { it.symbol }   // the list uses the symbol as its key
            _searching.value = false
        }
    }
}
