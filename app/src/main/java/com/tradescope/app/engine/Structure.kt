package com.tradescope.app.engine

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Swing high/low. kind = 'H' | 'L', label = HH/LH/HL/LL. */
data class Swing(val t: Long, val price: Double, val kind: Char, var label: String = "", val i: Int = 0)

data class StructEvent(val t: Long, val type: String, val level: Double, val dir: Int)

data class MarketStructure(
    /** Mã xu hướng: up, down, lean_up, lean_down, range, na. */
    val trendCode: String = "na",
    val bias: Int = 0,
    val swings: List<Swing> = emptyList(),
    val events: List<StructEvent> = emptyList(),
    val seq: String = "",
    val lastHigh: Swing? = null,
    val lastLow: Swing? = null,
    val rangeHigh: Double? = null,
    val rangeLow: Double? = null,
) {
    val trend: String get() = t("ms_$trendCode")
}

/** Vùng giá (Order Block / FVG). dir = +1 cầu (demand) / -1 cung (supply). */
data class Zone(
    val dir: Int,
    val top: Double,
    val bottom: Double,
    val t: Long,
    val mitigated: Boolean,
    val kind: String,
    var tf: String = "",
) {
    val mid get() = (top + bottom) / 2
}

data class Fib(
    val from: Swing,
    val to: Swing,
    val upLeg: Boolean,
    val retracement: Map<String, Double>,
    val extension: Map<String, Double>,
)

data class Profile(val poc: Double, val vah: Double, val val_: Double, val hvn: List<Double>, val lvn: List<Double>, val tpo: Boolean)

object SMC {

    fun swings(df: List<Candle>, left: Int = 3, right: Int = 3): List<Swing> {
        val n = df.size
        val out = ArrayList<Swing>()
        for (i in left until n - right) {
            var mxW = Double.NEGATIVE_INFINITY
            var mnW = Double.POSITIVE_INFINITY
            for (k in i - left..i + right) { mxW = max(mxW, df[k].h); mnW = min(mnW, df[k].l) }
            var mxL = Double.NEGATIVE_INFINITY
            var mnL = Double.POSITIVE_INFINITY
            for (k in i - left until i) { mxL = max(mxL, df[k].h); mnL = min(mnL, df[k].l) }
            if (df[i].h == mxW && df[i].h > mxL) out.add(Swing(df[i].t, df[i].h, 'H', i = i))
            if (df[i].l == mnW && df[i].l < mnL) out.add(Swing(df[i].t, df[i].l, 'L', i = i))
        }
        out.sortBy { it.i }
        val merged = ArrayList<Swing>()
        for (s in out) {
            if (merged.isNotEmpty() && merged.last().kind == s.kind) {
                val lastS = merged.last()
                if ((s.kind == 'H' && s.price >= lastS.price) || (s.kind == 'L' && s.price <= lastS.price)) {
                    merged[merged.size - 1] = s
                }
                continue
            }
            merged.add(s)
        }
        var lastH: Double? = null
        var lastL: Double? = null
        for (s in merged) {
            if (s.kind == 'H') {
                s.label = if (lastH == null || s.price > lastH) "HH" else "LH"; lastH = s.price
            } else {
                s.label = if (lastL == null || s.price > lastL) "HL" else "LL"; lastL = s.price
            }
        }
        return merged
    }

    /** Xu hướng theo HH/HL/LH/LL + BOS/CHoCH (dựa trên giá ĐÓNG CỬA phá swing). */
    fun marketStructure(df: List<Candle>, left: Int = 3, right: Int = 3): MarketStructure {
        if (df.size < left + right + 10) return MarketStructure()
        val sw = swings(df, left, right)
        if (sw.isEmpty()) return MarketStructure(swings = sw)
        val byConfirm = sw.sortedBy { it.i + right }
        var trend = 0
        val events = ArrayList<StructEvent>()
        var hi: Swing? = null
        var lo: Swing? = null
        var j = 0
        val brokenH = HashSet<Int>()
        val brokenL = HashSet<Int>()
        for (i in df.indices) {
            while (j < byConfirm.size && byConfirm[j].i + right <= i) {
                val s = byConfirm[j]
                if (s.kind == 'H') hi = s else lo = s
                j++
            }
            val c = df[i].c
            val h0 = hi
            if (h0 != null && h0.i !in brokenH && c > h0.price) {
                brokenH.add(h0.i)
                events.add(StructEvent(df[i].t, if (trend == -1) "CHoCH↑" else "BOS↑", h0.price, 1))
                trend = 1
            }
            val l0 = lo
            if (l0 != null && l0.i !in brokenL && c < l0.price) {
                brokenL.add(l0.i)
                events.add(StructEvent(df[i].t, if (trend == 1) "CHoCH↓" else "BOS↓", l0.price, -1))
                trend = -1
            }
        }
        val highs = sw.filter { it.kind == 'H' }
        val lows = sw.filter { it.kind == 'L' }
        val seq = sw.takeLast(6).joinToString(" ") { it.label }
        val lh = highs.lastOrNull()?.label ?: ""
        val ll = lows.lastOrNull()?.label ?: ""
        val name = when {
            trend == 1 && (lh == "HH" || ll == "HL") -> "up"
            trend == -1 && (lh == "LH" || ll == "LL") -> "down"
            trend == 1 -> "lean_up"
            trend == -1 -> "lean_down"
            else -> "range"
        }
        val win = df.takeLast(min(df.size, 120))
        return MarketStructure(
            trendCode = name, bias = trend, swings = sw, events = events.takeLast(6), seq = seq,
            lastHigh = highs.lastOrNull(), lastLow = lows.lastOrNull(),
            rangeHigh = win.maxOf { it.h }, rangeLow = win.minOf { it.l },
        )
    }

