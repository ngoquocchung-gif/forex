package com.tradescope.app.engine

import kotlin.math.abs
import kotlin.math.max

/** Một vùng BUY/SELL đang được theo dõi sau báo cáo. */
data class TrackedPlan(
    val dir: Int,
    val zoneLo: Double,
    val zoneHi: Double,
    val sl: Double,
    val tp1: Double,
    val tp2: Double,
    var touchT: Long? = null,
    var confT: Long? = null,
    var confPrice: Double? = null,
    var dead: Boolean = false,
    var done: Boolean = false,
)

data class TrackedSignal(
    val symbol: String,
    val name: String,
    val reportT: Long,
    val verdict: String,
    val plans: MutableList<TrackedPlan>,
    val bullTrigger: Double,
    val bearTrigger: Double,
    val bullTarget: Double?,
    val bearTarget: Double?,
    var bullFired: Boolean = false,
    var bearFired: Boolean = false,
)

data class SignalEvent(val type: String, val dir: Int, val title: String, val body: String, val t: Long)

object Tracker {
    const val EXPIRY_HOURS = 24

    fun fromAnalysis(an: Analysis): TrackedSignal? {
        if (!an.ok || an.sc == null || an.rv == null) return null
        val plans = listOfNotNull(an.buy, an.sell).filter { it.ok }.map {
            TrackedPlan(it.dir, it.zoneLo, it.zoneHi, it.sl, it.tps[0].price, it.tps[1].price)
        }.toMutableList()
        return TrackedSignal(an.asset.symbol, an.asset.name, an.nowSec, an.rv.verdict, plans,
            an.sc.bull.trigger, an.sc.bear.trigger, an.sc.bull.targets.firstOrNull()?.price, an.sc.bear.targets.firstOrNull()?.price)
    }

    /** Đổi cấu trúc kiểu "phá chân sóng" (MSS) sau khi chạm vùng. */
    private fun legBreak(win: List<Candle>, touch: Long, d: Int, n: Int = 6): StructEvent? {
        val seg = win.filter { it.t >= touch }
        if (seg.size < 3) return null
        val ext = if (d < 0) seg.maxBy { it.h } else seg.minBy { it.l }
        val i = win.indexOf(ext)
        val base = win.subList(max(0, i - n), i + 1)
        val ref = if (d < 0) base.minOf { it.l } else base.maxOf { it.h }
        val brk = win.drop(i + 1).firstOrNull { if (d < 0) it.c < ref else it.c > ref } ?: return null
        return StructEvent(brk.t, if (d < 0) "MSS↓" else "MSS↑", ref, d)
    }

