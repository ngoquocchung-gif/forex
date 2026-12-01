package com.tradescope.app.ui.components

import com.tradescope.app.engine.t
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.TrendingDown
import androidx.compose.material.icons.automirrored.rounded.TrendingUp
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.AssetType
import com.tradescope.app.engine.Fmt
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts

@Composable
fun TsCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    padding: PaddingValues = PaddingValues(16.dp),
    color: Color = Ts.c.card,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = RoundedCornerShape(20.dp)
    Surface(
        modifier = modifier.fillMaxWidth().clip(shape).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        shape = shape,
        color = color,
        border = BorderStroke(1.dp, Ts.c.stroke),
    ) {
        Column(Modifier.padding(padding), content = content)
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, trailing: @Composable (RowScope.() -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        trailing?.invoke(this)
    }
}

@Composable
fun ChangePill(pct: Double?, modifier: Modifier = Modifier, filled: Boolean = true) {
    val c = Ts.c
    val col = when { pct == null -> c.muted; pct > 0 -> c.bull; pct < 0 -> c.bear; else -> c.muted }
    Box(
        modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (filled) col.copy(alpha = 0.16f) else Color.Transparent)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(Fmt.pct(pct), color = col, style = MaterialTheme.typography.labelMedium.merge(Tnum), fontWeight = FontWeight.SemiBold)
    }
}

fun verdictVn(v: String) = t("verdict_$v")

@Composable
fun VerdictBadge(verdict: String, modifier: Modifier = Modifier, large: Boolean = false) {
    val col = Ts.c.verdict(verdict)
    val icon = when (verdict) { "BUY" -> Icons.AutoMirrored.Rounded.TrendingUp; "SELL" -> Icons.AutoMirrored.Rounded.TrendingDown; else -> Icons.Rounded.Remove }
    Row(
        modifier.clip(RoundedCornerShape(if (large) 14.dp else 8.dp)).background(col.copy(alpha = 0.16f))
            .padding(horizontal = if (large) 14.dp else 8.dp, vertical = if (large) 8.dp else 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = col, modifier = Modifier.size(if (large) 22.dp else 14.dp))
        Spacer(Modifier.width(if (large) 8.dp else 4.dp))
        Text(verdictVn(verdict), color = col, fontWeight = FontWeight.Bold,
            style = if (large) MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelMedium)
    }
}

fun typeGradient(t: AssetType): List<Color> = when (t) {
    AssetType.FOREX -> listOf(Color(0xFF4F7CFF), Color(0xFF6A5CFF))
    AssetType.METAL -> listOf(Color(0xFFF7B733), Color(0xFFFC8A2C))
    AssetType.ENERGY -> listOf(Color(0xFF3A3F55), Color(0xFF7A5C3C))
    AssetType.INDEX -> listOf(Color(0xFF00B4DB), Color(0xFF0083B0))
    AssetType.STOCK -> listOf(Color(0xFF8E54E9), Color(0xFF4776E6))
    AssetType.CRYPTO -> listOf(Color(0xFFF7931A), Color(0xFFE2557C))
    AssetType.COMMODITY -> listOf(Color(0xFF56AB2F), Color(0xFF2E8B57))
    AssetType.OTHER -> listOf(Color(0xFF64748B), Color(0xFF475569))
}

fun avatarText(a: Asset): String = when (a.type) {
    AssetType.FOREX -> a.name.take(3)
    AssetType.METAL -> when { a.symbol.startsWith("GC") -> "Au"; a.symbol.startsWith("SI") -> "Ag"; a.symbol.startsWith("PL") -> "Pt"; a.symbol.startsWith("HG") -> "Cu"; else -> a.name.take(2) }
    AssetType.ENERGY -> when { a.symbol.startsWith("NG") -> "Gas"; a.symbol.startsWith("RB") -> "RB"; else -> "Oil" }
    AssetType.CRYPTO -> a.symbol.substringBefore("-").take(4)
    AssetType.INDEX -> a.name.filter { it.isLetterOrDigit() }.take(3).uppercase()
    else -> a.symbol.substringBefore(".").replace("^", "").replace("=F", "").take(4)
}