    fun fairValueGaps(df: List<Candle>, lookback: Int = 150, minSize: Double = 0.0): List<Zone> {
        val d = df.takeLast(lookback)
        val out = ArrayList<Zone>()
        for (i in 2 until d.size) {
            if (d[i].l > d[i - 2].h && d[i].l - d[i - 2].h > minSize) {
                val top = d[i].l
                val bot = d[i - 2].h
                var minLater = Double.POSITIVE_INFINITY
                for (k in i + 1 until d.size) minLater = min(minLater, d[k].l)
                val has = i + 1 < d.size
                val filled = has && minLater <= bot
                val touched = has && minLater <= top
                if (!filled) out.add(Zone(1, top, bot, d[i - 1].t, touched, "FVG"))
            }
            if (d[i].h < d[i - 2].l && d[i - 2].l - d[i].h > minSize) {
                val top = d[i - 2].l
                val bot = d[i].h
                var maxLater = Double.NEGATIVE_INFINITY
                for (k in i + 1 until d.size) maxLater = max(maxLater, d[k].h)
                val has = i + 1 < d.size
                val filled = has && maxLater >= top
                val touched = has && maxLater >= bot
                if (!filled) out.add(Zone(-1, top, bot, d[i - 1].t, touched, "FVG"))
            }
        }
        return out
    }

    /** OB = nến ngược màu cuối cùng trước một nhịp displacement (thân > dispMult×ATR) phá swing gần nhất. */
    fun orderBlocks(df: List<Candle>, atr: DoubleArray, lookback: Int = 200, dispMult: Double = 1.2): List<Zone> {
        val off = max(0, df.size - lookback)
        val d = df.subList(off, df.size)
        val a = DoubleArray(d.size) { atr[off + it] }
        // bfill
        for (i in a.indices.reversed()) if (a[i].isNaN() && i + 1 < a.size) a[i] = a[i + 1]
        val out = ArrayList<Zone>()
        for (i in 5 until d.size - 1) {
            val body = abs(d[i].c - d[i].o)
            if (a[i].isNaN() || a[i] == 0.0 || body < dispMult * a[i]) continue
            var priorHi = Double.NEGATIVE_INFINITY
            var priorLo = Double.POSITIVE_INFINITY
            for (k in max(0, i - 15) until i) { priorHi = max(priorHi, d[k].h); priorLo = min(priorLo, d[k].l) }
            if (d[i].c > d[i].o && d[i].c > priorHi) {
                for (k in i - 1 downTo max(0, i - 6) + 1) {
                    if (d[k].c < d[k].o) {
                        val zLo = d[k].l
                        val zHi = d[k].h
                        var minCloseAfter = Double.POSITIVE_INFINITY
                        var minLowAfter = Double.POSITIVE_INFINITY
                        for (q in i + 1 until d.size) { minCloseAfter = min(minCloseAfter, d[q].c); minLowAfter = min(minLowAfter, d[q].l) }
                        if (!(i + 1 < d.size && minCloseAfter < zLo)) {
                            out.add(Zone(1, zHi, zLo, d[k].t, i + 1 < d.size && minLowAfter <= zHi, "OB"))
                        }
                        break
                    }
                }
            }
            if (d[i].c < d[i].o && d[i].c < priorLo) {
                for (k in i - 1 downTo max(0, i - 6) + 1) {
                    if (d[k].c > d[k].o) {
                        val zLo = d[k].l
                        val zHi = d[k].h
                        var maxCloseAfter = Double.NEGATIVE_INFINITY
                        var maxHighAfter = Double.NEGATIVE_INFINITY
                        for (q in i + 1 until d.size) { maxCloseAfter = max(maxCloseAfter, d[q].c); maxHighAfter = max(maxHighAfter, d[q].h) }
                        if (!(i + 1 < d.size && maxCloseAfter > zHi)) {
                            out.add(Zone(-1, zHi, zLo, d[k].t, i + 1 < d.size && maxHighAfter >= zLo, "OB"))
                        }
                        break
                    }
                }
            }
        }
        return out.distinctBy { Triple(it.dir, it.bottom, it.top) }
    }

