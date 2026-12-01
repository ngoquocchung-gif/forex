package com.tradescope.app.engine

import java.time.ZoneId

/** Một nến OHLCV. t = epoch giây (UTC) lúc MỞ nến. */
data class Candle(
    val t: Long,
    val o: Double,
    val h: Double,
    val l: Double,
    val c: Double,
    val v: Double = 0.0,
)

enum class AssetType {
    FOREX, METAL, ENERGY, INDEX, STOCK, CRYPTO, COMMODITY, OTHER;

    val label: String get() = t("type_$name")
}

/** Cách xác định "ngày giao dịch" để tính Daily Open, PDH/PDL... */
enum class DayMode {
    /** Forex / hàng hóa giao dịch 24h: ngày chốt 17:00 New York, bỏ thứ 7/CN. */
    FX_NY17,
    /** Crypto: ngày theo UTC, giao dịch cả tuần. */
    UTC_7D,
    /** Cổ phiếu/chỉ số: ngày theo múi giờ của sàn. */
    EXCHANGE,
}

data class Asset(
    /** Mã Yahoo Finance, ví dụ EURUSD=X, GC=F, AAPL, BTC-USD, ^GSPC. */
    val symbol: String,
    /** Tên hiển thị ngắn: EUR/USD, Vàng, Apple... */
    val name: String,
    /** Mô tả phụ. */
    val desc: String,
    val type: AssetType,
    /** Các đồng tiền dùng để lọc lịch kinh tế. */
    val currencies: List<String> = listOf("USD"),
    /** Từ khóa tìm tin tức. */
    val newsQuery: String = name,
    /** Mã futures dùng làm proxy volume cho Forex (vd 6E=F) và có đảo chiều không. */
    val volumeProxy: String? = null,
    val volumeProxyInverse: Boolean = false,
    /** Số chữ số thập phân khi hiển thị; null = tự tính theo giá. */
    val decimals: Int? = null,
    val exchangeTz: String? = null,
) {
    val dayMode: DayMode
        get() = when (type) {
            AssetType.FOREX, AssetType.METAL, AssetType.ENERGY, AssetType.COMMODITY -> DayMode.FX_NY17
            AssetType.CRYPTO -> DayMode.UTC_7D
            else -> DayMode.EXCHANGE
        }

    /** Đơn vị "pip/điểm" để hiển thị khoảng cách. */
    fun pipSize(price: Double): Double = when (type) {
        AssetType.FOREX -> if (symbol.contains("JPY") || price > 20) 0.01 else 0.0001
        else -> 0.0 // 0 = hiển thị theo %
    }

    fun digits(price: Double): Int = decimals ?: when {
        type == AssetType.FOREX -> if (price > 20) 3 else 5
        price >= 10000 -> 1
        price >= 1000 -> 2
        price >= 10 -> 2
        price >= 1 -> 4
        price >= 0.01 -> 5
        else -> 8
    }

    fun zone(): ZoneId = runCatching { ZoneId.of(exchangeTz ?: "America/New_York") }.getOrDefault(ZoneId.of("America/New_York"))
}

enum class Tf(val label: String, val minutes: Int) {
    M5("M5", 5), M15("M15", 15), H1("H1", 60), H4("H4", 240), D1("D1", 1440), W1("W1", 10080), MN("MN", 43200)
}

/** Sự kiện lịch kinh tế. time = epoch giây. */
data class EconEvent(
    val time: Long,
    val title: String,
    val country: String,
    val impact: String,
    val forecast: String,
    val previous: String,
    val actual: String = "",
)

data class NewsItem(
    val title: String,
    val link: String,
    val source: String,
    val time: Long?,
)

/** Toàn bộ dữ liệu đầu vào cho 1 lần phân tích. */
data class MarketData(
    val asset: Asset,
    val frames: Map<Tf, List<Candle>>,
    /** Chuỗi D1 của các tài sản liên thị trường: key = tên hiển thị. */
    val inter: Map<String, List<Candle>> = emptyMap(),
    /** Nến M15 của futures proxy volume (Forex) nếu có. */
    val volumeProxyM15: List<Candle> = emptyList(),
    val events: List<EconEvent> = emptyList(),
    val nowSec: Long = System.currentTimeMillis() / 1000,
    val source: String = "Yahoo Finance",
)
