package com.tradescope.app.data

import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.AssetType
import com.tradescope.app.engine.t

/**
 * Danh mục sản phẩm dựng sẵn. Tên/mô tả được dịch theo ngôn ngữ hiện tại (getter tính lại mỗi lần gọi).
 * Người dùng có thể tìm thêm bất kỳ mã nào trên Yahoo Finance.
 */
object AssetCatalog {

    private fun fx(sym: String, proxy: String? = null, inv: Boolean = false): Asset {
        val base = sym.substring(0, 3)
        val quote = sym.substring(3, 6)
        val name = "$base/$quote"
        return Asset("$sym=X", name, "${t("ccy_$base")} / ${t("ccy_$quote")}", AssetType.FOREX, listOf(base, quote), name, proxy, inv)
    }

    private fun fut(sym: String, key: String, unit: String, type: AssetType, query: String? = null, ccy: List<String> = listOf("USD")) =
        Asset(sym, t(key), t("d_futures", sym.removeSuffix("=F"), unit), type, ccy, query ?: t(key))

    private fun idx(sym: String, name: String, descKey: String, ccy: String, tz: String) =
        Asset(sym, name, t(descKey), AssetType.INDEX, listOf(ccy), name, exchangeTz = tz)

    private fun stock(sym: String, name: String, desc: String) =
        Asset(sym, name, desc, AssetType.STOCK, listOf("USD"), name, exchangeTz = "America/New_York")

    private fun coin(sym: String, name: String) =
        Asset(sym, name, sym.replace("-", "/"), AssetType.CRYPTO, listOf("USD"), name)

    val FOREX: List<Asset>
        get() = listOf(
            fx("EURUSD", "6E=F"), fx("GBPUSD", "6B=F"), fx("USDJPY", "6J=F", true), fx("AUDUSD", "6A=F"),
            fx("USDCAD", "6C=F", true), fx("USDCHF", "6S=F", true), fx("NZDUSD", "6N=F"),
            fx("EURJPY"), fx("GBPJPY"), fx("EURGBP"), fx("AUDJPY"), fx("EURCHF"), fx("GBPCHF"),
        )

    val METALS: List<Asset>
        get() = listOf(
            fut("GC=F", "a_gold", "USD/oz", AssetType.METAL, t("q_gold")),
            fut("SI=F", "a_silver", "USD/oz", AssetType.METAL, t("q_silver")),
            fut("PL=F", "a_platinum", "USD/oz", AssetType.METAL),
            fut("PA=F", "a_palladium", "USD/oz", AssetType.METAL),
            fut("HG=F", "a_copper", "USD/lb", AssetType.METAL, ccy = listOf("USD", "CNY")),
        )

    val ENERGY: List<Asset>
        get() = listOf(
            fut("CL=F", "a_wti", "USD/bbl", AssetType.ENERGY, t("q_oil")),
            fut("BZ=F", "a_brent", "USD/bbl", AssetType.ENERGY, t("q_oil")),
            fut("NG=F", "a_natgas", "USD/MMBtu", AssetType.ENERGY, t("q_natgas")),
            fut("RB=F", "a_gasoline", "USD/gal", AssetType.ENERGY),
            fut("HO=F", "a_heating", "USD/gal", AssetType.ENERGY),
        )

    val INDICES: List<Asset>
        get() = listOf(
            idx("^GSPC", "S&P 500", "d_spx", "USD", "America/New_York"),
            idx("^NDX", "Nasdaq 100", "d_ndx", "USD", "America/New_York"),
            idx("^DJI", "Dow Jones", "d_dji", "USD", "America/New_York"),
            idx("^RUT", "Russell 2000", "d_rut", "USD", "America/New_York"),
            idx("^GDAXI", "DAX 40", "d_dax", "EUR", "Europe/Berlin"),
            idx("^FTSE", "FTSE 100", "d_ftse", "GBP", "Europe/London"),
            idx("^FCHI", "CAC 40", "d_cac", "EUR", "Europe/Paris"),
            idx("^N225", "Nikkei 225", "d_nikkei", "JPY", "Asia/Tokyo"),
            idx("^HSI", "Hang Seng", "d_hsi", "CNY", "Asia/Hong_Kong"),
            idx("000001.SS", "SSE Composite", "d_sse", "CNY", "Asia/Shanghai"),
            idx("^BSESN", "BSE Sensex", "d_sensex", "INR", "Asia/Kolkata"),
            idx("^KS11", "KOSPI", "d_kospi", "KRW", "Asia/Seoul"),
        )

