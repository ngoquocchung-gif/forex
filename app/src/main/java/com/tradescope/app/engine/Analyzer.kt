package com.tradescope.app.engine

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * Bộ phân tích – chuyển thể từ engine.py của eurusd_free_bot v3.5 và tổng quát hóa cho mọi loại tài sản.
 * Không dùng AI, chỉ dùng quy tắc + dữ liệu giá miễn phí.
 */
object Analyzer {

    val NY: ZoneId = ZoneId.of("America/New_York")
    val LDN: ZoneId = ZoneId.of("Europe/London")
    val TOKYO: ZoneId = ZoneId.of("Asia/Tokyo")

    const val SCORE_TRADE_THRESHOLD = 0.20
    const val MIN_RR = 2.0
    const val NEWS_BLACKOUT_MIN = 45

    // ------------------------------------------------------------------ thời gian & phiên
    fun tradingDate(t: Long, a: Asset): LocalDate {
        val i = Instant.ofEpochSecond(t)
        return when (a.dayMode) {
            DayMode.FX_NY17 -> i.atZone(NY).plusHours(7).toLocalDate()
            DayMode.UTC_7D -> i.atZone(ZoneOffset.UTC).toLocalDate()
            DayMode.EXCHANGE -> i.atZone(a.zone()).toLocalDate()
        }
    }

    private fun at(d: LocalDate, h: Int, m: Int, z: ZoneId): Long = ZonedDateTime.of(d, LocalTime.of(h, m), z).toEpochSecond()

    data class Windows(val dayOpen: Long, val asia: Pair<Long, Long>, val london: Pair<Long, Long>, val ny: Pair<Long, Long>, val dayClose: Long)

    fun sessionWindows(d: LocalDate): Windows {
        val prev = d.minusDays(1)
        val asiaStart = max(at(d, 8, 0, TOKYO), at(prev, 17, 0, NY))
        return Windows(
            dayOpen = at(prev, 17, 0, NY),
            asia = asiaStart to at(d, 7, 0, LDN),
            london = at(d, 8, 0, LDN) to at(d, 17, 0, LDN),
            ny = at(d, 8, 0, NY) to at(d, 17, 0, NY),
            dayClose = at(d, 17, 0, NY),
        )
    }

    fun marketOpen(now: Long, a: Asset, lastT: Long): Boolean {
        return when (a.dayMode) {
            DayMode.FX_NY17 -> {
                val ny = Instant.ofEpochSecond(now).atZone(NY)
                when (ny.dayOfWeek) {
                    DayOfWeek.SATURDAY -> false
                    DayOfWeek.SUNDAY -> ny.hour >= 17
                    DayOfWeek.FRIDAY -> ny.hour < 17
                    else -> true
                }
            }
            DayMode.UTC_7D -> true
            DayMode.EXCHANGE -> now - lastT <= 30 * 60
        }
    }

    fun nextTradingDate(now: Long, a: Asset): LocalDate {
        var d = tradingDate(now, a)
        if (a.dayMode != DayMode.UTC_7D) {
            while (d.dayOfWeek == DayOfWeek.SATURDAY || d.dayOfWeek == DayOfWeek.SUNDAY) d = d.plusDays(1)
        }
        return d
    }

    data class DayBar(val date: LocalDate, var o: Double, var h: Double, var l: Double, var c: Double, var v: Double, var n: Int)

    fun dayTable(bars: List<Candle>, a: Asset): MutableList<DayBar> {
        val map = LinkedHashMap<LocalDate, DayBar>()
        for (b in bars) {
            val d = tradingDate(b.t, a)
            val x = map[d]
            if (x == null) map[d] = DayBar(d, b.o, b.h, b.l, b.c, b.v, 1)
            else { x.h = max(x.h, b.h); x.l = min(x.l, b.l); x.c = b.c; x.v += b.v; x.n++ }
        }
        val out = map.values.sortedBy { it.date }.toMutableList()
        if (a.dayMode != DayMode.UTC_7D) out.removeAll { it.date.dayOfWeek == DayOfWeek.SATURDAY || it.date.dayOfWeek == DayOfWeek.SUNDAY }
        return out
    }

    private fun window(bars: List<Candle>, a: Long, b: Long) = bars.filter { it.t >= a && it.t < b }

    /** Bước "số tròn" hợp lý theo biên độ trung bình. */
    fun niceStep(target: Double): Double {
        if (target <= 0 || target.isNaN()) return 1.0
        val e = floor(log10(target))
        val base = 10.0.pow(e)
        val m = target / base
        val c = listOf(1.0, 2.0, 2.5, 5.0, 10.0).minByOrNull { abs(ln(m / it)) } ?: 1.0
        return c * base
    }

