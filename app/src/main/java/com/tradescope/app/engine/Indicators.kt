package com.tradescope.app.engine

import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.sqrt

/** Các chỉ báo cơ bản. Giá trị chưa đủ dữ liệu = Double.NaN (giống pandas). */
object Ind {

    /** EMA giống pandas ewm(span=n, adjust=False, min_periods=max(2, n/2)). */
    fun ema(x: DoubleArray, n: Int, minPeriods: Int = max(2, n / 2)): DoubleArray {
        val out = DoubleArray(x.size) { Double.NaN }
        val a = 2.0 / (n + 1)
        var prev = Double.NaN
        var count = 0
        for (i in x.indices) {
            val v = x[i]
            if (v.isNaN()) {
                if (count >= minPeriods) out[i] = prev
                continue
            }
            prev = if (prev.isNaN()) v else a * v + (1 - a) * prev
            count++
            if (count >= minPeriods) out[i] = prev
        }
        return out
    }

    /** Trung bình trượt kiểu Wilder: ewm(alpha=1/n, adjust=False, min_periods=n). */
    fun wilder(x: DoubleArray, n: Int): DoubleArray {
        val out = DoubleArray(x.size) { Double.NaN }
        val a = 1.0 / n
        var prev = Double.NaN
        var count = 0
        for (i in x.indices) {
            val v = x[i]
            if (v.isNaN()) {
                if (count >= n) out[i] = prev
                continue
            }
            prev = if (prev.isNaN()) v else a * v + (1 - a) * prev
            count++
            if (count >= n) out[i] = prev
        }
        return out
    }

    fun rsi(c: DoubleArray, n: Int = 14): DoubleArray {
        val up = DoubleArray(c.size) { Double.NaN }
        val dn = DoubleArray(c.size) { Double.NaN }
        for (i in 1 until c.size) {
            val d = c[i] - c[i - 1]
            up[i] = if (d > 0) d else 0.0
            dn[i] = if (d < 0) -d else 0.0
        }
        val au = wilder(up, n)
        val ad = wilder(dn, n)
        return DoubleArray(c.size) { i ->
            when {
                au[i].isNaN() || ad[i].isNaN() -> Double.NaN
                ad[i] == 0.0 && au[i] > 0 -> 100.0
                ad[i] == 0.0 -> Double.NaN
                else -> 100 - 100 / (1 + au[i] / ad[i])
            }
        }
    }

    /** MACD(12,26,9) → (macd, signal, hist). */
    fun macd(c: DoubleArray, f: Int = 12, s: Int = 26, sig: Int = 9): Triple<DoubleArray, DoubleArray, DoubleArray> {
        val ef = ema(c, f)
        val es = ema(c, s)
        val m = DoubleArray(c.size) { ef[it] - es[it] }
        val sg = ema(m, sig, 1)
        return Triple(m, sg, DoubleArray(c.size) { m[it] - sg[it] })
    }

    fun atr(bars: List<Candle>, n: Int = 14): DoubleArray {
        val tr = DoubleArray(bars.size) { i ->
            val b = bars[i]
            if (i == 0) b.h - b.l
            else {
                val pc = bars[i - 1].c
                maxOf(b.h - b.l, abs(b.h - pc), abs(b.l - pc))
            }
        }
        return wilder(tr, n)
    }

    fun realizedVol(c: DoubleArray, n: Int, periodsPerYear: Double): Double? {
        if (c.size < 3) return null
        val r = (1 until c.size).map { ln(c[it] / c[it - 1]) }.filter { it.isFinite() }.takeLast(n)
        if (r.size < max(5, n / 2)) return null
        val m = r.average()
        val sd = sqrt(r.sumOf { (it - m) * (it - m) } / (r.size - 1))
        return sd * sqrt(periodsPerYear)
    }

    /** Hệ số tương quan Pearson của 2 chuỗi đã căn chỉnh (n phần tử cuối). */
    fun corr(a: List<Double>, b: List<Double>, n: Int): Double? {
        val pairs = a.zip(b).filter { !it.first.isNaN() && !it.second.isNaN() }.takeLast(n)
        if (pairs.size < max(4, (n * 0.7).toInt())) return null
        val ma = pairs.sumOf { it.first } / pairs.size
        val mb = pairs.sumOf { it.second } / pairs.size
        var sab = 0.0
        var saa = 0.0
        var sbb = 0.0
        for ((x, y) in pairs) {
            sab += (x - ma) * (y - mb); saa += (x - ma) * (x - ma); sbb += (y - mb) * (y - mb)
        }
        if (saa == 0.0 || sbb == 0.0) return null
        val v = sab / sqrt(saa * sbb)
        return if (v.isNaN()) null else v
    }

    fun last(x: DoubleArray): Double = if (x.isEmpty()) Double.NaN else x[x.size - 1]
}

fun List<Candle>.closes(): DoubleArray = DoubleArray(size) { this[it].c }

fun sgn(x: Double?, thr: Double = 0.0): Int = when {
    x == null || x.isNaN() -> 0
    x > thr -> 1
    x < -thr -> -1
    else -> 0
}

fun Double?.orNull(): Double? = if (this == null || this.isNaN() || this.isInfinite()) null else this