    val STOCKS: List<Asset>
        get() = listOf(
            stock("AAPL", "Apple", "Apple Inc. · NASDAQ"),
            stock("NVDA", "NVIDIA", "NVIDIA Corp. · NASDAQ"),
            stock("MSFT", "Microsoft", "Microsoft Corp. · NASDAQ"),
            stock("TSLA", "Tesla", "Tesla Inc. · NASDAQ"),
            stock("AMZN", "Amazon", "Amazon.com Inc. · NASDAQ"),
            stock("META", "Meta", "Meta Platforms · NASDAQ"),
            stock("GOOGL", "Alphabet", "Alphabet Inc. · NASDAQ"),
            stock("AMD", "AMD", "Advanced Micro Devices · NASDAQ"),
            stock("NFLX", "Netflix", "Netflix Inc. · NASDAQ"),
            stock("JPM", "JPMorgan", "JPMorgan Chase · NYSE"),
            stock("SPY", "SPDR S&P 500 ETF", "ETF · NYSE Arca"),
            stock("QQQ", "Invesco QQQ ETF", "ETF · NASDAQ"),
        )

    val CRYPTO: List<Asset>
        get() = listOf(
            coin("BTC-USD", "Bitcoin"), coin("ETH-USD", "Ethereum"), coin("BNB-USD", "BNB"), coin("SOL-USD", "Solana"),
            coin("XRP-USD", "XRP"), coin("DOGE-USD", "Dogecoin"), coin("ADA-USD", "Cardano"), coin("TON11419-USD", "Toncoin"),
        )

    val COMMODITIES: List<Asset>
        get() = listOf(
            fut("ZC=F", "a_corn", "¢/bu", AssetType.COMMODITY),
            fut("ZW=F", "a_wheat", "¢/bu", AssetType.COMMODITY),
            fut("ZS=F", "a_soy", "¢/bu", AssetType.COMMODITY),
            fut("KC=F", "a_coffee", "¢/lb", AssetType.COMMODITY),
            fut("CC=F", "a_cocoa", "USD/t", AssetType.COMMODITY),
            fut("SB=F", "a_sugar", "¢/lb", AssetType.COMMODITY),
            fut("CT=F", "a_cotton", "¢/lb", AssetType.COMMODITY),
        )

    val ALL: List<Asset> get() = FOREX + METALS + ENERGY + INDICES + STOCKS + CRYPTO + COMMODITIES

    val DEFAULT_FAVORITES = listOf("EURUSD=X", "GC=F", "BTC-USD", "CL=F", "^GSPC", "NVDA")

    /** Tài sản dùng tính liên thị trường (chuỗi D1). Khóa = mã nội bộ, hiển thị qua t("im_<mã>"). */
    val INTERMARKET = linkedMapOf(
        "DXY" to "DX-Y.NYB",
        "SPX" to "^GSPC",
        "VIX" to "^VIX",
        "GOLD" to "GC=F",
        "US10Y" to "^TNX",
        "WTI" to "CL=F",
        "BTC" to "BTC-USD",
    )

    fun find(symbol: String): Asset? = ALL.firstOrNull { it.symbol.equals(symbol, true) }

    /** Tạo Asset từ kết quả tìm kiếm Yahoo. */
    fun fromSearch(symbol: String, name: String, quoteType: String, exchange: String, currency: String? = null): Asset {
        find(symbol)?.let { return it }
        val type = when (quoteType.uppercase()) {
            "CURRENCY" -> AssetType.FOREX
            "CRYPTOCURRENCY" -> AssetType.CRYPTO
            "INDEX" -> AssetType.INDEX
            "FUTURE" -> when {
                listOf("GC", "SI", "PL", "HG", "PA").any { symbol.startsWith(it) } -> AssetType.METAL
                listOf("CL", "BZ", "NG", "RB", "HO").any { symbol.startsWith(it) } -> AssetType.ENERGY
                else -> AssetType.COMMODITY
            }
            "EQUITY", "ETF", "MUTUALFUND" -> AssetType.STOCK
            else -> AssetType.OTHER
        }
        val ccys = when (type) {
            AssetType.FOREX -> {
                val s = symbol.removeSuffix("=X")
                if (s.length >= 6) listOf(s.substring(0, 3), s.substring(3, 6)) else listOf("USD")
            }
            else -> listOfNotNull(currency?.uppercase()?.takeIf { it.length == 3 }).ifEmpty { listOf("USD") }
        }
        val display = if (type == AssetType.FOREX) {
            val s = symbol.removeSuffix("=X"); if (s.length >= 6) s.substring(0, 3) + "/" + s.substring(3, 6) else s
        } else name.ifBlank { symbol }
        return Asset(symbol, display.take(28), "$symbol · $exchange", type, ccys, display)
    }
}
