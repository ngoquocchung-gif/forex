package com.tradescope.app.ui.components

import com.tradescope.app.engine.t
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.Candle
import com.tradescope.app.engine.Fmt
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

@Composable
fun Sparkline(values: List<Double>, modifier: Modifier = Modifier, color: Color? = null) {
    if (values.size < 2) { Box(modifier); return }
    val up = values.last() >= values.first()
    val col = color ?: if (up) Ts.c.bull else Ts.c.bear
    Canvas(modifier) {
        val mn = values.min()
        val mx = values.max()
        val rng = if (mx - mn <= 0) 1.0 else mx - mn
        val stepX = size.width / (values.size - 1)
        val path = Path()
        values.forEachIndexed { i, v ->
            val x = i * stepX
            val y = size.height - ((v - mn) / rng * size.height).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        val fill = Path().apply { addPath(path); lineTo(size.width, size.height); lineTo(0f, size.height); close() }
        drawPath(fill, Brush.verticalGradient(listOf(col.copy(alpha = 0.28f), Color.Transparent)))
        drawPath(path, col, style = Stroke(width = 1.8.dp.toPx(), cap = StrokeCap.Round))
    }
}

/** Đồng hồ điểm −1 … +1. */
@Composable
fun ScoreGauge(score: Double, modifier: Modifier = Modifier) {
    val c = Ts.c
    val anim by animateFloatAsState(score.toFloat().coerceIn(-1f, 1f), tween(900), label = "gauge")
    val tm = rememberTextMeasurer()
    val txtColor = MaterialTheme.colorScheme.onSurface
    Canvas(modifier) {
        val stroke = 14.dp.toPx()
        val d = min(size.width, size.height * 2) - stroke
        val topLeft = Offset((size.width - d) / 2, stroke / 2)
        val arcSize = Size(d, d)
        drawArc(c.stroke, 180f, 180f, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
        drawArc(
            Brush.sweepGradient(
                0.5f to c.bear, 0.75f to c.wait, 1.0f to c.bull,
                center = Offset(size.width / 2, topLeft.y + d / 2),
            ),
            180f, 180f, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round), alpha = 0.9f,
        )
        val cx = size.width / 2
        val cy = topLeft.y + d / 2
        val ang = PI * (1 - (anim + 1) / 2)
        val r = d / 2 - stroke * 1.2f
        val end = Offset(cx + (r * cos(ang)).toFloat(), cy - (r * sin(ang)).toFloat())
        drawLine(txtColor, Offset(cx, cy), end, strokeWidth = 3.dp.toPx(), cap = StrokeCap.Round)
        drawCircle(txtColor, 6.dp.toPx(), Offset(cx, cy))
        val lab = tm.measure(Fmt.signed(anim.toDouble()), TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold, color = c.dir(if (anim > 0.05f) 1 else if (anim < -0.05f) -1 else 0)).merge(Tnum))
        drawText(lab, topLeft = Offset(cx - lab.size.width / 2, cy - r * 0.55f - lab.size.height / 2))
    }
}

@Composable
fun ProbabilityBar(bull: Int, side: Int, bear: Int, modifier: Modifier = Modifier) {
    val c = Ts.c
    Column(modifier) {
        Row(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(6.dp))) {
            if (bull > 0) Box(Modifier.weight(bull.toFloat()).height(12.dp).background(c.bull))
            if (side > 0) Box(Modifier.weight(side.toFloat()).height(12.dp).background(c.wait))
            if (bear > 0) Box(Modifier.weight(bear.toFloat()).height(12.dp).background(c.bear))
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth()) {
            Legend(t("p_up", bull), c.bull, Modifier.weight(1f))
            Legend(t("p_side", side), c.wait, Modifier.weight(1f))
            Legend(t("p_down", bear), c.bear, Modifier.weight(1f))
        }
    }
}

@Composable
private fun Legend(t: String, col: Color, modifier: Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Dot(col)
        Spacer(Modifier.width(6.dp))
        Text(t, style = MaterialTheme.typography.labelMedium.merge(Tnum), color = MaterialTheme.colorScheme.onSurface)
    }
}

