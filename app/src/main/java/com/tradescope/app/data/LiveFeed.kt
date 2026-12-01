package com.tradescope.app.data

import android.util.Log
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.AssetType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * One live price. [exchangeMs] is when the price happened at the source (not when we received it),
 * so the UI can tell "live" from "delayed" honestly.
 */
data class Tick(
    val symbol: String,
    val price: Double,
    val exchangeMs: Long,
    val source: String,
    val bid: Double? = null,
    val ask: Double? = null,
) {
    val ageSec: Long get() = ((System.currentTimeMillis() - exchangeMs) / 1000).coerceAtLeast(0)
    /** Considered real-time when the price is younger than 90 s. */
    val isLive: Boolean get() = ageSec <= LiveFeed.LIVE_MAX_AGE_SEC
}

/** True if this live price is close enough to [ref] to be the same instrument. */
fun Tick.plausible(ref: Double): Boolean = !ref.isFinite() || ref <= 0 || kotlin.math.abs(price / ref - 1) < 0.2

/**
 * Real-time prices from free, key-less sources:
 *  - Crypto  → Binance WebSocket (every trade, < 1 s), Yahoo polling as fallback.
 *  - Forex   → Swissquote public quotes (bid/ask, ~1–2 s polling), Yahoo as fallback.
 *  - Spot gold/silver/platinum/palladium → Swissquote XAU/XAG/XPT/XPD (shown next to the futures price).
 *  - Everything else (stocks, indices, futures, commodities) → Yahoo polling (some exchanges are delayed by the source).
 * For every source the newest price wins, so a stale feed is replaced automatically.
 */
object LiveFeed {
    const val LIVE_MAX_AGE_SEC = 90L
    private const val TAG = "LiveFeed"
    private val json = Json { ignoreUnknownKeys = true }