    /** Equal highs/lows chưa bị quét. */
    fun equalLevels(sw: List<Swing>, tol: Double, df: List<Candle>): Pair<List<Double>, List<Double>> {
        val highs = sw.filter { it.kind == 'H' }.takeLast(12)
        val lows = sw.filter { it.kind == 'L' }.takeLast(12)
        fun scan(arr: List<Swing>, isH: Boolean): List<Double> {
            val res = ArrayList<Double>()
            for (a in arr.indices) for (b in a + 1 until arr.size) {
                if (abs(arr[a].price - arr[b].price) <= tol) {
                    val lvl = if (isH) max(arr[a].price, arr[b].price) else min(arr[a].price, arr[b].price)
                    val after = df.filter { it.t > arr[b].t }
                    val swept = after.isNotEmpty() && (if (isH) after.maxOf { it.h } > lvl else after.minOf { it.l } < lvl)
                    if (!swept) res.add(lvl)
                }
            }
            return res.distinct().sorted()
        }
        return scan(highs, true) to scan(lows, false)
    }

    fun fibonacci(sw: List<Swing>): Fib? {
        val hs = sw.filter { it.kind == 'H' }
        val ls = sw.filter { it.kind == 'L' }
        if (hs.isEmpty() || ls.isEmpty()) return null
        val h = hs.last()
        val l = ls.last()
        val rng = h.price - l.price
        if (rng <= 0) return null
        val upLeg = l.t < h.t
        val ret = linkedMapOf<String, Double>()
        for (r in listOf(0.382, 0.5, 0.618, 0.786)) {
            ret[String.format(java.util.Locale.US, "%.1f%%", r * 100)] = if (upLeg) h.price - r * rng else l.price + r * rng
        }
        val ext = linkedMapOf<String, Double>()
        for (r in listOf(1.272, 1.618)) {
            ext[String.format(java.util.Locale.US, "%.1f%%", r * 100)] = if (upLeg) l.price + r * rng else h.price - r * rng
        }
        return Fib(if (upLeg) l else h, if (upLeg) h else l, upLeg, ret, ext)
    }

    /** (vùng: +1 premium / −1 discount / 0 không xác định, vị trí 0..1). */
    fun premiumDiscount(price: Double, hi: Double?, lo: Double?): Pair<Int, Double> {
        if (hi == null || lo == null || hi <= lo) return 0 to Double.NaN
        val pos = (price - lo) / (hi - lo)
        return (if (pos > 0.5) 1 else -1) to pos
    }

    fun vwap(df: List<Candle>): Double? {
        val vol = df.sumOf { it.v }
        if (df.isEmpty() || vol <= 0) return null
        return df.sumOf { (it.h + it.l + it.c) / 3 * it.v } / vol
    }

    /** Volume profile; nếu không có volume thì dùng TPO (mỗi nến = 1 đơn vị). */
    fun volumeProfile(df: List<Candle>, tick: Double, va: Double = 0.70): Profile? {
        if (df.isEmpty() || tick <= 0) return null
        val useTpo = df.sumOf { it.v } <= 0
        val lo = df.minOf { it.l }
        val hi = df.maxOf { it.h }
        val start = floor(lo / tick) * tick
        val nb = ceil((hi - start) / tick).toInt() + 1
        if (nb < 3 || nb > 5000) return null
        val vol = DoubleArray(nb)
        for (b in df) {
            val w = if (useTpo) 1.0 else b.v
            if (w <= 0) continue
            val i0 = ((b.l - start) / tick).toInt().coerceIn(0, nb - 1)
            val i1 = ((b.h - start) / tick).toInt().coerceIn(0, nb - 1)
            for (k in i0..i1) vol[k] += w / (i1 - i0 + 1)
        }
        var poc = 0
        for (k in vol.indices) if (vol[k] > vol[poc]) poc = k
        val total = vol.sum()
        var loI = poc
        var hiI = poc
        var acc = vol[poc]
        while (acc < va * total && (loI > 0 || hiI < nb - 1)) {
            val up = if (hiI < nb - 1) vol[hiI + 1] else -1.0
            val dn = if (loI > 0) vol[loI - 1] else -1.0
            if (up >= dn) { hiI++; acc += up } else { loI--; acc += dn }
        }
        val center = { k: Int -> start + (k + 0.5) * tick }
        val mean = vol.average()
        val hvn = (1 until nb - 1).filter { vol[it] > 1.5 * mean && vol[it] >= vol[it - 1] && vol[it] >= vol[it + 1] }.map(center).take(6)
        val lvn = (1 until nb - 1).filter { vol[it] < 0.35 * mean && vol[it] <= vol[it - 1] && vol[it] <= vol[it + 1] && it in loI..hiI }.map(center).take(6)
        return Profile(center(poc), start + (hiI + 1) * tick, start + loI * tick, hvn, lvn, useTpo)
    }

    /** Delta ước lượng mỗi nến = volume × (close-open)/(high-low). KHÔNG phải bid/ask thật. */
    fun deltaProxy(df: List<Candle>): List<Double> = df.map { b ->
        val r = b.h - b.l
        if (r <= 0) 0.0 else b.v * (b.c - b.o) / r
    }
}
