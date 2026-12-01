package com.tradescope.app.ui.analysis

import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.SharingStarted
import com.tradescope.app.data.Tick
import com.tradescope.app.data.LiveFeed
import com.tradescope.app.engine.t
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.data.AnalysisService
import com.tradescope.app.data.AssetCatalog
import com.tradescope.app.data.NewsApi
import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.MarketData
import com.tradescope.app.engine.NewsItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class AnalysisViewModel(symbol: String) : ViewModel() {
    val store = TradeScopeApp.store
    val asset: Asset = store.asset(symbol) ?: AssetCatalog.fromSearch(symbol, symbol, "", "")

    data class UiState(
        val loading: Boolean = true,
        val analysis: Analysis? = null,
        val data: MarketData? = null,
        val error: String? = null,
        val news: List<NewsItem> = emptyList(),
        val newsLoading: Boolean = false,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    /** Live price while the screen is visible (stops 5 s after it is hidden). */
    val live: StateFlow<Tick?> =
        (if (store.settings.value.livePrices) LiveFeed.single(asset) else emptyFlow())
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** Spot metal price next to a metal futures contract (gold, silver…). */
    val spot: StateFlow<Tick?> =
        (if (store.settings.value.livePrices) LiveFeed.spot(asset) else emptyFlow())
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init { load() }

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            try {
                val (an, md) = AnalysisService.analyze(asset)
                if (!an.ok) {
                    _state.update { it.copy(loading = false, error = an.error, data = md) }
                } else {
                    _state.update { it.copy(loading = false, analysis = an, data = md) }
                    withContext(Dispatchers.IO) {
                        runCatching { store.record(an) }
                        runCatching { store.refreshTracked(an) }
                    }
                    store.analysisCount = store.analysisCount + 1
                }
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = t("analysis_error", e.message ?: "?")) }
            }
        }
        loadNews()
    }

    fun loadNews() {
        _state.update { it.copy(newsLoading = true) }
        viewModelScope.launch {
            val lang = store.newsLang()
            val list = withContext(Dispatchers.IO) { runCatching { NewsApi.search(asset.newsQuery, lang) }.getOrDefault(emptyList()) }
            _state.update { it.copy(news = list.take(15), newsLoading = false) }
        }
    }

    fun setTracking(on: Boolean) {
        val an = _state.value.analysis ?: return
        viewModelScope.launch(Dispatchers.IO) { store.track(an, on) }
    }
}
