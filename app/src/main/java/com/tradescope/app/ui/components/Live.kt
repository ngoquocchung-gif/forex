package com.tradescope.app.ui.components

import androidx.compose.animation.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.produceState
import kotlinx.coroutines.delay
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tradescope.app.data.Tick
import com.tradescope.app.engine.t
import com.tradescope.app.ui.theme.Ts

/** Price text that flashes green when it ticks up and red when it ticks down. */
@Composable
fun FlashingPrice(text: String, value: Double, style: TextStyle, fontWeight: FontWeight? = null) {
    val base = MaterialTheme.colorScheme.onSurface
    val up = Ts.c.bull
    val down = Ts.c.bear
    val color = remember { Animatable(base) }
    val prev = remember { doubleArrayOf(Double.NaN) }
    LaunchedEffect(value) {
        val p = prev[0]
        prev[0] = value
        if (p.isNaN() || p == value) { color.snapTo(base); return@LaunchedEffect }
        color.snapTo(if (value > p) up else down)
        color.animateTo(base, tween(900))
    }
    Text(text, style = style, color = color.value, fontWeight = fontWeight, maxLines = 1)
}

/** Small pulsing green dot = real-time. */
@Composable
fun LiveDot(size: Dp = 8.dp) {
    val tr = rememberInfiniteTransition(label = "live")
    val a by tr.animateFloat(1f, 0.25f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "liveAlpha")
    Box(Modifier.size(size).alpha(a).background(Ts.c.bull, CircleShape))
}

/**
 * Honest data status: "● Live", "Delayed N min" (source delay) or "Closed".
 * Falls back to the analysis' own status when there is no live feed.
 */
@Composable
fun LiveBadge(live: Tick?, isOpen: Boolean, stale: Boolean) {
    // re-evaluate every few seconds so a feed that stops is no longer shown as live
    val clock by produceState(0L) { while (true) { value = System.currentTimeMillis(); delay(5_000) } }
    @Suppress("UNUSED_EXPRESSION") clock
    when {
        !isOpen && (live == null || !live.isLive) -> SmallTag(t("mk_closed"), Ts.c.wait)
        live != null && live.isLive -> Row(verticalAlignment = Alignment.CenterVertically) {
            LiveDot()
            Spacer(Modifier.width(5.dp))
            Text(t("live_on"), style = MaterialTheme.typography.labelMedium, color = Ts.c.bull, fontWeight = FontWeight.SemiBold)
        }
        live != null -> SmallTag(t("live_delayed", ((live.ageSec + 30) / 60).coerceAtLeast(1)), Ts.c.wait)
        else -> SmallTag(if (!stale) t("mk_open") else t("mk_delayed"), if (!stale) Ts.c.bull else Ts.c.wait)
    }
}