    // ------------------------------------------------------------------ Spot / trong ngày
    fun analyzeSpot(md: MarketData): SpotInfo {
        val a = md.asset
        val now = md.nowSec
        val m5 = md.frames[Tf.M5].orEmpty()
        val m15 = md.frames[Tf.M15].orEmpty()
        val h1 = md.frames[Tf.H1].orEmpty()
        val d1 = md.frames[Tf.D1].orEmpty()
        val intr = when { m5.isNotEmpty() -> m5; m15.isNotEmpty() -> m15; else -> h1 }
        if (intr.isEmpty()) return SpotInfo(ok = false)
        val spot = intr.last().c
        val lastT = intr.last().t
        val isOpen = marketOpen(now, a, lastT)
        val days = dayTable(if (h1.isNotEmpty()) h1 else intr, a)
        val fine = dayTable(intr, a)
        if (fine.isNotEmpty()) {
            val barMin = if (intr === m5) 5 else if (intr === m15) 15 else 60
            val need = 60 / barMin
            val firstPartial = a.dayMode == DayMode.FX_NY17 &&
                intr.first().t > sessionWindows(fine.first().date).dayOpen + 20 * 60
            for ((k, f) in fine.withIndex()) {
                if (f.n < need) continue
                val idx = days.indexOfFirst { it.date == f.date }
                if (k == 0 && (firstPartial || a.dayMode != DayMode.FX_NY17)) {
                    if (idx >= 0) { days[idx].h = max(days[idx].h, f.h); days[idx].l = min(days[idx].l, f.l) }
                    continue
                }
                if (idx >= 0) { days[idx].o = f.o; days[idx].h = f.h; days[idx].l = f.l; days[idx].c = f.c }
                else days.add(f.copy())
            }
            days.sortBy { it.date }
        }
        if (days.isEmpty()) return SpotInfo(ok = false)
        val curTd = tradingDate(lastT, a)
        val stale = now - lastT > 3 * 3600
        val cur: DayBar?
        val prev: DayBar?
        val curDate: LocalDate
        if (isOpen && !stale && days.last().date == curTd) {
            cur = days.last(); prev = if (days.size > 1) days[days.size - 2] else null; curDate = cur.date
        } else {
            cur = null; prev = days.last(); curDate = days.last().date
        }
        val completed = if (cur != null) days.dropLast(1) else days
        val rng = completed.map { it.h - it.l }
        val adr5 = if (rng.size >= 5) rng.takeLast(5).average() else null
        val adr20 = if (rng.size >= 20) rng.takeLast(20).average() else if (rng.size >= 5) rng.average() else null
        val atrD = if (d1.size > 20) Ind.last(Ind.atr(d1)).orNull() else null
        val atrH1 = if (h1.size > 20) Ind.last(Ind.atr(h1)).orNull() else null
        val refDate = maxOf(curDate, nextTradingDate(now, a))

        val sessions = LinkedHashMap<String, SessionInfo>()
        if (a.dayMode != DayMode.EXCHANGE) {
            val w = sessionWindows(curDate)
            for ((nm, win) in listOf("asia" to w.asia, "london" to w.london, "ny" to w.ny)) {
                val s = window(intr, win.first, win.second)
                if (s.isNotEmpty()) sessions[nm] = SessionInfo(nm, s.maxOf { it.h }, s.minOf { it.l }, win.first, win.second, now >= win.second)
            }
        }
        // tuần / tháng trước
        val weekKey = { d: LocalDate -> d.with(DayOfWeek.MONDAY) }
        val curWeek = weekKey(refDate)
        val prevWeekDays = days.filter { weekKey(it.date) < curWeek }
        val pwKey = prevWeekDays.lastOrNull()?.let { weekKey(it.date) }
        val pw = prevWeekDays.filter { weekKey(it.date) == pwKey }
        val curMonth = YearMonth.from(refDate)
        val prevMonthDays = days.filter { YearMonth.from(it.date) < curMonth }
        val pmKey = prevMonthDays.lastOrNull()?.let { YearMonth.from(it.date) }
        val pm = prevMonthDays.filter { YearMonth.from(it.date) == pmKey }
        // dùng D1 cho tuần/tháng nếu dữ liệu ngày từ H1 không đủ dài
        val d1Days = d1.map { tradingDateD1(it.t, a) to it }
        val pwh: Double?
        val pwl: Double?
        if (pw.isNotEmpty()) { pwh = pw.maxOf { it.h }; pwl = pw.minOf { it.l } } else {
            val x = d1Days.filter { weekKey(it.first) < curWeek }
            val k = x.lastOrNull()?.let { weekKey(it.first) }
            val y = x.filter { weekKey(it.first) == k }.map { it.second }
            pwh = y.maxOfOrNull { it.h }; pwl = y.minOfOrNull { it.l }
        }
        val pmh: Double?
        val pml: Double?
        val pmD1 = d1Days.filter { YearMonth.from(it.first) < curMonth }
        val pmD1Key = pmD1.lastOrNull()?.let { YearMonth.from(it.first) }
        val pmBars = pmD1.filter { YearMonth.from(it.first) == pmD1Key }.map { it.second }
        if (pmBars.size >= 10 || pm.isEmpty()) { pmh = pmBars.maxOfOrNull { it.h }; pml = pmBars.minOfOrNull { it.l } }
        else { pmh = pm.maxOf { it.h }; pml = pm.minOf { it.l } }

        var info = SpotInfo(
            ok = true, price = spot, lastT = lastT, isOpen = isOpen, stale = stale, curDate = curDate,
            adr5 = adr5, adr20 = adr20, atrD = atrD, atrH1 = atrH1,
            pdh = prev?.h, pdl = prev?.l, pdc = prev?.c, pwh = pwh, pwl = pwl, pmh = pmh, pml = pml,
            sessions = sessions, prevDate = prev?.date,
            dayChangePct = prev?.c?.let { (spot / it - 1) * 100 },
        )
        if (cur != null) {
            val dOpen = cur.o
            val hi = cur.h
            val lo = cur.l
            val r = hi - lo
            val pos = if (r > 0) (spot - lo) / r else 0.5
            val state = when {
                adr20 != null && r > adr20 -> t("st_expand")
                adr20 != null && r < 0.5 * adr20 -> t("st_squeeze")
                else -> t("st_normal")
            }
            val sw = ArrayList<String>()
            if (info.pdh != null && hi > info.pdh!! && spot < info.pdh!!) sw.add("pdh_sweep")
            if (info.pdl != null && lo < info.pdl!! && spot > info.pdl!!) sw.add("pdl_sweep")
            val asia = sessions["asia"]
            if (asia != null && asia.done) {
                val w = sessionWindows(curDate)
                val after = window(intr, w.asia.second, w.dayClose)
                if (after.isNotEmpty()) {
                    if (after.maxOf { it.h } > asia.high && spot < asia.high) sw.add("asia_h_sweep")
                    if (after.minOf { it.l } < asia.low && spot > asia.low) sw.add("asia_l_sweep")
                    if (spot > asia.high) sw.add("above_asia")
                    if (spot < asia.low) sw.add("below_asia")
                }
            }
            val control = when {
                spot > dOpen && pos > 0.5 -> t("ctl_bull")
                spot < dOpen && pos < 0.5 -> t("ctl_bear")
                else -> t("ctl_mixed")
            }
            info = info.copy(
                dailyOpen = dOpen, dayHigh = hi, dayLow = lo, dayPos = pos, vsOpen = spot - dOpen,
                adrUsed = adr20?.let { r / it * 100 }, state = state, sweeps = sw.map { t("sw_$it") }, sweepCodes = sw, control = control,
            )
        } else {
            info = if (isOpen) info.copy(state = t("st_stale", Fmt.timeDate(lastT)), control = t("ctl_stale"))
            else info.copy(state = t("st_closed"), control = t("ctl_closed"))
        }
        return info
    }

    /** Ngày của nến D1 Yahoo (timestamp D1 có thể là 23:00 UTC hôm trước) → cộng 3 giờ rồi lấy ngày UTC. */
    fun tradingDateD1(t: Long, @Suppress("UNUSED_PARAMETER") a: Asset? = null): LocalDate =
        Instant.ofEpochSecond(t + 3 * 3600).atZone(ZoneOffset.UTC).toLocalDate()

    // ------------------------------------------------------------------ Kỹ thuật đa khung
    val TF_ORDER = listOf(Tf.MN, Tf.W1, Tf.D1, Tf.H4, Tf.H1, Tf.M15, Tf.M5)
    private val TF_SWING = mapOf(Tf.MN to 2, Tf.W1 to 2, Tf.D1 to 3, Tf.H4 to 3, Tf.H1 to 3, Tf.M15 to 3, Tf.M5 to 3)

    fun analyzeTf(df: List<Candle>?, tf: Tf): TfResult {
        if (df == null || df.size < 30) return TfResult(false, tf)
        val c = df.closes()
        val px = c.last()
        val e = mapOf(20 to Ind.last(Ind.ema(c, 20)).orNull(), 50 to Ind.last(Ind.ema(c, 50)).orNull(),
            100 to Ind.last(Ind.ema(c, 100)).orNull(), 200 to Ind.last(Ind.ema(c, 200)).orNull())
        val r = Ind.last(Ind.rsi(c)).orNull()
        val hist = Ind.last(Ind.macd(c).third).orNull()
        val atr = Ind.last(Ind.atr(df)).orNull()
        val sw = TF_SWING[tf] ?: 3
        val ms = SMC.marketStructure(df, sw, sw)
        val above = e.values.filterNotNull().map { px > it }
        val all = e.values.all { it != null }
        val stackUp = all && e[20]!! > e[50]!! && e[50]!! > e[100]!! && e[100]!! > e[200]!!
        val stackDn = all && e[20]!! < e[50]!! && e[50]!! < e[100]!! && e[100]!! < e[200]!!
        var emaScore = if (above.isNotEmpty()) above.sumOf { (if (it) 1 else -1).toDouble() } / above.size else 0.0
        if (stackUp) emaScore = min(1.0, emaScore + 0.25)
        if (stackDn) emaScore = max(-1.0, emaScore - 0.25)
        val macdS = sgn(hist)
        val comp = 0.5 * ms.bias + 0.3 * emaScore + 0.2 * macdS
        val dir = if (comp > 0.35) 1 else if (comp < -0.35) -1 else 0
        val verdict = t(when (dir) { 1 -> "v_up"; -1 -> "v_down"; else -> "v_side" })
        val mom = t(when {
            r != null && r > 70 -> "mom_ob"
            r != null && r < 30 -> "mom_os"
            r != null && r > 55 -> "mom_up"
            r != null && r < 45 -> "mom_down"
            else -> "mom_neutral"
        })
        return TfResult(true, tf, px, e, r, hist, atr, ms, emaScore, macdS, comp, verdict, mom, dir)
    }

