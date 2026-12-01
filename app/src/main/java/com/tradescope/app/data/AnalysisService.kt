package com.tradescope.app.data

import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Analyzer
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Candle
import com.tradescope.app.engine.MarketData
import com.tradescope.app.engine.Tf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/** Thu thập dữ liệu miễn phí và chạy bộ phân tích. */
object AnalysisService {
    private val gate = Semaphore(6)

    private suspend fun <T> io(block: () -> T): T? = withContext(Dispatchers.IO) {
        gate.withPermit { runCatching(block).getOrNull() }
    }

    suspend fun marketData(asset0: Asset): MarketData = coroutineScope {
        val s = asset0.symbol
        val m5 = async { io { YahooApi.chart(s, "5m", "5d", 60) } }
        val m15 = async { io { YahooApi.chart(s, "15m", "1mo", 120) } }
        val h1 = async { io { YahooApi.chart(s, "60m", "3mo", 300) } }
        val d1 = async { io { YahooApi.chart(s, "1d", "10y", 3600) } }
        val proxy = asset0.volumeProxy?.let { p -> async { io { YahooApi.chart(p, "15m", "5d", 120) } } }
        val inter = AssetCatalog.INTERMARKET.filterValues { it != s }.map { (name, sym) ->
            name to async { io { YahooApi.chart(sym, "1d", "1y", 1800) } }
        }
        val events = async { io { CalendarApi.events() } }

        val d1d = d1.await()
        val h1d = h1.await()
        val meta = d1d?.meta ?: h1d?.meta
        val asset = if (asset0.exchangeTz == null && meta?.exchangeTz != null) asset0.copy(exchangeTz = meta.exchangeTz) else asset0
        val d1b = d1d?.bars.orEmpty()
        val h1b = h1d?.bars.orEmpty()
        val frames = HashMap<Tf, List<Candle>>()
        m5.await()?.bars?.let { frames[Tf.M5] = it }
        m15.await()?.bars?.let { frames[Tf.M15] = it }
        if (h1b.isNotEmpty()) { frames[Tf.H1] = h1b; frames[Tf.H4] = MarketFetcher.h4(h1b) }
        if (d1b.isNotEmpty()) { frames[Tf.D1] = d1b; frames[Tf.W1] = MarketFetcher.w1(d1b); frames[Tf.MN] = MarketFetcher.mn(d1b) }
        MarketData(
            asset = asset,
            frames = frames,
            inter = inter.mapNotNull { (n, def) -> def.await()?.bars?.takeIf { it.size > 20 }?.let { n to it } }.toMap(),
            volumeProxyM15 = proxy?.await()?.bars.orEmpty(),
            events = events.await().orEmpty(),
            nowSec = System.currentTimeMillis() / 1000,
            source = "Yahoo Finance",
        )
    }

    suspend fun analyze(asset: Asset): Pair<Analysis, MarketData> {
        val md = marketData(asset)
        val an = withContext(Dispatchers.Default) { Analyzer.analyze(md) }
        return an to md
    }

    /** Nến M5 gần nhất (dùng để theo dõi tín hiệu). */
    suspend fun m5(symbol: String): List<Candle> = io { YahooApi.chart(symbol, "5m", "5d", 50).bars }.orEmpty()

    /** Nến M15 từ thời điểm t (chấm nhật ký). */
    suspend fun barsSince(symbol: String, t: Long): List<Candle> {
        val ageDays = (System.currentTimeMillis() / 1000 - t) / 86400
        val bars = if (ageDays <= 55) io { YahooApi.chart(symbol, "15m", "60d", 600).bars }
        else io { YahooApi.chart(symbol, "60m", "6mo", 1800).bars }
        return bars.orEmpty().filter { it.t >= t - 3600 }
    }
}
