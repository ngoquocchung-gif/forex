package com.tradescope.app.engine

import java.time.LocalDate

data class SessionInfo(
    /** Mã phiên: asia, london, ny. */
    val name: String,
    val high: Double,
    val low: Double,
    val from: Long,
    val to: Long,
    val done: Boolean,
)

data class SpotInfo(
    val ok: Boolean = false,
    val price: Double = Double.NaN,
    val lastT: Long = 0,
    val isOpen: Boolean = false,
    val stale: Boolean = false,
    val curDate: LocalDate? = null,
    val adr5: Double? = null,
    val adr20: Double? = null,
    val atrD: Double? = null,
    val atrH1: Double? = null,
    val pdh: Double? = null,
    val pdl: Double? = null,
    val pdc: Double? = null,
    val pwh: Double? = null,
    val pwl: Double? = null,
    val pmh: Double? = null,
    val pml: Double? = null,
    val sessions: Map<String, SessionInfo> = emptyMap(),
    val dailyOpen: Double? = null,
    val dayHigh: Double? = null,
    val dayLow: Double? = null,
    val dayPos: Double? = null,
    val vsOpen: Double? = null,
    val adrUsed: Double? = null,
    val dayChangePct: Double? = null,
    val state: String = "",
    val sweeps: List<String> = emptyList(),
    /** Mã các cú quét (dùng cho logic): pdh_sweep, pdl_sweep, asia_h_sweep, asia_l_sweep, above_asia, below_asia. */
    val sweepCodes: List<String> = emptyList(),
    val control: String = "",
    val prevDate: LocalDate? = null,
)

data class TfResult(
    val ok: Boolean,
    val tf: Tf,
    val price: Double = Double.NaN,
    val ema: Map<Int, Double?> = emptyMap(),
    val rsi: Double? = null,
    val macdHist: Double? = null,
    val atr: Double? = null,
    val ms: MarketStructure = MarketStructure(),
    val emaScore: Double = 0.0,
    val macdS: Int = 0,
    val composite: Double = 0.0,
    val verdict: String = "—",
    val momentum: String = "—",
    /** +1 tăng, −1 giảm, 0 đi ngang. */
    val dir: Int = 0,
)

data class TechResult(
    val tfs: Map<Tf, TfResult>,
    val composite: Double,
    val obs: List<Zone>,
    val fvgs: List<Zone>,
    /** +1 premium, −1 discount, 0 không xác định. */
    val pdZone: Int,
    val pdPos: Double,
    val fib: Fib?,
    val eqh: List<Double>,
    val eql: List<Double>,
)

/** Mức thanh khoản. codes = các mã gộp (PDH, PWL, ASIA_H…). */
data class Level(val codes: MutableList<String>, val price: Double, val dist: Double) {
    val name: String get() = codes.joinToString(" + ") { t("lv_$it") }
    fun has(vararg c: String) = codes.any { it in c }
}

data class Liquidity(val above: List<Level>, val below: List<Level>)

data class InterRow(
    /** Mã: DXY, SPX, VIX, GOLD, US10Y, WTI, BTC. */
    val code: String,
    val last: Double,
    val chg5: Double?,
    val unit: String,
    val c5: Double?,
    val c20: Double?,
    val c60: Double?,
) {
    val name: String get() = t("im_$code")
}

data class InterResult(
    val ok: Boolean,
    val rows: List<InterRow> = emptyList(),
    val divergences: List<String> = emptyList(),
    val risk: Int = 0,
    val driver: String = "—",
    val assetChg5: Double? = null,
)

data class FlowResult(
    val volumeOk: Boolean,
    val source: String = "",
    val cumDelta: Double? = null,
    val vwapSide: Int = 0,
    val divergence: String? = null,
    val prevProfile: Profile? = null,
    val curProfile: Profile? = null,
)

data class ScoreRow(
    val id: String,
    val name: String,
    val group: String,
    val sig: Int?,
    val conf: Double,
    val why: String,
    val has: Boolean,
)

data class GroupScore(
    val key: String,
    val name: String,
    val w: Double,
    val score: Double?,
    val n: Int,
    val wNorm: Double,
)

data class ScoreResult(
    val rows: List<ScoreRow>,
    val groups: List<GroupScore>,
    val total: Double,
    val cls: String,
    val agree: List<ScoreRow>,
    val against: List<ScoreRow>,
    val neutral: List<ScoreRow>,
    val coverage: Double,
    val other: Double,
)

data class Target(val name: String, val price: Double)

data class Plan(
    val ok: Boolean,
    val dir: Int,
    val why: String,
    val zoneLo: Double = Double.NaN,
    val zoneHi: Double = Double.NaN,
    val entry: Double = Double.NaN,
    val sl: Double = Double.NaN,
    val tps: List<Target> = emptyList(),
    val rr: List<Double> = emptyList(),
    val valid: Boolean = false,
    val conf: Int = 0,
    val others: List<String> = emptyList(),
    val risk: Double = Double.NaN,
    val dist: Double = Double.NaN,
)

data class ScenarioSide(val trigger: Double, val targets: List<Level>, val zones: List<Zone>, val invalid: Double)

data class Scenarios(
    val bull: ScenarioSide,
    val bear: ScenarioSide,
    val sideHi: Double,
    val sideLo: Double,
    val pBull: Int,
    val pBear: Int,
    val pSide: Int,
    val basis: String,
)

data class Backtest(val n: Int, val win: Double, val avgR: Double, val pf: Double?, val mddR: Double)

data class StatsResult(
    val ok: Boolean,
    val years: String = "",
    val signal: Double? = null,
    val n: Int = 0,
    val prob1d: Triple<Double, Double, Double>? = null,
    val prob5d: Triple<Double, Double, Double>? = null,
    val monthUp: Double? = null,
    val monthMean: Double? = null,
    val monthN: Int = 0,
    val weekdayUp: Double? = null,
    val weekdayMean: Double? = null,
    val btIns: Backtest? = null,
    val btOos: Backtest? = null,
    val btRule: String = "",
)

data class Verdict(
    val risks: List<String>,
    val verdict: String,
    val pick: Plan?,
    val reasons: List<String>,
    val conf: String,
    /** 2 cao, 1 trung bình, 0 thấp. */
    val confLevel: Int,
    val invalid: List<String>,
    val hiEvents: List<EconEvent>,
)

data class Analysis(
    val ok: Boolean,
    val error: String = "",
    val asset: Asset,
    val nowSec: Long,
    val source: String = "",
    val spot: SpotInfo = SpotInfo(),
    val tech: TechResult? = null,
    val liq: Liquidity? = null,
    val inter: InterResult? = null,
    val flow: FlowResult? = null,
    val stats: StatsResult? = null,
    val score: ScoreResult? = null,
    val buy: Plan? = null,
    val sell: Plan? = null,
    val sc: Scenarios? = null,
    val rv: Verdict? = null,
    val events: List<EconEvent> = emptyList(),
    val summary: List<String> = emptyList(),
)