    fun analyzeTechnical(md: MarketData, spot: SpotInfo): TechResult {
        val fr = md.frames
        val tfs = TF_ORDER.associateWith { analyzeTf(fr[it], it) }
        val w = mapOf(Tf.MN to 0.10, Tf.W1 to 0.15, Tf.D1 to 0.35, Tf.H4 to 0.25, Tf.H1 to 0.15)
        var num = 0.0
        var den = 0.0
        for ((k, wk) in w) { val t = tfs[k]!!; if (t.ok) { num += wk * t.composite; den += wk } }
        val comp = if (den > 0) num / den else 0.0
        val px = spot.price
        val obs = ArrayList<Zone>()
        val fvgs = ArrayList<Zone>()
        for (tf in listOf(Tf.H4, Tf.H1, Tf.M15)) {
            val df = fr[tf] ?: continue
            if (df.size < 40) continue
            val a = Ind.atr(df)
            SMC.orderBlocks(df, a, lookback = if (tf != Tf.M15) 220 else 300).forEach { it.tf = tf.label; obs.add(it) }
            val la = Ind.last(a)
            val minGap = if (la.isNaN()) 0.0 else la * 0.15
            SMC.fairValueGaps(df, 150, minGap).forEach { it.tf = tf.label; fvgs.add(it) }
        }
        val lim = 3 * (spot.adr20 ?: spot.atrD ?: (px * 0.01))
        val fObs = obs.filter { abs(it.mid - px) <= lim }.sortedBy { abs(it.mid - px) }
        val fFvg = fvgs.filter { abs(it.mid - px) <= lim }.sortedBy { abs(it.mid - px) }
        var pd = 0 to Double.NaN
        var fib: Fib? = null
        val h4 = tfs[Tf.H4]!!
        if (h4.ok) {
            val hs = h4.ms.swings.filter { it.kind == 'H' }
            val ls = h4.ms.swings.filter { it.kind == 'L' }
            if (hs.isNotEmpty() && ls.isNotEmpty()) pd = SMC.premiumDiscount(px, hs.takeLast(3).maxOf { it.price }, ls.takeLast(3).minOf { it.price })
            fib = SMC.fibonacci(h4.ms.swings)
        }
        var eqh = emptyList<Double>()
        var eql = emptyList<Double>()
        val h1 = tfs[Tf.H1]!!
        if (h1.ok) {
            val tol = 0.1 * (h1.atr ?: 0.0)
            if (tol > 0) { val r = SMC.equalLevels(h1.ms.swings, tol, fr[Tf.H1].orEmpty()); eqh = r.first; eql = r.second }
        }
        return TechResult(tfs, comp, fObs, fFvg, pd.first, pd.second, fib, eqh, eql)
    }

    // ------------------------------------------------------------------ Thanh khoản
    fun roundLevels(px: Double, step: Double, n: Int = 2): Pair<List<Double>, List<Double>> {
        val base = floor(px / step) * step
        val above = (1..n).map { base + step * it }
        val below = (0 until n).map { base - step * it }.filter { it < px }
        return above to below
    }

    fun analyzeLiquidity(spot: SpotInfo, tech: TechResult): Liquidity {
        val px = spot.price
        val above = ArrayList<Level>()
        val below = ArrayList<Level>()
        fun add(code: String, v: Double?) {
            if (v == null || v.isNaN()) return
            (if (v > px) above else below).add(Level(mutableListOf(code), v, v - px))
        }
        add("PDH", spot.pdh)
        add("PDL", spot.pdl)
        add("PWH", spot.pwh)
        add("PWL", spot.pwl)
        add("PMH", spot.pmh)
        add("PML", spot.pml)
        spot.sessions["asia"]?.let { add("ASIA_H", it.high); add("ASIA_L", it.low) }
        if (spot.dayHigh != null && spot.isOpen) { add("DAY_H", spot.dayHigh); add("DAY_L", spot.dayLow) }
        tech.eqh.forEach { add("EQH", it) }
        tech.eql.forEach { add("EQL", it) }
        for (tf in listOf(Tf.H4, Tf.H1)) {
            val tr = tech.tfs[tf] ?: continue
            if (!tr.ok) continue
            tr.ms.swings.filter { it.kind == 'H' }.takeLast(3).forEach { add("SWH_${tf.label}", it.price) }
            tr.ms.swings.filter { it.kind == 'L' }.takeLast(3).forEach { add("SWL_${tf.label}", it.price) }
        }
        val adr = spot.adr20 ?: spot.atrD ?: (px * 0.01)
        val (ab, be) = roundLevels(px, niceStep(adr * 0.7))
        ab.forEach { add("ROUND", it) }
        be.forEach { add("ROUND", it) }
        above.sortBy { it.price }
        below.sortByDescending { it.price }
        val tol = 0.15 * (spot.atrH1 ?: (adr / 6))
        fun dedup(arr: List<Level>): List<Level> {
            val out = ArrayList<Level>()
            for (x in arr) {
                val lastL = out.lastOrNull()
                if (lastL != null && abs(x.price - lastL.price) < tol) {
                    x.codes.forEach { if (it !in lastL.codes) lastL.codes.add(it) }
                    continue
                }
                out.add(x.copy(codes = x.codes.toMutableList()))
            }
            return out
        }
        return Liquidity(dedup(above).take(10), dedup(below).take(10))
    }

    // ------------------------------------------------------------------ Liên thị trường
    private val YIELD_KEYS = setOf("US10Y")

    private fun dailyMap(bars: List<Candle>): LinkedHashMap<LocalDate, Double> {
        val m = LinkedHashMap<LocalDate, Double>()
        for (b in bars) m[tradingDateD1(b.t)] = b.c
        return m
    }