    /** Kiểm tra M5 mới (đã đóng) và trả về các sự kiện cần báo. Hàm cập nhật trực tiếp trạng thái [s]. */
    fun check(s: TrackedSignal, a: Asset, m5All: List<Candle>, nowSec: Long, highImpactSoon: List<EconEvent> = emptyList()): List<SignalEvent> {
        if (nowSec - s.reportT > EXPIRY_HOURS * 3600) return emptyList()
        val bars = m5All.filter { it.t + 300 <= nowSec && it.t >= s.reportT - 3 * 3600 }
        val after = bars.filter { it.t >= s.reportT }
        if (after.isEmpty()) return emptyList()
        val out = ArrayList<SignalEvent>()
        val title = a.name
        for (p in s.plans) {
            if (p.dead || p.done) continue
            val d = p.dir
            val code = if (d > 0) "BUY" else "SELL"
            val nm = t(if (d > 0) "act_buy" else "act_sell")
            val warn = when {
                s.verdict == "WAIT" -> t("trk_warn_wait")
                s.verdict != code -> t("trk_warn_against", t("verdict_${s.verdict}"))
                else -> ""
            }
            // 1) chạm vùng
            if (p.touchT == null) {
                val hit = after.firstOrNull { it.l <= p.zoneHi && it.h >= p.zoneLo } ?: continue
                p.touchT = hit.t
                out.add(SignalEvent("touch", d, t("trk_touch_t", title, nm),
                    t("trk_touch_b", Fmt.price(a, p.zoneLo), Fmt.price(a, p.zoneHi), Fmt.time(hit.t),
                        t(if (d > 0) "trk_break_up" else "trk_break_down"), Fmt.price(a, p.sl), warn), hit.t))
            }
            val touch = p.touchT!!
            val seg = after.filter { it.t >= touch }
            // 3) vô hiệu
            val bad = seg.firstOrNull { if (d > 0) it.c < p.sl else it.c > p.sl }
            if (bad != null) {
                p.dead = true
                out.add(SignalEvent("dead", d, t("trk_dead_t", title, nm),
                    t("trk_dead_b", Fmt.price(a, bad.c), t(if (d > 0) "w_below" else "w_above"), Fmt.price(a, p.sl), Fmt.time(bad.t)), bad.t))
                continue
            }
            // 2) xác nhận đổi cấu trúc M5
            if (p.confT == null) {
                val win = bars.filter { it.t >= touch - 2 * 3600 }
                if (win.size < 15) continue
                val ms = SMC.marketStructure(win, 2, 2)
                var ev = ms.events.filter { it.dir == d && it.t > touch }
                val alt = legBreak(win, touch, d)
                if (alt != null && (ev.isEmpty() || alt.t < ev[0].t)) ev = listOf(alt)
                if (ev.isEmpty()) continue
                val e = ev[0]
                val price = win.first { it.t == e.t }.c
                val risk = abs(price - p.sl)
                if (risk <= 0 || (price - p.sl) * d <= 0) { p.dead = true; continue }
                val rr1 = abs(p.tp1 - price) / risk
                val rr2 = abs(p.tp2 - price) / risk
                p.confT = e.t; p.confPrice = price
                if ((p.tp1 - price) * d <= 0 || rr1 < 0.8) {
                    p.done = true
                    out.add(SignalEvent("late", d, t("trk_late_t", title, nm),
                        t("trk_late_b", e.type, Fmt.price(a, e.level), Fmt.price(a, price), Fmt.price(a, p.tp1), Fmt.num(rr1, 1)), e.t))
                    continue
                }
                val news = if (highImpactSoon.isNotEmpty()) t("trk_news", highImpactSoon.joinToString(", ") { "${Fmt.time(it.time)} ${it.title}" }) else ""
                p.done = true
                out.add(SignalEvent("conf", d, t("trk_conf_t", title, nm),
                    t("trk_conf_b", e.type, Fmt.price(a, e.level), Fmt.time(e.t), Fmt.price(a, price), Fmt.price(a, p.sl),
                        Fmt.price(a, p.tp1), Fmt.num(rr1, 1), Fmt.price(a, p.tp2), Fmt.num(rr2, 1)) + warn + news, e.t))
            }
        }
        // Kịch bản H1
        val h1 = HashMap<Long, Candle>()
        for (b in after) {
            val k = b.t / 3600 * 3600
            val x = h1[k]
            h1[k] = if (x == null) Candle(k, b.o, b.h, b.l, b.c) else Candle(k, x.o, max(x.h, b.h), minOf(x.l, b.l), b.c)
        }
        val closed = h1.values.filter { it.t + 3600 <= nowSec }.sortedBy { it.t }
        if (!s.bullFired) closed.firstOrNull { it.c > s.bullTrigger }?.let {
            s.bullFired = true
            out.add(SignalEvent("scen_up", 1, t("trk_up_t", title),
                t("trk_up_b", Fmt.time(it.t), Fmt.price(a, it.c), Fmt.price(a, s.bullTrigger)) + (s.bullTarget?.let { x -> t("trk_next", Fmt.price(a, x)) } ?: ""), it.t))
        }
        if (!s.bearFired) closed.firstOrNull { it.c < s.bearTrigger }?.let {
            s.bearFired = true
            out.add(SignalEvent("scen_dn", -1, t("trk_dn_t", title),
                t("trk_dn_b", Fmt.time(it.t), Fmt.price(a, it.c), Fmt.price(a, s.bearTrigger)) + (s.bearTarget?.let { x -> t("trk_next", Fmt.price(a, x)) } ?: ""), it.t))
        }
        return out
    }
}

/** Một bản ghi nhật ký phân tích. */
data class JournalEntry(
    val id: Long,
    val symbol: String,
    val name: String,
    val t: Long,
    val price: Double,
    val score: Double,
    val verdict: String,
    val dir: Int,
    val entry: Double,
    val sl: Double,
    val tp1: Double,
    val tp2: Double,
    var status: String = "pending",
    var r: Double? = null,
    var fillT: Long? = null,
    var exitT: Long? = null,
    var p1d: Double? = null,
    var done: Boolean = false,
)

object Journal {
    val FINAL = setOf("tp2", "tp1_be", "sl", "timeout")
    val STATUSES = listOf("pending", "open", "missed", "expired", "tp2", "tp1_be", "sl", "timeout", "invalid", "none")
    fun statusName(s: String) = t("jst_$s")

    data class SimResult(val status: String, val r: Double?, val fillT: Long?, val exitT: Long?)

