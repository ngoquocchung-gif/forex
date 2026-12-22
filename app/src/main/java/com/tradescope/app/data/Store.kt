package com.tradescope.app.data

import android.content.Context
import android.content.SharedPreferences
import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.JournalEntry
import com.tradescope.app.engine.TrackedSignal
import com.tradescope.app.engine.Tracker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/** Lưu cấu hình, danh sách yêu thích, nhật ký và tín hiệu theo dõi ngay trên máy. */
class Store(ctx: Context) {
    private val prefs: SharedPreferences = ctx.getSharedPreferences("tradescope", Context.MODE_PRIVATE)
    private val dir: File = ctx.filesDir
    private val journalFile = File(dir, "journal.json")
    private val signalsFile = File(dir, "signals.json")
    private val lock = Any()

    // ---------------- cài đặt (dạng StateFlow để UI tự cập nhật)
    data class Settings(
        val theme: Int = 0,            // 0 = theo hệ thống, 1 = tối, 2 = sáng
        /** Mã ngôn ngữ giao diện; rỗng = theo hệ thống. */
        val lang: String = "",
        /** true = luôn đọc tin quốc tế bằng tiếng Anh. */
        val newsEnglish: Boolean = false,
        val alerts: Boolean = true,
        val newsAlerts: Boolean = true,
        val balance: Double = 1000.0,
        val riskPct: Double = 1.0,
        val onboarded: Boolean = false,
        /** Real-time prices while a screen is open. */
        val livePrices: Boolean = true,
    )

    private val _settings = MutableStateFlow(loadSettings())
    val settings: StateFlow<Settings> = _settings.asStateFlow()

    private fun loadSettings() = Settings(
        prefs.getInt("theme", 0), prefs.getString("lang", "") ?: "", prefs.getBoolean("newsEnglish", false),
        prefs.getBoolean("alerts", true), prefs.getBoolean("newsAlerts", true),
        prefs.getFloat("balance", 1000f).toDouble(), prefs.getFloat("riskPct", 1f).toDouble(),
        prefs.getBoolean("onboarded", false),
        prefs.getBoolean("livePrices", true),
    )

    fun updateSettings(f: (Settings) -> Settings) {
        val s = f(_settings.value)
        prefs.edit().putInt("theme", s.theme).putString("lang", s.lang).putBoolean("newsEnglish", s.newsEnglish).putBoolean("alerts", s.alerts)
            .putBoolean("newsAlerts", s.newsAlerts).putFloat("balance", s.balance.toFloat())
            .putFloat("riskPct", s.riskPct.toFloat()).putBoolean("onboarded", s.onboarded).putBoolean("livePrices", s.livePrices).apply()
        _settings.value = s
    }

    // ---------------- yêu thích & mã tự thêm
    private val _favorites = MutableStateFlow(
        prefs.getString("favorites", null)?.split("|")?.filter { it.isNotBlank() } ?: AssetCatalog.DEFAULT_FAVORITES,
    )
    val favorites: StateFlow<List<String>> = _favorites.asStateFlow()

    private val _custom = MutableStateFlow(Codec.assets(prefs.getString("custom", null)))
    val custom: StateFlow<List<Asset>> = _custom.asStateFlow()

    fun isFavorite(symbol: String) = symbol in _favorites.value

    fun toggleFavorite(a: Asset) {
        val cur = _favorites.value.toMutableList()
        if (a.symbol in cur) cur.remove(a.symbol) else {
            cur.add(a.symbol)
            keep(a)
        }
        _favorites.value = cur
        prefs.edit().putString("favorites", cur.joinToString("|")).apply()
    }

    /**
     * Lưu lâu dài một mã không có trong danh mục (mở từ Tìm kiếm). Cần cho yêu thích, cảnh báo giá và theo dõi tín hiệu:
     * nếu chỉ nằm trong bộ nhớ, khi app bị đóng thì tác vụ nền không tìm thấy mã và không bao giờ báo.
     */
    private fun keep(a: Asset) = synchronized(lock) {
        if (AssetCatalog.find(a.symbol) == null && _custom.value.none { it.symbol == a.symbol }) {
            _custom.value = _custom.value + a
            prefs.edit().putString("custom", Codec.assets(_custom.value)).apply()
        }
    }