    fun analyzeIntermarket(md: MarketData): InterResult {
        val d1 = md.frames[Tf.D1].orEmpty()
        if (d1.size < 30 || md.inter.isEmpty()) return InterResult(false)
        val eu = dailyMap(d1)
        val dates = eu.keys.toList()
        val euVals = eu.values.toList()
        val euR = HashMap<LocalDate, Double>()
        for (i in 1 until dates.size) euR[dates[i]] = euVals[i] / euVals[i - 1] - 1
        val euChg5 = if (euVals.size > 5) (euVals.last() / euVals[euVals.size - 6] - 1) * 100 else null
        val rows = ArrayList<InterRow>()
        for ((name, bars) in md.inter) {
            if (bars.size < 10) continue
            val s = dailyMap(bars)
            val sd = s.keys.toList()
            val sv = s.values.toList()
            val isY = name in YIELD_KEYS
            val r = HashMap<LocalDate, Double>()
            for (i in 1 until sd.size) r[sd[i]] = if (isY) sv[i] - sv[i - 1] else sv[i] / sv[i - 1] - 1
            val common = dates.filter { euR.containsKey(it) && r.containsKey(it) }
            val a = common.map { euR[it]!! }
            val b = common.map { r[it]!! }
            val chg5 = if (sv.size > 5) (if (isY) sv.last() - sv[sv.size - 6] else (sv.last() / sv[sv.size - 6] - 1) * 100) else null
            rows.add(InterRow(name, sv.last(), chg5, if (isY) "pt" else "%", Ind.corr(a, b, 5), Ind.corr(a, b, 20), Ind.corr(a, b, 60)))
        }
        if (rows.isEmpty()) return InterResult(false)
        val div = ArrayList<String>()
        for (r in rows) {
            if (r.c20 != null && r.c60 != null && abs(r.c20 - r.c60) > 0.4) {
                div.add(t("div_regime", r.name, Fmt.signed(r.c20), Fmt.signed(r.c60)))
            }
            if (r.c60 != null && abs(r.c60) >= 0.5 && r.chg5 != null && euChg5 != null) {
                val thr = if (r.code in YIELD_KEYS) 0.05 else 0.3
                val expected = sgn(r.c60) * sgn(r.chg5, thr)
                val actual = sgn(euChg5, 0.3)
                if (expected != 0 && actual != 0 && expected != actual) {
                    div.add(t("div_against", r.name, t(if (r.c60 > 0) "w_same" else "w_opposite")))
                }
            }
        }
        val spx = rows.firstOrNull { it.code == "SPX" }
        val vix = rows.firstOrNull { it.code == "VIX" }
        var risk = 0
        if (spx?.chg5 != null && vix?.chg5 != null) {
            risk = if (spx.chg5 > 0 && vix.chg5 < 0) 1 else if (spx.chg5 < 0 && vix.chg5 > 0) -1 else 0
        }
        val top = rows.filter { it.c20 != null }.maxByOrNull { abs(it.c20!!) }
        return InterResult(true, rows, div, risk, top?.let { t("driver_fmt", it.name, Fmt.signed(it.c20)) } ?: "—", euChg5)
    }

    // ------------------------------------------------------------------ Dòng tiền
    fun analyzeFlow(md: MarketData, spot: SpotInfo): FlowResult {
        val a = md.asset
        val own = md.frames[Tf.M15].orEmpty()
        val ownVol = own.takeLast(200).sumOf { it.v } > 0
        val src: List<Candle>
        val inverse: Boolean
        val srcName: String
        if (ownVol) { src = own; inverse = false; srcName = t("flow_src_own", a.name) }
        else if (md.volumeProxyM15.sumOf { it.v } > 0) { src = md.volumeProxyM15; inverse = a.volumeProxyInverse; srcName = t("flow_src_fut", a.volumeProxy) }
        else { src = emptyList(); inverse = false; srcName = "" }
        // Profile phiên trước (TPO nếu không có volume)
        val profBars = if (own.isNotEmpty()) own else md.frames[Tf.H1].orEmpty()
        val adr = spot.adr20 ?: spot.atrD ?: (spot.price * 0.01)
        val tick = niceStep(adr / 20)
        val prevBars = spot.prevDate?.let { d -> profBars.filter { tradingDate(it.t, a) == d } }.orEmpty()
        val prevProfile = if (prevBars.size >= 8) SMC.volumeProfile(prevBars, tick) else null
        val curBars = spot.curDate?.let { d -> profBars.filter { tradingDate(it.t, a) == d } }.orEmpty()
        val curProfile = if (curBars.size >= 8 && spot.dailyOpen != null) SMC.volumeProfile(curBars, tick) else null
        if (src.isEmpty() || spot.curDate == null || spot.dailyOpen == null) {
            return FlowResult(false, srcName, prevProfile = prevProfile, curProfile = curProfile)
        }
        val sess = src.filter { tradingDate(it.t, a) == spot.curDate }
        if (sess.size < 4 || sess.sumOf { it.v } <= 0) return FlowResult(false, srcName, prevProfile = prevProfile, curProfile = curProfile)
        val mult = if (inverse) -1 else 1
        val cum = SMC.deltaProxy(sess).sum() * mult
        val vw = SMC.vwap(sess)
        val lastC = sess.last().c
        val side = if (vw == null) 0 else sgn(lastC - vw, lastC * 0.0001) * mult
        val pxChg = (sess.last().c - sess.first().o) * mult
        val div = if (sgn(cum) != 0 && sgn(pxChg) != 0 && sgn(cum) != sgn(pxChg)) t("flow_div") else null
        return FlowResult(true, srcName, cum, side, div, prevProfile, curProfile)
    }

    // ------------------------------------------------------------------ Thống kê lịch sử
    private fun d1Signal(d1: List<Candle>): DoubleArray {
        val c = d1.closes()
        val e20 = Ind.ema(c, 20)
        val e50 = Ind.ema(c, 50)
        val e200 = Ind.ema(c, 200)
        val h = Ind.macd(c).third
        val r = Ind.rsi(c)
        return DoubleArray(c.size) { i ->
            val parts = doubleArrayOf(e20[i] - e50[i], c[i] - e200[i], h[i], r[i] - 50, c[i] - e20[i])
            if (parts.any { it.isNaN() }) Double.NaN else parts.sumOf { Math.signum(it) } / 5
        }
    }

    fun statsBacktest(md: MarketData): StatsResult {
        val raw = md.frames[Tf.D1].orEmpty()
        val d = if (md.asset.dayMode == DayMode.UTC_7D) raw else raw.filter {
            val w = tradingDateD1(it.t).dayOfWeek; w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY
        }
        if (d.size < 300) return StatsResult(false)
        val dates = d.map { tradingDateD1(it.t) }
        val c = d.closes()
        // mùa vụ theo tháng
        val monthClose = LinkedHashMap<YearMonth, Double>()
        for (i in d.indices) monthClose[YearMonth.from(dates[i])] = c[i]
        val mk = monthClose.keys.toList()
        val mv = monthClose.values.toList()
        val nd = nextTradingDate(md.nowSec, md.asset)
        val mret = (1 until mk.size - 1).filter { mk[it].month == nd.month }.map { (mv[it] / mv[it - 1] - 1) * 100 }
        // thứ trong tuần
        val wret = (1 until d.size).filter { dates[it].dayOfWeek == nd.dayOfWeek }.map { (c[it] / c[it - 1] - 1) * 100 }
        val sig = d1Signal(d)
        val atr = Ind.atr(d)
        val n1 = DoubleArray(d.size) { if (it + 1 < d.size) c[it + 1] - c[it] else Double.NaN }
        val n5 = DoubleArray(d.size) { if (it + 5 < d.size) c[it + 5] - c[it] else Double.NaN }
        val startT = d.first().t + 300L * 86400
        val idx = d.indices.filter { d[it].t >= startT && !sig[it].isNaN() && !atr[it].isNaN() && !n1[it].isNaN() && !n5[it].isNaN() }
        val cur = sig.last()
        var prob1: Triple<Double, Double, Double>? = null
        var prob5: Triple<Double, Double, Double>? = null
        var n = 0
        if (!cur.isNaN()) {
            val bucket = (cur * 10).roundToInt()
            val sub = idx.filter { (sig[it] * 10).roundToInt() == bucket }
            n = sub.size
            if (sub.size >= 40) {
                fun dist(col: DoubleArray, k: Double): Triple<Double, Double, Double> {
                    val up = sub.count { col[it] > k * atr[it] }.toDouble() / sub.size
                    val dn = sub.count { col[it] < -k * atr[it] }.toDouble() / sub.size
                    return Triple(up * 100, dn * 100, (1 - up - dn) * 100)
                }
                prob1 = dist(n1, 0.3); prob5 = dist(n5, 1.0)
            }
        }
        val split = ZonedDateTime.of(2020, 1, 1, 0, 0, 0, 0, ZoneOffset.UTC).toEpochSecond()
        fun bt(part: List<Int>): Backtest? {
            val trades = ArrayList<Double>()
            for (i in part) {
                val pos = if (sig[i] >= 0.6) 1 else if (sig[i] <= -0.6) -1 else 0
                if (pos != 0) trades.add(pos * n1[i] / atr[i])
            }
            if (trades.size < 30) return null
            val wins = trades.filter { it > 0 }
            val losses = trades.filter { it < 0 }
            var eq = 0.0
            var peak = 0.0
            var mdd = 0.0
            for (t in trades) { eq += t; peak = max(peak, eq); mdd = min(mdd, eq - peak) }
            return Backtest(trades.size, wins.size * 100.0 / trades.size, trades.average(),
                if (losses.isNotEmpty() && losses.sum() < 0) wins.sum() / -losses.sum() else null, mdd)
        }
        val ins = idx.filter { d[it].t < split }
        val oos = idx.filter { d[it].t >= split }
        return StatsResult(
            ok = true, years = "${dates.first().year}–${dates.last().year}", signal = cur.orNull(), n = n,
            prob1d = prob1, prob5d = prob5,
            monthUp = if (mret.isNotEmpty()) mret.count { it > 0 } * 100.0 / mret.size else null,
            monthMean = if (mret.isNotEmpty()) mret.average() else null, monthN = mret.size,
            weekdayUp = if (wret.isNotEmpty()) wret.count { it > 0 } * 100.0 / wret.size else null,
            weekdayMean = if (wret.isNotEmpty()) wret.average() else null,
            btIns = bt(ins), btOos = bt(oos),
            btRule = t("bt_rule"),
        )
    }