/** Thanh hai phía cho giá trị −1 … +1. */
@Composable
fun DivergingBar(v: Double?, modifier: Modifier = Modifier) {
    val c = Ts.c
    Canvas(modifier.height(8.dp)) {
        val mid = size.width / 2
        drawRoundRect(c.cardAlt, cornerRadius = CornerRadius(size.height / 2))
        drawLine(c.stroke, Offset(mid, 0f), Offset(mid, size.height), 1.dp.toPx())
        if (v != null) {
            val w = (abs(v).coerceAtMost(1.0) * mid).toFloat()
            val col = if (v > 0) c.bull else if (v < 0) c.bear else c.wait
            if (v >= 0) drawRoundRect(col, Offset(mid, 0f), Size(max(w, 2f), size.height), CornerRadius(size.height / 2))
            else drawRoundRect(col, Offset(mid - w, 0f), Size(w, size.height), CornerRadius(size.height / 2))
        }
    }
}

data class ChartLine(val price: Double, val label: String, val color: Color, val dashed: Boolean = false)
data class ChartZone(val lo: Double, val hi: Double, val label: String, val color: Color)

/** Biểu đồ nến: kéo để cuộn, chụm 2 ngón để phóng to, chạm để xem OHLC. */
@Composable
fun CandleChart(
    bars: List<Candle>,
    asset: Asset,
    modifier: Modifier = Modifier,
    lines: List<ChartLine> = emptyList(),
    zones: List<ChartZone> = emptyList(),
) {
    val c = Ts.c
    val tm = rememberTextMeasurer()
    val onSurf = MaterialTheme.colorScheme.onSurface
    var visible by remember(bars.size) { mutableFloatStateOf(min(90f, bars.size.toFloat())) }
    var offset by remember(bars.size) { mutableFloatStateOf(0f) }   // số nến dịch sang trái từ nến cuối
    var sel by remember(bars.size) { mutableStateOf<Int?>(null) }
    val axisStyle = TextStyle(fontSize = 10.sp, color = c.muted).merge(Tnum)

    Box(modifier) {
        Canvas(
            Modifier.fillMaxWidth().height(300.dp)
                .pointerInput(bars.size) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        val n = bars.size.toFloat()
                        visible = (visible / zoom).coerceIn(min(20f, n), max(20f, min(400f, n)))
                        val bw = (size.width - 60.dp.toPx()) / visible
                        offset = (offset + pan.x / bw).coerceIn(0f, max(0f, n - visible))
                        sel = null
                    }
                }
                .pointerInput(bars.size) {
                    detectTapGestures { p ->
                        val plotW = size.width - 60.dp.toPx()
                        val bw = plotW / visible
                        val endIdx = bars.size - 1 - offset.roundToInt()
                        val startIdx = max(0, endIdx - visible.roundToInt() + 1)
                        val i = startIdx + (p.x / bw).toInt()
                        sel = if (p.x < plotW && i in bars.indices) (if (sel == i) null else i) else null
                    }
                },
        ) {
            if (bars.isEmpty()) return@Canvas
            val axisW = 60.dp.toPx()
            val timeH = 18.dp.toPx()
            val plotW = size.width - axisW
            val plotH = size.height - timeH
            val vis = visible.roundToInt().coerceAtLeast(2)
            val endIdx = (bars.size - 1 - offset.roundToInt()).coerceIn(0, bars.size - 1)
            val startIdx = max(0, endIdx - vis + 1)
            val view = bars.subList(startIdx, endIdx + 1)
            var lo = view.minOf { it.l }
            var hi = view.maxOf { it.h }
            val span0 = hi - lo
            // nới khung để thấy vùng/đường kế hoạch nếu không quá xa
            for (z in zones) { if (z.lo > lo - span0 * 0.6 && z.hi < hi + span0 * 0.6) { lo = min(lo, z.lo); hi = max(hi, z.hi) } }
            for (l in lines) { if (l.price > lo - span0 * 0.6 && l.price < hi + span0 * 0.6) { lo = min(lo, l.price); hi = max(hi, l.price) } }
            val pad = (hi - lo) * 0.06
            lo -= pad; hi += pad
            val rng = if (hi - lo <= 0) 1.0 else hi - lo
            fun y(p: Double) = (plotH - (p - lo) / rng * plotH).toFloat()
            val bw = plotW / vis
            // lưới & trục giá
            for (k in 0..4) {
                val p = lo + rng * k / 4
                val yy = y(p)
                drawLine(c.grid, Offset(0f, yy), Offset(plotW, yy), 1f)
                val t = tm.measure(Fmt.price(asset, p), axisStyle)
                drawText(t, topLeft = Offset(plotW + 6.dp.toPx(), yy - t.size.height / 2))
            }
            // vùng
            for (z in zones) {
                val y1 = y(z.hi); val y2 = y(z.lo)
                if (y2 < 0 || y1 > plotH) continue
                drawRect(z.color.copy(alpha = 0.14f), Offset(0f, max(0f, y1)), Size(plotW, min(plotH, y2) - max(0f, y1)))
                val t = tm.measure(z.label, TextStyle(fontSize = 9.sp, color = z.color, fontWeight = FontWeight.SemiBold))
                drawText(t, topLeft = Offset(4.dp.toPx(), max(0f, y1) + 2.dp.toPx()))
            }
            // nến
            view.forEachIndexed { i, b ->
                val x = i * bw + bw / 2
                val col = if (b.c >= b.o) c.bull else c.bear
                drawLine(col, Offset(x, y(b.h)), Offset(x, y(b.l)), max(1f, bw * 0.12f))
                val top = y(max(b.o, b.c))
                val bot = y(min(b.o, b.c))
                drawRect(col, Offset(x - bw * 0.36f, top), Size(bw * 0.72f, max(1.2f, bot - top)))
            }
            // đường ngang
            for (l in lines) {
                val yy = y(l.price)
                if (yy < 0 || yy > plotH) continue
                drawLine(l.color, Offset(0f, yy), Offset(plotW, yy), 1.3.dp.toPx(),
                    pathEffect = if (l.dashed) PathEffect.dashPathEffect(floatArrayOf(12f, 8f)) else null)
                val t = tm.measure("${l.label} ${Fmt.price(asset, l.price)}", TextStyle(fontSize = 9.sp, color = Color.White, fontWeight = FontWeight.SemiBold).merge(Tnum))
                val bx = plotW - t.size.width - 10.dp.toPx()
                drawRoundRect(l.color, Offset(bx - 4.dp.toPx(), yy - t.size.height / 2 - 2.dp.toPx()),
                    Size(t.size.width + 8.dp.toPx(), t.size.height + 4.dp.toPx()), CornerRadius(4.dp.toPx()))
                drawText(t, topLeft = Offset(bx, yy - t.size.height / 2))
            }
            // giá cuối
            val last = bars.last()
            val ly = y(last.c)
            if (ly in 0f..plotH) {
                val col = if (last.c >= last.o) c.bull else c.bear
                drawLine(col.copy(alpha = 0.7f), Offset(0f, ly), Offset(plotW, ly), 1f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 6f)))
                val t = tm.measure(Fmt.price(asset, last.c), TextStyle(fontSize = 10.sp, color = Color.White, fontWeight = FontWeight.Bold).merge(Tnum))
                drawRoundRect(col, Offset(plotW + 2.dp.toPx(), ly - t.size.height / 2 - 3.dp.toPx()),
                    Size(axisW - 4.dp.toPx(), t.size.height + 6.dp.toPx()), CornerRadius(4.dp.toPx()))
                drawText(t, topLeft = Offset(plotW + 6.dp.toPx(), ly - t.size.height / 2))
            }
            // trục thời gian
            val nLab = 4
            for (k in 0 until nLab) {
                val i = (view.size - 1) * k / (nLab - 1).coerceAtLeast(1)
                val b = view.getOrNull(i) ?: continue
                val txt = if (bars.size > 1 && bars[1].t - bars[0].t >= 86400) Fmt.date(b.t) else Fmt.timeDate(b.t)
                val t = tm.measure(txt, axisStyle)
                val x = (i * bw + bw / 2 - t.size.width / 2).coerceIn(0f, plotW - t.size.width)
                drawText(t, topLeft = Offset(x, plotH + 3.dp.toPx()))
            }
            // nến được chọn
            val s = sel
            if (s != null && s in startIdx..endIdx) {
                val x = (s - startIdx) * bw + bw / 2
                drawLine(onSurf.copy(alpha = 0.5f), Offset(x, 0f), Offset(x, plotH), 1f)
            }
        }
        val s = sel
        if (s != null && s in bars.indices) {
            val b = bars[s]
            Text(
                "${Fmt.timeDate(b.t)}  O ${Fmt.price(asset, b.o)}  H ${Fmt.price(asset, b.h)}  L ${Fmt.price(asset, b.l)}  C ${Fmt.price(asset, b.c)}",
                style = MaterialTheme.typography.labelSmall.merge(Tnum),
                modifier = Modifier.padding(6.dp).clip(RoundedCornerShape(6.dp)).background(c.cardAlt.copy(alpha = 0.92f)).padding(horizontal = 8.dp, vertical = 4.dp),
            )
        }
    }
}