    private val ws: OkHttpClient by lazy {
        OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS).build()
    }

    // ------------------------------------------------------------------ routing
    /** Binance symbol for a Yahoo crypto symbol (BTC-USD → btcusdt, TON11419-USD → tonusdt). */
    fun binanceSymbol(a: Asset): String? {
        if (a.type != AssetType.CRYPTO) return null
        val m = Regex("^([A-Z0-9]+?)\\d*-USD$").find(a.symbol.uppercase()) ?: return null
        val base = m.groupValues[1].trimEnd { it.isDigit() }
        if (base.isEmpty() || base == "USDT" || base == "USDC") return null
        return base.lowercase() + "usdt"
    }

    /** Swissquote instrument for a forex pair (EURUSD=X → EUR/USD). */
    fun swissquotePair(a: Asset): String? {
        if (a.type != AssetType.FOREX || !a.symbol.endsWith("=X")) return null
        val s = a.symbol.removeSuffix("=X")
        return if (s.length == 6) s.substring(0, 3) + "/" + s.substring(3, 6) else null
    }

    /** Spot metal next to a metal futures contract (GC=F → XAU/USD). Shown as extra info, not mixed into candles. */
    fun spotMetal(a: Asset): String? = when (a.symbol.uppercase()) {
        "GC=F", "MGC=F" -> "XAU/USD"
        "SI=F", "SIL=F" -> "XAG/USD"
        "PL=F" -> "XPT/USD"
        "PA=F" -> "XPD/USD"
        else -> null
    }

    // ------------------------------------------------------------------ public flows
    /**
     * Live price for one asset (analysis screen). Emits as fast as the source allows,
     * throttled to ~4 updates per second.
     */
    fun single(a: Asset): Flow<Tick> = channelFlow {
        val lock = Mutex()
        var last: Tick? = null
        var lastSent: Tick? = null
        var lastEmit = 0L
        suspend fun offer(t: Tick) = lock.withLock {
            val cur = last
            if (cur != null && t.exchangeMs < cur.exchangeMs) return@withLock      // keep the newest source
            last = t
            val now = System.currentTimeMillis()
            if (now - lastEmit >= 250) { lastEmit = now; lastSent = t; send(t) }
        }
        val bn = binanceSymbol(a)
        val sq = swissquotePair(a)
        if (bn != null) launch { binance(listOf(bn), trades = true).collect { (_, t) -> offer(t.copy(symbol = a.symbol)) } }
        if (sq != null) launch { pollSwissquote(sq, 1500).collect { offer(it.copy(symbol = a.symbol)) } }
        // Yahoo: primary for everything else, slow fallback for crypto/forex
        val yahooEvery = if (bn != null || sq != null) 15_000L else 4_000L
        launch { pollYahoo(a.symbol, yahooEvery).collect { offer(it) } }
        // flush a throttled-away last value
        launch {
            while (true) {
                delay(400)
                lock.withLock {
                    val l = last
                    if (l != null && l !== lastSent) { lastEmit = System.currentTimeMillis(); lastSent = l; send(l) }
                }
            }
        }
    }.flowOn(Dispatchers.IO)

    /** Spot price of the metal behind a futures contract, or nothing. */
    fun spot(a: Asset): Flow<Tick> {
        val pair = spotMetal(a) ?: return flow { }
        return pollSwissquote(pair, 2000).flowOn(Dispatchers.IO)
    }

    /**
     * Live prices for a list (markets screen): one Binance stream for all crypto,
     * Swissquote for forex, Yahoo for the rest at a gentler pace to respect rate limits.
     * Emits the whole map at most once per second.
     */
    fun many(assets: List<Asset>): Flow<Map<String, Tick>> = channelFlow {
        val latest = ConcurrentHashMap<String, Tick>()
        fun put(t: Tick) {
            val cur = latest[t.symbol]
            if (cur == null || t.exchangeMs >= cur.exchangeMs) latest[t.symbol] = t
        }
        val crypto = assets.mapNotNull { a -> binanceSymbol(a)?.let { it to a.symbol } }.toMap()
        if (crypto.isNotEmpty()) launch {
            binance(crypto.keys.toList(), trades = false).collect { (bs, t) -> crypto[bs]?.let { put(t.copy(symbol = it)) } }
        }
        for (a in assets) {
            val sq = swissquotePair(a)
            when {
                sq != null -> launch { pollSwissquote(sq, 3000).collect { put(it.copy(symbol = a.symbol)) } }
                binanceSymbol(a) == null -> launch {
                    // spread the Yahoo requests so they don't all fire at once
                    delay((a.symbol.hashCode() and 0x7fffffff) % 3000L)
                    pollYahoo(a.symbol, 8_000).collect { put(it) }
                }
            }
        }
        var sent = emptyMap<String, Tick>()
        while (true) {
            delay(1000)
            val snap = HashMap(latest)
            if (snap != sent) { sent = snap; send(snap) }
        }
    }.flowOn(Dispatchers.IO)

    // ------------------------------------------------------------------ sources
    private val BINANCE_HOSTS = listOf("wss://data-stream.binance.vision", "wss://stream.binance.com:9443", "wss://stream.binance.com:443")

    /** Binance combined stream; reconnects with back-off and rotates hosts. Emits (binanceSymbol, tick). */
    private fun binance(symbols: List<String>, trades: Boolean): Flow<Pair<String, Tick>> = flow {
        var attempt = 0
        while (true) {
            val host = BINANCE_HOSTS[attempt % BINANCE_HOSTS.size]
            val kind = if (trades) "aggTrade" else "miniTicker"
            val url = "$host/stream?streams=" + symbols.joinToString("/") { "$it@$kind" }
            var gotData = false
            try {
                binanceOnce(url).collect { gotData = true; attempt = 0; emit(it) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Binance $host: ${e.message}")
            }
            if (!gotData) attempt++
            delay(if (gotData) 1_000 else (2_000L * attempt).coerceAtMost(30_000))
        }
    }

    private fun binanceOnce(url: String): Flow<Pair<String, Tick>> = callbackFlow {
        val got = AtomicBoolean(false)
        val socket = ws.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val root = json.parseToJsonElement(text) as? JsonObject ?: return
                    val d = root["data"] as? JsonObject ?: root
                    val s = (d["s"] as? JsonPrimitive)?.content?.lowercase() ?: return
                    val price = ((d["p"] ?: d["c"]) as? JsonPrimitive)?.content?.toDoubleOrNull() ?: return
                    val time = ((d["T"] ?: d["E"]) as? JsonPrimitive)?.longOrNull ?: System.currentTimeMillis()
                    got.set(true)
                    trySend(s to Tick(s, price, time, "Binance"))
                } catch (_: Exception) {
                }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { close(t) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { close() }
        })
        // A stream that connects but never sends anything is useless (e.g. unknown symbol) → give up after 15 s
        launch { delay(15_000); if (!got.get()) close(Exception("No data from $url")) }
        awaitClose { socket.cancel() }
    }

    /** Swissquote public bid/ask. Picks the tightest spread profile, price = mid. */
    fun swissquote(pair: String): Tick? {
        val text = Net.get("https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/$pair", 8000)
        val arr = json.parseToJsonElement(text) as? JsonArray ?: return null
        var best: Triple<Double, Double, Long>? = null
        for (el in arr) {
            val o = el as? JsonObject ?: continue
            val ts = (o["ts"] as? JsonPrimitive)?.longOrNull ?: continue
            val profiles = o["spreadProfilePrices"] as? JsonArray ?: continue
            for (p in profiles) {
                val po = p as? JsonObject ?: continue
                val bid = (po["bid"] as? JsonPrimitive)?.doubleOrNull ?: continue
                val ask = (po["ask"] as? JsonPrimitive)?.doubleOrNull ?: continue
                if (bid <= 0 || ask < bid) continue
                val b = best
                if (b == null || ts > b.third || (ts == b.third && ask - bid < b.second - b.first)) best = Triple(bid, ask, ts)
            }
        }
        val (bid, ask, ts) = best ?: return null
        return Tick(pair, (bid + ask) / 2, ts, "Swissquote", bid, ask)
    }

    private fun pollSwissquote(pair: String, everyMs: Long): Flow<Tick> = flow {
        var fails = 0
        while (true) {
            val t = runCatching { swissquote(pair) }.getOrNull()
            if (t != null) { fails = 0; emit(t) } else fails++
            delay(if (fails == 0) everyMs else (everyMs * (fails + 1)).coerceAtMost(30_000))
        }
    }

    private fun pollYahoo(symbol: String, everyMs: Long): Flow<Tick> = flow {
        var fails = 0
        while (true) {
            val t = runCatching { YahooApi.live(symbol) }.getOrNull()
            if (t != null) { fails = 0; emit(t) } else fails++
            delay(if (fails == 0) everyMs else (everyMs * (fails + 1)).coerceAtMost(60_000))
        }
    }
}