@Composable
fun AssetAvatar(a: Asset, size: Dp = 42.dp) {
    Box(
        Modifier.size(size).clip(CircleShape).background(Brush.linearGradient(typeGradient(a.type))),
        contentAlignment = Alignment.Center,
    ) {
        val t = avatarText(a)
        Text(t, color = Color.White, fontWeight = FontWeight.Bold,
            fontSize = if (t.length >= 4) (size.value * 0.26f).sp else (size.value * 0.32f).sp, maxLines = 1)
    }
}

@Composable
fun KeyValue(label: String, value: String, modifier: Modifier = Modifier, valueColor: Color = MaterialTheme.colorScheme.onSurface) {
    Row(modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = Ts.c.muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        // value may shrink too (wraps instead of crushing the label)
        Text(value, color = valueColor, style = MaterialTheme.typography.bodyMedium.merge(Tnum), fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.End, modifier = Modifier.weight(1f, fill = false))
    }
}

@Composable
fun StatTile(label: String, value: String, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.onSurface, sub: String? = null) {
    Column(
        modifier.clip(RoundedCornerShape(14.dp)).background(Ts.c.cardAlt).padding(12.dp),
    ) {
        Text(label, color = Ts.c.muted, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(4.dp))
        Text(value, color = color, style = MaterialTheme.typography.titleMedium.merge(Tnum), fontWeight = FontWeight.Bold, maxLines = 1)
        sub?.let { Text(it, color = Ts.c.muted, style = MaterialTheme.typography.labelSmall, maxLines = 1) }
    }
}

@Composable
fun SegmentedTabs(options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.clip(RoundedCornerShape(12.dp)).background(Ts.c.cardAlt).padding(3.dp),
    ) {
        options.forEachIndexed { i, s ->
            val sel = i == selected
            val bg by animateColorAsState(if (sel) MaterialTheme.colorScheme.primary else Color.Transparent, label = "seg")
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(bg).clickable { onSelect(i) }.padding(vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(s, style = MaterialTheme.typography.labelLarge, color = if (sel) Color.White else Ts.c.muted, maxLines = 1)
            }
        }
    }
}

@Composable
fun PillRow(options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEachIndexed { i, s ->
            val sel = i == selected
            Box(
                Modifier.clip(RoundedCornerShape(50)).background(if (sel) MaterialTheme.colorScheme.primary else Ts.c.cardAlt)
                    .clickable { onSelect(i) }.padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text(s, style = MaterialTheme.typography.labelLarge, color = if (sel) Color.White else MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

@Composable
fun SmallTag(text: String, color: Color, modifier: Modifier = Modifier) {
    Box(modifier.clip(RoundedCornerShape(6.dp)).background(color.copy(alpha = 0.15f)).padding(horizontal = 6.dp, vertical = 2.dp)) {
        Text(text, color = color, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

@Composable
fun LoadingBox(text: String = t("loading"), modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        CircularProgressIndicator(strokeWidth = 3.dp, modifier = Modifier.size(36.dp))
        Spacer(Modifier.height(14.dp))
        Text(text, color = Ts.c.muted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
    }
}

@Composable
fun ErrorBox(msg: String, onRetry: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Rounded.CloudOff, null, tint = Ts.c.muted, modifier = Modifier.size(44.dp))
        Spacer(Modifier.height(12.dp))
        Text(msg, color = Ts.c.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
        if (onRetry != null) {
            Spacer(Modifier.height(16.dp))
            Button(onClick = onRetry) { Text(t("retry")) }
        }
    }
}

@Composable
fun EmptyBox(title: String, sub: String, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(sub, color = Ts.c.muted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
    }
}

@Composable
fun Disclaimer(modifier: Modifier = Modifier) {
    Text(
        t("disclaimer"),
        modifier = modifier.fillMaxWidth().padding(vertical = 12.dp),
        color = Ts.c.muted, style = MaterialTheme.typography.labelSmall, textAlign = TextAlign.Center,
    )
}

@Composable
fun Dot(color: Color, size: Dp = 8.dp) {
    Box(Modifier.size(size).clip(CircleShape).background(color))
}
