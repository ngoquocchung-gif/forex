package com.tradescope.app.ui.analysis

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.SouthEast
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.tradescope.app.data.Store
import com.tradescope.app.engine.Analysis
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.t
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import java.util.Locale

private fun String.num(): Double? = replace(",", ".").trim().toDoubleOrNull()

/** One-tap level suggestion: nearby liquidity levels and ±1% / ±2%. */
private data class Suggest(val label: String, val price: Double)

/**
 * Create a price alert for the asset in [an], and see / delete the existing ones.
 * [onCreate] receives the level; the caller handles the free-limit check.
 */
@Composable
fun PriceAlertDialog(an: Analysis, store: Store, onCreate: (Double) -> Unit, onDismiss: () -> Unit) {
    val a = an.asset
    val price = an.spot.price
    var text by remember { mutableStateOf(String.format(Locale.US, "%.${a.digits(price)}f", price)) }
    val all by store.priceAlerts.collectAsState()
    val mine = all.filter { it.symbol == a.symbol }
    val level = text.num()
    val valid = level != null && level > 0 && price.isFinite() && level != price

    val sugg = buildList {
        an.liq?.above?.take(2)?.forEach { add(Suggest(it.name, it.price)) }
        an.liq?.below?.take(2)?.forEach { add(Suggest(it.name, it.price)) }
        if (price.isFinite()) {
            add(Suggest("+1%", price * 1.01)); add(Suggest("−1%", price * 0.99))
            add(Suggest("+2%", price * 1.02)); add(Suggest("−2%", price * 0.98))
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(t("pa_title") + " · " + a.name) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(t("current_price") + ": " + Fmt.price(a, price), style = MaterialTheme.typography.bodyMedium.merge(Tnum))
                OutlinedTextField(
                    value = text, onValueChange = { text = it }, singleLine = true,
                    label = { Text(t("pa_level")) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    isError = !valid, modifier = Modifier.fillMaxWidth(),
                    textStyle = MaterialTheme.typography.bodyLarge.merge(Tnum),
                )
                if (valid) Text(
                    t(if (level!! > price) "pa_above" else "pa_below", Fmt.price(a, level)),
                    color = if (level > price) Ts.c.bull else Ts.c.bear, style = MaterialTheme.typography.bodySmall,
                ) else Text(t("ps_invalid"), color = Ts.c.bear, style = MaterialTheme.typography.bodySmall)

                // quick picks
                sugg.chunked(2).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        row.forEach { s ->
                            Text(
                                "${s.label}  ${Fmt.price(a, s.price)}",
                                style = MaterialTheme.typography.labelMedium.merge(Tnum), maxLines = 1,
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Ts.c.cardAlt)
                                    .clickable { text = String.format(Locale.US, "%.${a.digits(s.price)}f", s.price) }
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                            )
                        }
                    }
                }
                Text(t("pa_check_note"), color = Ts.c.muted, style = MaterialTheme.typography.labelSmall)

                if (mine.isNotEmpty()) {
                    Text(t("pa_active"), style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 6.dp))
                    mine.forEach { al -> AlertRow(Fmt.price(a, al.level), al.above) { store.removePriceAlert(al.id) } }
                }
            }
        },
        confirmButton = { TextButton(enabled = valid, onClick = { onCreate(level!!) }) { Text(t("pa_add")) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(t("close")) } },
    )
}

@Composable
fun AlertRow(levelText: String, above: Boolean, title: String? = null, onClick: (() -> Unit)? = null, onDelete: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ts.c.cardAlt)
            .let { if (onClick != null) it.clickable(onClick = onClick) else it }
            .padding(start = 12.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (above) Icons.Rounded.NorthEast else Icons.Rounded.SouthEast, null,
            tint = if (above) Ts.c.bull else Ts.c.bear, modifier = Modifier.size(18.dp))
        Column(Modifier.weight(1f).padding(start = 8.dp)) {
            if (title != null) Text(title, style = MaterialTheme.typography.bodyMedium)
            Text(t(if (above) "pa_above" else "pa_below", levelText), style = MaterialTheme.typography.bodySmall.merge(Tnum), color = Ts.c.muted)
        }
        IconButton(onClick = onDelete) { Icon(Icons.Rounded.Close, t("delete"), tint = Ts.c.muted) }
    }
}