    fun moveFavorite(from: Int, to: Int) {
        val cur = _favorites.value.toMutableList()
        if (from !in cur.indices || to !in cur.indices) return
        cur.add(to, cur.removeAt(from))
        _favorites.value = cur
        prefs.edit().putString("favorites", cur.joinToString("|")).apply()
    }

    /** Mã mở từ kết quả tìm kiếm (chưa thêm yêu thích) – giữ tạm trong bộ nhớ. */
    private val temp = java.util.concurrent.ConcurrentHashMap<String, Asset>()

    fun register(a: Asset) { if (AssetCatalog.find(a.symbol) == null) temp[a.symbol] = a }

    fun asset(symbol: String): Asset? =
        AssetCatalog.find(symbol) ?: _custom.value.firstOrNull { it.symbol == symbol } ?: temp[symbol]

    fun favoriteAssets(): List<Asset> = _favorites.value.mapNotNull { asset(it) }

    // ---------------- nhật ký
    fun journal(): MutableList<JournalEntry> = synchronized(lock) {
        if (journalFile.exists()) Codec.journal(journalFile.readText()) else mutableListOf()
    }

    fun saveJournal(list: List<JournalEntry>) = synchronized(lock) {
        journalFile.writeText(Codec.journal(list.takeLast(500)))
    }

    /** Lưu kết quả chấm của [graded] mà không ghi đè các báo cáo được thêm / xóa trong lúc đang chấm. */
    fun mergeJournal(graded: List<JournalEntry>): List<JournalEntry> = synchronized(lock) {
        val byId = graded.associateBy { it.id }
        val list = journal().map { byId[it.id] ?: it }
        if (list.isNotEmpty()) saveJournal(list)
        list
    }

    /** Ghi báo cáo vào nhật ký (mỗi mã tối thiểu cách nhau 30 phút). */
    fun record(an: Analysis) {
        if (!an.ok || an.score == null || an.rv == null) return
        synchronized(lock) {
            val list = journal()
            val last = list.lastOrNull { it.symbol == an.asset.symbol }
            if (last != null && an.nowSec - last.t < 30 * 60) {
                list.remove(last)
            }
            val p = an.rv.pick
            list.add(
                JournalEntry(
                    id = maxOf(System.currentTimeMillis(), (list.maxOfOrNull { it.id } ?: 0L) + 1), symbol = an.asset.symbol, name = an.asset.name, t = an.nowSec,
                    price = an.spot.price, score = an.score.total, verdict = an.rv.verdict, dir = p?.dir ?: 0,
                    entry = p?.entry ?: 0.0, sl = p?.sl ?: 0.0, tp1 = p?.tps?.getOrNull(0)?.price ?: 0.0,
                    tp2 = p?.tps?.getOrNull(1)?.price ?: 0.0, status = if (p == null) "none" else "pending",
                ),
            )
            saveJournal(list)
        }
    }

    fun clearJournal() = synchronized(lock) { journalFile.delete() }

    /** Ngôn ngữ dùng cho tin tức. */
    fun newsLang(): com.tradescope.app.engine.I18n.Lang =
        if (_settings.value.newsEnglish) com.tradescope.app.engine.I18n.LANGS[0] else com.tradescope.app.engine.I18n.lang

    // ---------------- tín hiệu theo dõi
    private val _tracked = MutableStateFlow(loadSignals().map { it.symbol }.toSet())
    val tracked: StateFlow<Set<String>> = _tracked.asStateFlow()

    fun loadSignals(): MutableList<TrackedSignal> = synchronized(lock) {
        if (signalsFile.exists()) Codec.signals(signalsFile.readText()) else mutableListOf()
    }

    fun saveSignals(list: List<TrackedSignal>) = synchronized(lock) {
        val now = System.currentTimeMillis() / 1000
        val keep = list.filter { now - it.reportT <= Tracker.EXPIRY_HOURS * 3600L + 3600 }
        signalsFile.writeText(Codec.signals(keep))
        _tracked.value = keep.map { it.symbol }.toSet()
    }

    /** Lưu trạng thái mới của [updated] mà không ghi đè các mã vừa được bật / tắt theo dõi trong lúc tác vụ nền chạy. */
    fun mergeSignals(updated: List<TrackedSignal>) = synchronized(lock) {
        val byKey = updated.associateBy { it.symbol to it.reportT }
        saveSignals(loadSignals().map { byKey[it.symbol to it.reportT] ?: it })
    }