    // ------------------------------------------------------------------ Chấm điểm
    /** Nhóm điểm và trọng số. Tên hiển thị: khóa grp_<key>. */
    val GROUPS = linkedMapOf("tech" to 0.30, "mom" to 0.15, "flow" to 0.20, "inter" to 0.20, "stats" to 0.15)

    fun scoring(md: MarketData, spot: SpotInfo, tech: TechResult, inter: InterResult, flow: FlowResult, st: StatsResult): ScoreResult {
        val a = md.asset
        val rows = ArrayList<ScoreRow>()
        fun add(id: String, g: String, sig: Int, conf: Double, why: String, has: Boolean = true) {
            rows.add(ScoreRow(id, t("row_$id"), g, if (has) sig else null, if (has) conf else 0.0, why, has))
        }
        val atrH1 = spot.atrH1 ?: ((spot.adr20 ?: spot.price * 0.01) / 6)
        // 1. Vị trí trong ngày
        if (spot.isOpen && spot.dailyOpen != null && spot.vsOpen != null && spot.dayPos != null) {
            val s = sgn(spot.vsOpen, 0.05 * atrH1)
            val sig = if (s > 0 && spot.dayPos > 0.5) 1 else if (s < 0 && spot.dayPos < 0.5) -1 else 0
            add("daypos", "tech", sig, 0.6, t("why_daypos", Fmt.signedDist(a, spot.vsOpen, spot.price), (spot.dayPos * 100).roundToInt()))
        } else {
            add("daypos", "tech", 0, 0.0, t(if (spot.isOpen) "why_stale_noscore" else "why_closed_noscore"), false)
        }
        // 2. Cấu trúc
        val tc = tech.composite
        val tf = tech.tfs
        add("structure", "tech", sgn(tc, 0.25), min(1.0, 0.4 + abs(tc)),
            t("why_structure", Fmt.signed(tc), tf[Tf.D1]?.verdict, tf[Tf.H4]?.verdict, tf[Tf.W1]?.verdict), tf[Tf.D1]?.ok == true)
        // 3. Động lượng RSI/MACD
        val momTfs = listOf(Tf.D1, Tf.H4).mapNotNull { tf[it] }.filter { it.ok && it.rsi != null }
        if (momTfs.isNotEmpty()) {
            val v = momTfs.map { 0.5 * sgn(it.rsi!! - 50, 5.0) + 0.5 * it.macdS }.average()
            var sig = sgn(v, 0.4)
            val d1r = tf[Tf.D1]?.rsi
            var note = ""
            if (sig > 0 && d1r != null && d1r > 75) { sig = 0; note = t("why_mom_ob") }
            if (sig < 0 && d1r != null && d1r < 25) { sig = 0; note = t("why_mom_os") }
            add("momentum", "mom", sig, 0.5, momTfs.joinToString("; ") {
                t("why_mom_tf", it.tf.label, Fmt.num(it.rsi, 0), t(if (it.macdS > 0) "macd_pos" else if (it.macdS < 0) "macd_neg" else "macd_zero"))
            } + note)
        } else add("momentum", "mom", 0, 0.0, t("why_na"), false)
        // 4. EMA
        val emaTfs = listOf(Tf.D1, Tf.H4).mapNotNull { tf[it] }.filter { it.ok }
        if (emaTfs.isNotEmpty()) {
            val v = emaTfs.map { it.emaScore }.average()
            add("ema", "mom", sgn(v, 0.3), 0.4, emaTfs.joinToString("; ") { t("why_ema_tf", it.tf.label, Fmt.signed(it.emaScore)) } + t("why_ema_suffix"))
        } else add("ema", "mom", 0, 0.0, t("why_na"), false)
        // 5. Dòng tiền
        if (flow.volumeOk && flow.cumDelta != null && spot.isOpen) {
            val s1 = sgn(flow.cumDelta)
            val s2 = flow.vwapSide
            var sig = if (s1 == s2) s1 else 0
            if (flow.divergence != null) sig = 0
            add("volume", "flow", sig, 0.35, t("why_volume",
                (if (flow.cumDelta >= 0) "+" else "−") + Fmt.compact(abs(flow.cumDelta)),
                t(if (s2 > 0) "w_above" else if (s2 < 0) "w_below" else "w_at"), flow.source) + (flow.divergence?.let { "; $it" } ?: ""))
        } else add("volume", "flow", 0, 0.0, t(if (flow.source.isEmpty()) "why_novolume" else "why_nosession"), false)
        // 6. Thanh khoản
        if (spot.isOpen && spot.dailyOpen != null) {
            val sw = spot.sweepCodes
            val bull = sw.any { it == "pdl_sweep" || it == "asia_l_sweep" }
            val bear = sw.any { it == "pdh_sweep" || it == "asia_h_sweep" }
            add("liquidity", "flow", if (bull && !bear) 1 else if (bear && !bull) -1 else 0, 0.5,
                if (spot.sweeps.isNotEmpty()) spot.sweeps.joinToString("; ") else t("why_nosweep"))
        } else add("liquidity", "flow", 0, 0.0, t("why_closed_stale"), false)
        // 7. Market profile
        val pp = flow.prevProfile
        if (pp != null) {
            val px = spot.price
            val sig = if (px > pp.vah) 1 else if (px < pp.val_) -1 else 0
            add("profile", "flow", sig, 0.4, t("why_profile", t(if (sig > 0) "pf_above" else if (sig < 0) "pf_below" else "pf_inside"),
                Fmt.price(a, pp.poc), if (pp.tpo) " (TPO)" else ""))
        } else add("profile", "flow", 0, 0.0, t("why_noprofile"), false)
        // 8. DXY
        val ir = inter.rows.associateBy { it.code }
        val dxy = ir["DXY"]
        if (dxy != null && dxy.chg5 != null && dxy.c60 != null && abs(dxy.c60) >= 0.3) {
            add("dxy", "inter", sgn(dxy.c60) * sgn(dxy.chg5, 0.15), 0.3,
                t("why_dxy", Fmt.pct(dxy.chg5), Fmt.signed(dxy.c60), t(if (dxy.c60 < 0) "w_opposite" else "w_same")))
        } else add("dxy", "inter", 0, 0.0, t(if (dxy == null) "why_nodxy" else "why_dxy_weak"), false)
        // 9. Liên thị trường
        val others = inter.rows.filter { it.code != "DXY" && it.code != "VIX" && it.c60 != null && abs(it.c60) >= 0.3 && it.chg5 != null }
        if (inter.ok && others.isNotEmpty()) {
            val tot = others.sumOf { it.c60!! * sgn(it.chg5, if (it.code in YIELD_KEYS) 0.05 else 0.3) }
            add("inter", "inter", sgn(tot, 0.25), 0.4, others.joinToString("; ") {
                t("why_inter_item", it.name, if (it.unit == "%") Fmt.pct(it.chg5) else Fmt.signed(it.chg5), Fmt.signed(it.c60))
            })
        } else add("inter", "inter", 0, 0.0, t("why_nointer"), false)
        // 10. Tâm lý rủi ro
        val spx = ir["SPX"]
        if (inter.ok && spx?.c60 != null && abs(spx.c60) >= 0.2 && inter.risk != 0) {
            add("risk", "inter", inter.risk * sgn(spx.c60), 0.3,
                t("why_risk", t(if (inter.risk > 0) "risk_on" else "risk_off"), t(if (spx.c60 > 0) "w_same" else "w_opposite"), Fmt.signed(spx.c60)))
        } else add("risk", "inter", 0, 0.0, t(if (inter.risk == 0) "why_risk_neutral" else "why_risk_unrelated"),
            inter.ok && inter.risk == 0 && spx != null)
        // 11. Xác suất lịch sử
        val p = st.prob1d
        if (st.ok && p != null) {
            add("prob", "stats", sgn(p.first - p.second, 6.0), 0.4,
                t("why_prob", Fmt.signed(st.signal, 1), st.years, p.first.roundToInt(), p.second.roundToInt(), st.n))
        } else add("prob", "stats", 0, 0.0, t("why_noprob"), false)
        // 12. Mùa vụ
        if (st.ok && st.monthUp != null && st.monthN >= 5) {
            val sig = if (st.monthUp >= 62) 1 else if (st.monthUp <= 38) -1 else 0
            add("season", "stats", sig, 0.2, t("why_season", st.monthUp.roundToInt(), Fmt.pct(st.monthMean), st.monthN))
        } else add("season", "stats", 0, 0.0, t("why_noseason"), false)

        // ---- tổng hợp có trọng số
        val gs0 = GROUPS.map { (k, w) ->
            val rr = rows.filter { it.group == k && it.has && it.conf > 0 }
            val sc = if (rr.isEmpty()) null else rr.sumOf { it.sig!! * it.conf } / rr.sumOf { it.conf }
            Triple(k, w, sc to rr.size)
        }
        val tw = gs0.filter { it.third.first != null }.sumOf { it.second }
        val groups = gs0.map { (k, w, s) ->
            GroupScore(k, t("grp_$k"), w, s.first, s.second, if (s.first != null && tw > 0) w / tw else 0.0)
        }
        val total = groups.filter { it.score != null }.sumOf { it.score!! * it.wNorm }
        val cls = t(when {
            total >= 0.5 -> "cls_strong_up"
            total >= 0.2 -> "cls_up"
            total > -0.2 -> "cls_neutral"
            total > -0.5 -> "cls_down"
            else -> "cls_strong_down"
        })
        val vr = rows.filter { it.has && it.conf > 0 }
        val ts = sgn(total, 0.05)
        val agree = vr.filter { it.sig == ts && it.sig != 0 }
        val against = vr.filter { it.sig == -ts && it.sig != 0 }
        val neutral = vr.filter { it.sig == 0 }
        val coverage = rows.count { it.has }.toDouble() / rows.size
        val nonTech = groups.filter { it.score != null && it.key != "tech" && it.key != "mom" }
        val ntw = nonTech.sumOf { it.w }
        val other = if (ntw > 0) nonTech.sumOf { it.score!! * it.w } / ntw else 0.0
        return ScoreResult(rows, groups, total, cls, agree, against, neutral, coverage, other)
    }

