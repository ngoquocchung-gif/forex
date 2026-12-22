package com.tradescope.app.data

import com.tradescope.app.engine.Analyzer
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Candle
import com.tradescope.app.engine.EconEvent
import com.tradescope.app.engine.I18n
import com.tradescope.app.engine.t
import com.tradescope.app.engine.NewsItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import java.io.File
import java.time.OffsetDateTime
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

private val json = Json { ignoreUnknownKeys = true; isLenient = true }

private fun JsonElement?.obj(k: String): JsonObject? = (this as? JsonObject)?.get(k) as? JsonObject
private fun JsonElement?.arr(k: String): JsonArray? = (this as? JsonObject)?.get(k) as? JsonArray
private fun JsonElement?.str(k: String): String? = ((this as? JsonObject)?.get(k) as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content
private fun JsonElement?.dbl(k: String): Double? = ((this as? JsonObject)?.get(k) as? JsonPrimitive)?.doubleOrNull

/** Bộ nhớ đệm đơn giản có thời hạn. */
class TtlCache<T> {
    private val map = HashMap<String, Pair<Long, T>>()
    @Synchronized fun get(k: String, ttlSec: Long): T? {
        val e = map[k] ?: return null
        return if (System.currentTimeMillis() - e.first <= ttlSec * 1000) e.second else null
    }
    @Synchronized fun put(k: String, v: T) { map[k] = System.currentTimeMillis() to v }
    @Synchronized fun any(k: String): T? = map[k]?.second
}

data class ChartMeta(
    val symbol: String,
    val currency: String?,
    val exchangeTz: String?,
    val instrumentType: String?,
    val name: String?,
    val price: Double?,
    /** Time of [price] at the exchange (epoch seconds) – used to tell live from delayed. */
    val marketTime: Long? = null,
    val prevClose: Double? = null,
)

data class ChartData(val meta: ChartMeta, val bars: List<Candle>)

data class SearchHit(val symbol: String, val name: String, val quoteType: String, val exchange: String)

data class Quote(
    val asset: Asset,
    val price: Double,
    val changePct: Double?,
    val spark: List<Double>,
    val t: Long,
    /** Set when [price] comes from the live feed and is real-time. */
    val live: Boolean = false,
) {
    /** Same quote moved to a live price; the daily change keeps the same previous close. */
    fun withLive(tick: Tick): Quote {
        if (!tick.plausible(price)) return this
        val prev = changePct?.let { price / (1 + it / 100) }
        val chg = if (prev != null && prev > 0) (tick.price / prev - 1) * 100 else changePct
        val sp = if (spark.isEmpty()) spark else spark.dropLast(1) + tick.price
        return copy(price = tick.price, changePct = chg, spark = sp, t = tick.exchangeMs / 1000, live = tick.isLive)
    }
}

/** Yahoo Finance – endpoint chart công khai, không cần key. */
object YahooApi {
    private val cache = TtlCache<ChartData>()
    private val hosts = listOf("query1", "query2")

    fun chart(symbol: String, interval: String, range: String, ttlSec: Long = 60): ChartData {
        val key = "$symbol|$interval|$range"
        cache.get(key, ttlSec)?.let { return it }
        var last: Exception? = null
        for (h in hosts) {
            try {
                val url = "https://$h.finance.yahoo.com/v8/finance/chart/${Net.enc(symbol)}?interval=$interval&range=$range&includePrePost=false&events=div%2Csplit"
                val cd = parseChart(Net.get(url), symbol)
                cache.put(key, cd)
                return cd
            } catch (e: Exception) {
                last = e
            }
        }
        cache.any(key)?.let { return it }
        throw last ?: Exception("No data for $symbol")
    }

    fun parseChart(text: String, symbol: String): ChartData {
        val root = json.parseToJsonElement(text)
        val res = root.obj("chart").arr("result")?.firstOrNull() ?: throw Exception("Yahoo returned no data for $symbol")
        val m = res.obj("meta")
        val meta = ChartMeta(
            symbol = m.str("symbol") ?: symbol,
            currency = m.str("currency"),
            exchangeTz = m.str("exchangeTimezoneName"),
            instrumentType = m.str("instrumentType"),
            name = m.str("shortName") ?: m.str("longName"),
            price = m.dbl("regularMarketPrice"),
            marketTime = (m?.get("regularMarketTime") as? JsonPrimitive)?.longOrNull,
            prevClose = m.dbl("previousClose") ?: m.dbl("chartPreviousClose"),
        )
        val ts = res.arr("timestamp")?.map { (it as? JsonPrimitive)?.longOrNull } ?: emptyList()
        val q = res.obj("indicators").arr("quote")?.firstOrNull()
        fun col(k: String): List<Double?> = q.arr(k)?.map { (it as? JsonPrimitive)?.doubleOrNull } ?: emptyList()
        val o = col("open"); val hi = col("high"); val lo = col("low"); val c = col("close"); val v = col("volume")
        val bars = ArrayList<Candle>(ts.size)
        for (i in ts.indices) {
            val t = ts[i] ?: continue
            val oc = o.getOrNull(i); val hc = hi.getOrNull(i); val lc = lo.getOrNull(i); val cc = c.getOrNull(i)
            if (oc == null || hc == null || lc == null || cc == null) continue
            if (oc <= 0 || cc <= 0 || hc < lc) continue
            bars.add(Candle(t, oc, maxOf(hc, oc, cc), minOf(lc, oc, cc), cc, v.getOrNull(i) ?: 0.0))
        }
        // Yahoo đôi khi trả 2 nến trùng mốc (nến đang chạy) → giữ nến sau
        val dedup = bars.groupBy { it.t }.map { it.value.last() }.sortedBy { it.t }
        return ChartData(meta, dedup)
    }

    fun search(q: String): List<SearchHit> {
        if (q.isBlank()) return emptyList()
        val url = "https://query2.finance.yahoo.com/v1/finance/search?q=${Net.enc(q)}&quotesCount=20&newsCount=0&listsCount=0&enableFuzzyQuery=true"
        val root = json.parseToJsonElement(Net.get(url))
        return root.arr("quotes")?.mapNotNull {
            val sym = it.str("symbol") ?: return@mapNotNull null
            val qt = it.str("quoteType") ?: "EQUITY"
            if (qt == "OPTION") return@mapNotNull null
            SearchHit(sym, it.str("shortname") ?: it.str("longname") ?: sym, qt, it.str("exchDisp") ?: it.str("exchange") ?: "")
        } ?: emptyList()
    }

    /** Latest price only (small request: 1 daily bar) – used by the live feed. */
    fun live(symbol: String): Tick? {
        val cd = chart(symbol, "1d", "1d", 2)
        val p = cd.meta.price ?: cd.bars.lastOrNull()?.c ?: return null
        val t = cd.meta.marketTime ?: cd.bars.lastOrNull()?.t ?: return null
        return Tick(symbol, p, t * 1000, "Yahoo")
    }

    /** Giá + % thay đổi so với phiên trước + sparkline. */
    fun quote(a: Asset): Quote {
        val cd = chart(a.symbol, "60m", "5d", 90)
        val bars = cd.bars
        if (bars.isEmpty()) throw Exception("No data for ${a.symbol}")
        val days = Analyzer.dayTable(bars, a.copy(exchangeTz = a.exchangeTz ?: cd.meta.exchangeTz))
        val price = cd.meta.price ?: bars.last().c
        val prevClose = if (days.size >= 2) days[days.size - 2].c else null
        val chg = prevClose?.let { (price / it - 1) * 100 }
        return Quote(a, price, chg, bars.takeLast(48).map { it.c }, bars.last().t)
    }
}

/** Lịch kinh tế – feed JSON công khai của Forex Factory (faireconomy). */
object CalendarApi {
    private val cache = TtlCache<List<EconEvent>>()
    var diskDir: File? = null

    private fun parse(text: String): List<EconEvent> {
        val arr = json.parseToJsonElement(text) as? JsonArray ?: return emptyList()
        return arr.mapNotNull { ev ->
            try {
                val t = OffsetDateTime.parse(ev.str("date") ?: return@mapNotNull null).toEpochSecond()
                EconEvent(t, ev.str("title") ?: "", ev.str("country") ?: "", ev.str("impact") ?: "",
                    ev.str("forecast") ?: "", ev.str("previous") ?: "", ev.str("actual") ?: "")
            } catch (_: Exception) { null }
        }
    }

    private fun fetch(url: String, file: String): List<EconEvent> {
        val f = diskDir?.let { File(it, file) }
        if (f != null && f.exists() && System.currentTimeMillis() - f.lastModified() < 30 * 60_000) {
            runCatching { return parse(f.readText()) }
        }
        return try {
            val text = Net.get(url)
            val list = parse(text)
            f?.let { runCatching { it.writeText(text) } }
            list
        } catch (e: Exception) {
            if (f != null && f.exists()) runCatching { parse(f.readText()) }.getOrDefault(emptyList()) else emptyList()
        }
    }

    fun events(): List<EconEvent> {
        cache.get("all", 1800)?.let { return it }
        val a = fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", "ff_this.json")
        val b = fetch("https://nfs.faireconomy.media/ff_calendar_nextweek.json", "ff_next.json")
        val all = (a + b).distinctBy { Triple(it.time, it.title, it.country) }.sortedBy { it.time }
        if (all.isNotEmpty()) cache.put("all", all)
        return all.ifEmpty { cache.any("all") ?: emptyList() }
    }
}

/** Tin tức – Google News RSS (miễn phí, có tiếng Việt). */
object NewsApi {
    private val cache = TtlCache<List<NewsItem>>()
    private val itemRe = Regex("<item>(.*?)</item>", RegexOption.DOT_MATCHES_ALL)
    private fun tag(s: String, t: String): String? =
        Regex("<$t[^>]*>(.*?)</$t>", RegexOption.DOT_MATCHES_ALL).find(s)?.groupValues?.get(1)

    private fun clean(s: String): String = s.replace("<![CDATA[", "").replace("]]>", "")
        .replace(Regex("<[^>]+>"), "").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'")
        .replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ").trim()

    private val rfc = DateTimeFormatter.RFC_1123_DATE_TIME.withLocale(Locale.US)

    fun parseRss(xml: String): List<NewsItem> = itemRe.findAll(xml).mapNotNull { m ->
        val it = m.groupValues[1]
        val rawTitle = clean(tag(it, "title") ?: return@mapNotNull null)
        val link = clean(tag(it, "link") ?: "")
        val src = clean(tag(it, "source") ?: "")
        val t = tag(it, "pubDate")?.let { d -> runCatching { ZonedDateTime.parse(clean(d), rfc).toEpochSecond() }.getOrNull() }
        // Google News thêm " - Tên báo" vào cuối tiêu đề
        val title = if (src.isNotEmpty() && rawTitle.endsWith(" - $src")) rawTitle.removeSuffix(" - $src") else rawTitle
        NewsItem(title, link, src.ifEmpty { "Google News" }, t)
    }.distinctBy { it.link + it.title }.toList()   // danh sách tin dùng link + tiêu đề làm khóa, trùng khóa sẽ làm app văng

    /** Tìm tin theo ngôn ngữ/quốc gia của người dùng (Google News có bản cho từng vùng). */
    fun search(query: String, lang: I18n.Lang = I18n.lang, days: Int = 3): List<NewsItem> {
        val key = "${lang.code}|$query"
        cache.get(key, 900)?.let { return it }
        val url = "https://news.google.com/rss/search?q=${Net.enc("$query when:${days}d")}&hl=${lang.hl}&gl=${lang.gl}&ceid=${lang.ceid}"
        return try {
            val list = parseRss(Net.get(url)).sortedByDescending { it.time ?: 0 }.take(40)
            cache.put(key, list); list
        } catch (e: Exception) {
            cache.any(key) ?: throw e
        }
    }

    /** Tin thị trường chung (từ khóa đã dịch theo ngôn ngữ). */
    fun market(lang: I18n.Lang = I18n.lang): List<NewsItem> =
        search(if (lang.code == I18n.lang.code) t("nq_market") else "forex OR \"stock market\" OR \"gold price\" OR Fed OR bitcoin", lang, 2)
}

/** Gom dữ liệu cho 1 lần phân tích. */
object MarketFetcher {

    private fun resample(bars: List<Candle>, keyOf: (Candle) -> Long): List<Candle> {
        val out = ArrayList<Candle>()
        var cur: Candle? = null
        var ck = Long.MIN_VALUE
        for (b in bars) {
            val k = keyOf(b)
            val c = cur
            if (c == null || k != ck) {
                c?.let { out.add(it) }
                cur = Candle(k, b.o, b.h, b.l, b.c, b.v); ck = k
            } else cur = Candle(c.t, c.o, maxOf(c.h, b.h), minOf(c.l, b.l), b.c, c.v + b.v)
        }
        cur?.let { out.add(it) }
        return out
    }

    fun h4(h1: List<Candle>) = resample(h1) { it.t / 14400 * 14400 }
    fun w1(d1: List<Candle>) = resample(d1) {
        val d = Analyzer.tradingDateD1(it.t); d.minusDays((d.dayOfWeek.value - 1).toLong()).toEpochDay() * 86400
    }
    fun mn(d1: List<Candle>) = resample(d1) { Analyzer.tradingDateD1(it.t).withDayOfMonth(1).toEpochDay() * 86400 }
}