    /** Mô phỏng lệnh chờ tại entry: chốt 50% ở TP1 rồi dời SL về hòa vốn, 50% còn lại ở TP2. */
    fun simulate(d: Int, entry: Double, sl: Double, tp1: Double, tp2: Double, bars: List<Candle>, start: Long,
                 expiryH: Int = 24, maxDays: Int = 5): SimResult {
        val risk = abs(entry - sl)
        if (risk <= 0) return SimResult("invalid", null, null, null)
        val rr1 = abs(tp1 - entry) / risk
        val rr2 = abs(tp2 - entry) / risk
        var st = "pending"
        var fill: Long? = null
        var tp1Hit = false
        for (b in bars) {
            if (b.t < start) continue
            if (st == "pending") {
                if (b.t - start > expiryH * 3600L) return SimResult("expired", null, null, b.t)
                val hitTp1 = if (d > 0) b.h >= tp1 else b.l <= tp1
                val touched = if (d > 0) b.l <= entry else b.h >= entry
                if (hitTp1 && !touched) return SimResult("missed", null, null, b.t)
                if (!touched) continue
                st = "open"; fill = b.t
                if (if (d > 0) b.l <= sl else b.h >= sl) return SimResult("sl", -1.0, fill, b.t)
                continue
            }
            val slHit = if (d > 0) b.l <= sl else b.h >= sl
            val beHit = if (d > 0) b.l <= entry else b.h >= entry
            val t1 = if (d > 0) b.h >= tp1 else b.l <= tp1
            val t2 = if (d > 0) b.h >= tp2 else b.l <= tp2
            if (!tp1Hit) {
                if (slHit) return SimResult("sl", -1.0, fill, b.t)
                if (t1) {
                    tp1Hit = true
                    if (t2) return SimResult("tp2", 0.5 * rr1 + 0.5 * rr2, fill, b.t)
                }
            } else {
                if (beHit) return SimResult("tp1_be", 0.5 * rr1, fill, b.t)
                if (t2) return SimResult("tp2", 0.5 * rr1 + 0.5 * rr2, fill, b.t)
            }
            if (fill != null && b.t - fill > maxDays * 86400L) {
                val move = (b.c - entry) * d / risk
                return SimResult("timeout", if (tp1Hit) 0.5 * rr1 + 0.5 * move else move, fill, b.t)
            }
        }
        return SimResult(st, null, fill, null)
    }

    fun priceAt(bars: List<Candle>, t: Long): Double? = bars.firstOrNull { it.t >= t }?.c

    /** Cập nhật kết quả của 1 bản ghi bằng nến (M15/H1) từ thời điểm báo cáo. Trả true nếu có thay đổi. */
    fun grade(e: JournalEntry, bars: List<Candle>, nowSec: Long): Boolean {
        if (e.done) return false
        var changed = false
        if (e.p1d == null) priceAt(bars, e.t + 86400)?.let { e.p1d = it; changed = true }
        if (e.dir != 0 && e.status !in FINAL && e.status !in setOf("missed", "expired", "invalid")) {
            val s = simulate(e.dir, e.entry, e.sl, e.tp1, e.tp2, bars, e.t)
            if (s.status != e.status || s.r != e.r) changed = true
            e.status = s.status; e.r = s.r; e.fillT = s.fillT; e.exitT = s.exitT
        }
        if (e.dir == 0) e.status = "none"
        val tradeDone = e.dir == 0 || e.status in FINAL || e.status in setOf("missed", "expired", "invalid")
        if ((e.p1d != null && tradeDone) || nowSec - e.t > 30 * 86400L) { e.done = true; changed = true }
        return changed
    }

    data class Stats(
        val total: Int, val buy: Int, val sell: Int, val wait: Int,
        val trades: Int, val win: Double?, val avgR: Double?, val totalR: Double?, val pf: Double?,
        val missed: Int, val running: Int,
        val dirN: Int, val dirAcc: Double?,
    )

    fun stats(list: List<JournalEntry>): Stats {
        val trades = list.filter { it.dir != 0 }
        val rs = trades.filter { it.status in FINAL && it.r != null }.map { it.r!! }
        val w = rs.filter { it > 0 }
        val l = rs.filter { it < 0 }
        val dirRows = list.filter { it.p1d != null && abs(it.score) >= 0.2 }
        val ok = dirRows.count { sgn(it.p1d!! - it.price) == sgn(it.score) }
        return Stats(
            list.size, list.count { it.verdict == "BUY" }, list.count { it.verdict == "SELL" }, list.count { it.verdict == "WAIT" },
            rs.size, if (rs.isNotEmpty()) w.size * 100.0 / rs.size else null, if (rs.isNotEmpty()) rs.average() else null,
            if (rs.isNotEmpty()) rs.sum() else null, if (l.isNotEmpty()) w.sum() / -l.sum() else null,
            trades.count { it.status in setOf("missed", "expired") }, trades.count { it.status in setOf("pending", "open") },
            dirRows.size, if (dirRows.isNotEmpty()) ok * 100.0 / dirRows.size else null,
        )
    }
}