    // ------------------------------------------------------------------ Kế hoạch & kịch bản
    private data class Cand(val lo: Double, val hi: Double, val why: String, val w: Int, var conf: Int = 0)

    private fun zoneCandidates(dir: Int, px: Double, tech: TechResult, liq: Liquidity, flow: FlowResult, atrH1: Double): List<Cand> {
        val out = ArrayList<Cand>()
        for (ob in tech.obs) {
            if (ob.dir == dir && ((dir > 0 && ob.top < px) || (dir < 0 && ob.bottom > px))) {
                out.add(Cand(ob.bottom, ob.top, t("z_ob", ob.tf, Fmt.timeDate(ob.t), t(if (ob.mitigated) "z_mitigated" else "z_fresh")),
                    if (ob.tf != "M15") 3 else 2))
            }
        }
        for (g in tech.fvgs) {
            if (g.dir == dir && ((dir > 0 && g.top < px) || (dir < 0 && g.bottom > px))) {
                out.add(Cand(g.bottom, g.top, t("z_fvg", g.tf, Fmt.timeDate(g.t)), if (g.tf != "M15") 2 else 1))
            }
        }
        val fib = tech.fib
        if (fib != null && ((dir > 0 && fib.upLeg) || (dir < 0 && !fib.upLeg))) {
            val x = fib.retracement["61.8%"]!!
            val y = fib.retracement["78.6%"]!!
            val lo = min(x, y)
            val hi = max(x, y)
            if ((dir > 0 && hi < px) || (dir < 0 && lo > px)) out.add(Cand(lo, hi, t("z_fib"), 2))
        }
        val pool = if (dir > 0) liq.below else liq.above
        for (l in pool.take(4)) {
            if (l.has("PDL", "PDH", "ASIA_H", "ASIA_L", "EQH", "EQL", "PWL", "PWH")) {
                val buf = 0.15 * atrH1
                val lo = l.price - buf
                val hi = l.price + buf
                if ((dir > 0 && hi >= px) || (dir < 0 && lo <= px)) continue
                out.add(Cand(lo, hi, t("z_liq", l.name), 2))
            }
        }
        flow.prevProfile?.let { pr ->
            val v = if (dir > 0) pr.val_ else pr.vah
            if ((dir > 0 && v < px) || (dir < 0 && v > px)) out.add(Cand(v - 0.1 * atrH1, v + 0.1 * atrH1, t(if (dir > 0) "z_val" else "z_vah"), 1))
        }
        for (z in out) z.conf = out.filter { it !== z && it.lo <= z.hi && it.hi >= z.lo }.sumOf { it.w } + z.w
        return out
    }