    fun track(an: Analysis, on: Boolean): Unit = synchronized(lock) {
        if (on) keep(an.asset)
        val list = loadSignals().filter { it.symbol != an.asset.symbol }.toMutableList()
        if (on) Tracker.fromAnalysis(an)?.let { list.add(it) }
        saveSignals(list)
    }

    /** Báo cáo mới của mã đang theo dõi → làm mới vùng theo dõi. */
    fun refreshTracked(an: Analysis) {
        if (an.asset.symbol in _tracked.value) track(an, true)
    }

    // ---------------- cảnh báo giá (người dùng tự đặt)
    private val _priceAlerts = MutableStateFlow(loadPriceAlerts())
    val priceAlerts: StateFlow<List<PriceAlert>> = _priceAlerts.asStateFlow()

    private fun loadPriceAlerts(): List<PriceAlert> =
        (prefs.getString("priceAlerts", "") ?: "").lines().mapNotNull { PriceAlert.decode(it) }

    private fun savePriceAlerts(list: List<PriceAlert>) {
        prefs.edit().putString("priceAlerts", list.joinToString("\n") { it.encode() }).apply()
        _priceAlerts.value = list
    }

    /** Thêm cảnh báo; hướng (lên/xuống) tự xác định theo giá hiện tại. */
    fun addPriceAlert(a: Asset, level: Double, currentPrice: Double): PriceAlert {
        keep(a)
        val al = PriceAlert(System.currentTimeMillis(), a.symbol, level > currentPrice, level, System.currentTimeMillis() / 1000)
        savePriceAlerts(_priceAlerts.value + al)
        return al
    }

    fun removePriceAlert(id: Long) = savePriceAlerts(_priceAlerts.value.filter { it.id != id })

    // ---------------- Premium (mua gói bỏ quảng cáo)
    var premiumCached: Boolean
        get() = prefs.getBoolean("premium", false)
        set(v) { prefs.edit().putBoolean("premium", v).apply() }

    // ---------------- tin đã nhắc
    fun wasNotified(key: String): Boolean = prefs.getStringSet("notified", emptySet())!!.contains(key)
    fun markNotified(key: String) {
        val s = prefs.getStringSet("notified", emptySet())!!.toMutableSet()
        if (s.size > 300) s.clear()
        s.add(key)
        prefs.edit().putStringSet("notified", s).apply()
    }

    // ---------------- mở khóa bằng quảng cáo thưởng
    var unlockUntil: Long
        get() = prefs.getLong("unlockUntil", 0)
        set(v) { prefs.edit().putLong("unlockUntil", v).apply() }

    // Ads switched off = nobody can watch an ad to unlock, so the limits are lifted too
    private val adsOff: Boolean get() = !com.tradescope.app.ads.AdSwitch.enabled

    val unlocked: Boolean get() = adsOff || com.tradescope.app.billing.Premium.active || System.currentTimeMillis() < unlockUntil

    /** Rewarded unlock: unlimited signal tracking. */
    var trackUnlockUntil: Long
        get() = prefs.getLong("trackUnlockUntil", 0)
        set(v) { prefs.edit().putLong("trackUnlockUntil", v).apply() }
    val trackUnlocked: Boolean get() = adsOff || com.tradescope.app.billing.Premium.active || System.currentTimeMillis() < trackUnlockUntil

    var analysisCount: Int
        get() = prefs.getInt("analysisCount", 0)
        set(v) { prefs.edit().putInt("analysisCount", v).apply() }
}

/** Cảnh báo giá: báo khi giá vượt lên trên ([above]) hoặc rơi xuống dưới [level]. createdSec = mốc bắt đầu kiểm tra. */
data class PriceAlert(val id: Long, val symbol: String, val above: Boolean, val level: Double, val createdSec: Long) {
    fun encode() = "$id;$symbol;${if (above) 1 else 0};$level;$createdSec"
    companion object {
        fun decode(line: String): PriceAlert? {
            val p = line.split(";")
            if (p.size != 5) return null
            return runCatching { PriceAlert(p[0].toLong(), p[1], p[2] == "1", p[3].toDouble(), p[4].toLong()) }.getOrNull()
        }
    }
}
