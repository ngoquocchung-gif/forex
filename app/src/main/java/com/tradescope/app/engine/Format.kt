package com.tradescope.app.engine

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs

object Fmt {
    val VN: ZoneId = ZoneId.of("Asia/Ho_Chi_Minh")
    private val hm = DateTimeFormatter.ofPattern("HH:mm")
    private val hmd = DateTimeFormatter.ofPattern("HH:mm dd/MM")
    private val dm = DateTimeFormatter.ofPattern("dd/MM")

    /** Múi giờ hiển thị (mặc định giờ Việt Nam, app có thể đổi theo máy). */
    var displayZone: ZoneId = VN

    fun price(a: Asset, x: Double?): String {
        if (x == null || x.isNaN()) return "—"
        val d = a.digits(x)
        return String.format(Locale.US, "%,.${d}f", x)
    }

    /** Khoảng cách giá: Forex theo pip, còn lại theo %. */
    fun dist(a: Asset, diff: Double, ref: Double): String {
        val pip = a.pipSize(ref)
        return if (pip > 0) String.format(Locale.US, "%.0f pip", abs(diff) / pip)
        else String.format(Locale.US, "%.2f%%", abs(diff) / ref * 100)
    }

    fun signedDist(a: Asset, diff: Double, ref: Double): String {
        val pip = a.pipSize(ref)
        return if (pip > 0) String.format(Locale.US, "%+.0f pip", diff / pip)
        else String.format(Locale.US, "%+.2f%%", diff / ref * 100)
    }

    fun pct(x: Double?, d: Int = 2): String = if (x == null || x.isNaN()) "—" else String.format(Locale.US, "%+.${d}f%%", x)
    fun num(x: Double?, d: Int = 2): String = if (x == null || x.isNaN()) "—" else String.format(Locale.US, "%.${d}f", x)
    fun signed(x: Double?, d: Int = 2): String = if (x == null || x.isNaN()) "—" else String.format(Locale.US, "%+.${d}f", x)

    fun time(t: Long): String = hm.format(Instant.ofEpochSecond(t).atZone(displayZone))
    fun timeDate(t: Long): String = hmd.format(Instant.ofEpochSecond(t).atZone(displayZone))
    fun date(t: Long): String = dm.format(Instant.ofEpochSecond(t).atZone(displayZone))

    fun compact(x: Double): String = when {
        abs(x) >= 1e9 -> String.format(Locale.US, "%.2fB", x / 1e9)
        abs(x) >= 1e6 -> String.format(Locale.US, "%.2fM", x / 1e6)
        abs(x) >= 1e3 -> String.format(Locale.US, "%.1fK", x / 1e3)
        else -> String.format(Locale.US, "%.0f", x)
    }
}