    fun buildPlan(dir: Int, spot: SpotInfo, tech: TechResult, liq: Liquidity, flow: FlowResult): Plan {
        val px = spot.price
        val adr = spot.adr20 ?: spot.atrD ?: (px * 0.01)
        val atrH1 = spot.atrH1 ?: (adr / 6)
        val cands = zoneCandidates(dir, px, tech, liq, flow, atrH1).filter { abs((it.lo + it.hi) / 2 - px) <= 1.2 * adr }
        if (cands.isEmpty()) return Plan(false, dir, t("plan_nopoi"))
        val sorted = cands.sortedBy { -(it.conf - abs((it.lo + it.hi) / 2 - px) / (0.25 * adr)) }
        val z = sorted.first()
        var lo = z.lo
        var hi = z.hi
        if (hi - lo > 0.5 * adr) { if (dir > 0) lo = hi - 0.25 * adr else hi = lo + 0.25 * adr }
        val buf = max(0.25 * atrH1, 0.05 * adr)
        val entry = (lo + hi) / 2
        var sl = if (dir > 0) lo - buf else hi + buf
        val tps: List<Level> = if (dir > 0) {
            val targets = liq.above.filter { it.price > entry + 0.5 * (entry - sl) }
            liq.below.filter { it.price > entry }.reversed() + targets
        } else {
            val targets = liq.below.filter { it.price < entry - 0.5 * (sl - entry) }
            liq.above.filter { it.price < entry }.reversed() + targets
        }
        val minRisk = max(0.8 * atrH1, 0.12 * adr)
        if (abs(entry - sl) < minRisk) sl = entry - dir * minRisk
        val risk = abs(entry - sl)
        val sel = ArrayList<Target>()
        for (tp in tps) {
            if (dir * (tp.price - entry) < 1.0 * risk) continue
            if (sel.isNotEmpty() && abs(tp.price - sel.last().price) < 0.4 * atrH1) continue
            sel.add(Target(tp.name, tp.price))
            if (sel.size == 3) break
        }
        while (sel.size < 3) {
            val k = sel.size + 1
            val base = sel.lastOrNull()?.price ?: entry
            sel.add(Target(t("tp_ext", k), base + dir * risk * (if (sel.isNotEmpty()) 1.5 else 2.0)))
        }
        val rr = sel.map { abs(it.price - entry) / risk }
        val valid = rr[0] >= 1.0 && rr[1] >= MIN_RR
        return Plan(true, dir, z.why, min(lo, hi), max(lo, hi), entry, sl, sel, rr, valid, z.conf,
            sorted.drop(1).take(3).map { it.why }, risk, abs(px - entry))
    }

    fun scenarios(spot: SpotInfo, tech: TechResult, liq: Liquidity, score: ScoreResult, st: StatsResult): Scenarios {
        val px = spot.price
        val asia = spot.sessions["asia"]
        val h1 = tech.tfs[Tf.H1]!!
        val atrH1 = spot.atrH1 ?: (px * 0.002)
        val sh = if (h1.ok && h1.ms.lastHigh != null) h1.ms.lastHigh.price else (spot.pdh ?: px)
        val sl = if (h1.ok && h1.ms.lastLow != null) h1.ms.lastLow.price else (spot.pdl ?: px)
        var ups = listOfNotNull(sh, if (asia != null && spot.isOpen) asia.high else null).filter { it > px }
        var dns = listOfNotNull(sl, if (asia != null && spot.isOpen) asia.low else null).filter { it < px }
        if (ups.isEmpty()) ups = liq.above.take(1).map { it.price }.ifEmpty { listOf(px + atrH1) }
        if (dns.isEmpty()) dns = liq.below.take(1).map { it.price }.ifEmpty { listOf(px - atrH1) }
        val upT = ups.max()
        val dnT = dns.min()
        val bullT = liq.above.filter { it.price > upT }.take(3)
        val bearT = liq.below.filter { it.price < dnT }.take(3)
        val supply = (tech.obs + tech.fvgs).filter { it.dir < 0 && it.bottom > px }.take(3)
        val demand = (tech.obs + tech.fvgs).filter { it.dir > 0 && it.top < px }.take(3)
        var rHi = liq.above.firstOrNull()?.price ?: px
        var rLo = liq.below.firstOrNull()?.price ?: px
        liq.above.firstOrNull { it.has("PDH", "ASIA_H") }?.let { rHi = it.price }
        liq.below.firstOrNull { it.has("PDL", "ASIA_L") }?.let { rLo = it.price }
        val prob = if (st.ok) st.prob1d else null
        var u: Double
        var d: Double
        var s: Double
        var basis: String
        if (prob != null) {
            u = prob.first; d = prob.second; s = prob.third
            basis = t("sc_basis_hist", st.years, Fmt.signed(st.signal, 1), st.n)
        } else {
            u = 33.3; d = 33.3; s = 33.4; basis = t("sc_basis_uniform")
        }
        val adj = max(-10.0, min(10.0, 10 * score.other))
        u += adj / 2; d -= adj / 2
        if (abs(score.total) < 0.2) { s += 5; u -= 2.5; d -= 2.5 }
        u = max(u, 1.0); d = max(d, 1.0); s = max(s, 1.0)
        val tot = u + d + s
        val ui = (u / tot * 100).roundToInt()
        val di = (d / tot * 100).roundToInt()
        basis += t("sc_basis_adj", Fmt.signed(adj, 0))
        return Scenarios(
            ScenarioSide(upT, bullT, supply, dnT), ScenarioSide(dnT, bearT, demand, upT),
            rHi, rLo, ui, di, 100 - ui - di, basis,
        )
    }

    // ------------------------------------------------------------------ Rủi ro & quyết định
    fun verdictName(v: String) = t("verdict_$v")

    fun risksAndVerdict(md: MarketData, spot: SpotInfo, tech: TechResult, liq: Liquidity, score: ScoreResult,
                        buy: Plan, sell: Plan, sc: Scenarios): Verdict {
        val a = md.asset
        val now = md.nowSec
        val px = spot.price
        val atrH1 = spot.atrH1 ?: (px * 0.002)
        val risks = ArrayList<String>()
        val horizon = now + 24 * 3600
        val hiEv = md.events.filter { it.impact == "High" && it.country in a.currencies && it.time in now..horizon }
        val soon = hiEv.filter { it.time <= now + NEWS_BLACKOUT_MIN * 60 }
        if (hiEv.isNotEmpty()) risks.add(t("risk_news", hiEv.take(5).joinToString("; ") { "${Fmt.timeDate(it.time)} ${it.country} ${it.title}" }))
        val near = (liq.above + liq.below).filter { abs(it.price - px) <= 0.4 * atrH1 }
        if (near.isNotEmpty()) risks.add(t("risk_stophunt", near.take(3).joinToString(", ") { "${it.name} ${Fmt.price(a, it.price)}" }))
        val utc = Instant.ofEpochSecond(now).atZone(ZoneOffset.UTC)
        val ny = Instant.ofEpochSecond(now).atZone(NY)
        when (a.dayMode) {
            DayMode.FX_NY17 -> {
                if (!spot.isOpen) risks.add(t("risk_fx_gap"))
                else if (ny.dayOfWeek == DayOfWeek.FRIDAY && ny.hour >= 12) risks.add(t("risk_friday"))
                else if (ny.hour in 16..17) risks.add(t("risk_rollover"))
            }
            DayMode.UTC_7D -> if (utc.dayOfWeek == DayOfWeek.SATURDAY || utc.dayOfWeek == DayOfWeek.SUNDAY) risks.add(t("risk_crypto_weekend"))
            DayMode.EXCHANGE -> if (!spot.isOpen) risks.add(t("risk_ex_closed"))
        }
        val r5 = tech.tfs[Tf.D1]?.rsi
        if (r5 != null && r5 > 75) risks.add(t("risk_rsi_ob", r5.roundToInt()))
        if (r5 != null && r5 < 25) risks.add(t("risk_rsi_os", r5.roundToInt()))
        if (score.coverage < 0.6) risks.add(t("risk_coverage", (score.coverage * 100).roundToInt()))

        val total = score.total
        val d1b = tech.tfs[Tf.D1]?.composite ?: 0.0
        val h4b = tech.tfs[Tf.H4]?.composite ?: 0.0
        val want = sgn(total, SCORE_TRADE_THRESHOLD)
        val reasons = ArrayList<String>()
        var verdict = "WAIT"
        var pick: Plan? = null
        if (want != 0) {
            val p = if (want > 0) buy else sell
            when {
                sgn(d1b, 0.35) == -want && sgn(h4b, 0.35) == -want -> reasons.add(t("rs_d1h4"))
                !p.ok -> reasons.add(p.why)
                !p.valid -> reasons.add(t("rs_rr", Fmt.num(p.rr[0], 1), Fmt.num(p.rr[1], 1), MIN_RR))
                score.coverage < 0.45 -> reasons.add(t("rs_coverage"))
                else -> { verdict = if (want > 0) "BUY" else "SELL"; pick = p }
            }
        } else reasons.add(t("rs_neutral", Fmt.signed(total), SCORE_TRADE_THRESHOLD))
        if (soon.isNotEmpty()) {
            reasons.add(t("rs_news", NEWS_BLACKOUT_MIN, soon.joinToString(", ") { "${Fmt.time(it.time)} ${it.title}" }))
            if (verdict != "WAIT") reasons.add(t("rs_news_wait", verdictName(verdict)))
        }
        if (spot.isOpen && spot.stale) {
            reasons.add(0, t("rs_stale", Fmt.timeDate(spot.lastT)))
            verdict = "WAIT"; pick = null
        }
        val confLevel = when {
            abs(total) >= 0.5 && score.coverage >= 0.7 -> 2
            abs(total) >= 0.2 && score.coverage >= 0.5 -> 1
            else -> 0
        }
        val invalid = ArrayList<String>()
        pick?.let { invalid.add(t("inv_sl", t(if (it.dir > 0) "w_below" else "w_above"), Fmt.price(a, it.sl))) }
        invalid.add(t("inv_h4", t(if (total >= 0) "w_below" else "w_above"), Fmt.price(a, if (total >= 0) sc.bull.invalid else sc.bear.invalid)))
        invalid.add(t("inv_news"))
        invalid.add(t("inv_flip"))
        return Verdict(risks, verdict, pick, reasons, t("conf_$confLevel"), confLevel, invalid, hiEv)
    }

    // ------------------------------------------------------------------ Nhận định dễ hiểu
    private fun plain(r: ScoreRow): String {
        val s = r.sig ?: 0
        val key = "pl_${r.id}_" + if (s > 0) "up" else "down"
        return if (s == 0 || !I18n.has(key)) r.name else t(key)
    }

    fun summary(a: Asset, spot: SpotInfo, liq: Liquidity, score: ScoreResult, sc: Scenarios, rv: Verdict): List<String> {
        val total = score.total
        val px = spot.price
        val lean = if (total > 0.05) 1 else if (total < -0.05) -1 else 0
        val word = t(when (lean) { 1 -> "word_up"; -1 -> "word_down"; else -> "word_flat" })
        val l = ArrayList<String>()
        val pick = rv.pick
        when {
            pick != null -> l.add(t("sum_pick", t(if (pick.dir > 0) "act_buy" else "act_sell"), Fmt.price(a, px)))
            lean != 0 -> l.add(t("sum_lean", word))
            else -> l.add(t("sum_flat"))
        }
        val strength = t(if (abs(total) >= 0.5) "str_strong" else if (abs(total) >= 0.2) "str_mod" else "str_weak")
        l.add(t("sum_score", Fmt.signed(total), word, strength))
        val pro = score.agree.take(4).map { plain(it) }
        val con = score.against.take(3).map { plain(it) }
        if (pro.isNotEmpty() && lean != 0) l.add(t("sum_pro", pro.joinToString("; ")))
        if (con.isNotEmpty() && lean != 0) l.add(t("sum_con", con.joinToString("; ")))
        if (pick == null && rv.reasons.isNotEmpty()) l.add(t("sum_why_wait", rv.reasons.take(2).joinToString("; ")))
        if (pick != null) {
            val d = pick.dir
            val atrH1 = spot.atrH1 ?: (px * 0.002)
            val near = (liq.above + liq.below).filter { abs(it.price - px) <= 0.4 * atrH1 }
            if (near.isNotEmpty()) l.add(t("sum_nochase", near[0].name, Fmt.price(a, near[0].price)))
            l.add(t(if (d > 0) "sum_wait_buy" else "sum_wait_sell", Fmt.price(a, pick.zoneLo), Fmt.price(a, pick.zoneHi)))
            l.add(t(if (d > 0) "sum_confirm_buy" else "sum_confirm_sell", Fmt.price(a, pick.sl)))
            l.add(t("sum_targets", Fmt.price(a, pick.tps[0].price), Fmt.price(a, pick.tps[1].price)))
        } else {
            val tg = (if (lean >= 0) liq.above else liq.below).take(2)
            if (tg.isNotEmpty()) l.add(t("sum_watch", tg.joinToString(", ") { Fmt.price(a, it.price) }))
        }
        l.add(t("sum_h1_down", Fmt.price(a, sc.bear.trigger), sc.bear.targets.firstOrNull()?.let { t("sum_toward", Fmt.price(a, it.price)) } ?: ""))
        l.add(t("sum_h1_up", Fmt.price(a, sc.bull.trigger), sc.bull.targets.firstOrNull()?.let { t("sum_toward", Fmt.price(a, it.price)) } ?: ""))
        return l
    }

    // ------------------------------------------------------------------ main
    fun analyze(md: MarketData): Analysis {
        val a = md.asset
        val spot = analyzeSpot(md)
        if (!spot.ok) return Analysis(false, t("err_noprice", a.name), a, md.nowSec)
        val tech = analyzeTechnical(md, spot)
        val inter = analyzeIntermarket(md)
        val liq = analyzeLiquidity(spot, tech)
        val flow = analyzeFlow(md, spot)
        val st = statsBacktest(md)
        val score = scoring(md, spot, tech, inter, flow, st)
        val buy = buildPlan(1, spot, tech, liq, flow)
        val sell = buildPlan(-1, spot, tech, liq, flow)
        val sc = scenarios(spot, tech, liq, score, st)
        val rv = risksAndVerdict(md, spot, tech, liq, score, buy, sell, sc)
        val ev = md.events.filter { it.country in a.currencies && it.time >= md.nowSec - 3600 && it.time <= md.nowSec + 7 * 86400 }
        return Analysis(true, "", a, md.nowSec, md.source, spot, tech, liq, inter, flow, st, score, buy, sell, sc, rv, ev,
            summary(a, spot, liq, score, sc, rv))
    }
}
