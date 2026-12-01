package com.tradescope.app.ui.analysis

import com.tradescope.app.engine.t
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.tradescope.app.data.Store
import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.AssetType
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.Plan
import com.tradescope.app.ui.components.KeyValue
import com.tradescope.app.ui.theme.Tnum
import com.tradescope.app.ui.theme.Ts
import java.util.Locale
import kotlin.math.abs

/** Kích thước 1 lot chuẩn (đơn vị tài sản) – có thể khác tùy sàn. */
private fun contractSize(a: Asset): Pair<Double, String>? = when {
    a.type == AssetType.FOREX -> 100_000.0 to t("lot_fx")
    a.symbol.startsWith("GC") -> 100.0 to "1 lot = 100 oz"
    a.symbol.startsWith("SI") -> 5_000.0 to "1 lot = 5,000 oz"
    a.symbol.startsWith("CL") || a.symbol.startsWith("BZ") -> 1_000.0 to "1 lot = 1,000 bbl"
    a.symbol.startsWith("NG") -> 10_000.0 to "1 lot = 10,000 MMBtu"
    else -> null
}

private fun String.num(): Double? = replace(",", ".").trim().toDoubleOrNull()

@Composable
fun PositionSizeDialog(a: Asset, p: Plan, store: Store, onDismiss: () -> Unit) {
    val s = store.settings.value
    var bal by remember { mutableStateOf(String.format(Locale.US, "%.0f", s.balance)) }
    var risk by remember { mutableStateOf(String.format(Locale.US, "%.1f", s.riskPct)) }
    var entry by remember { mutableStateOf(String.format(Locale.US, "%.${a.digits(p.entry)}f", p.entry)) }
    var sl by remember { mutableStateOf(String.format(Locale.US, "%.${a.digits(p.sl)}f", p.sl)) }

    val b = bal.num()
    val r = risk.num()
    val e = entry.num()
    val l = sl.num()
    val ok = b != null && r != null && e != null && l != null && b > 0 && r > 0 && e > 0 && abs(e - l) > 0
    val riskAmt = if (ok) b!! * r!! / 100 else 0.0
    val dist = if (ok) abs(e!! - l!!) else 0.0
    // quy đổi lời/lỗ sang USD
    val quote = if (a.type == AssetType.FOREX) a.currencies.getOrNull(1) ?: "USD" else "USD"
    val base = if (a.type == AssetType.FOREX) a.currencies.getOrNull(0) ?: "" else ""
    val toUsd = when {
        quote == "USD" -> 1.0
        base == "USD" && e != null && e > 0 -> 1.0 / e
        else -> 1.0
    }
    val units = if (ok) riskAmt / (dist * toUsd) else 0.0
    val cs = contractSize(a)

    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                if (b != null && r != null) store.updateSettings { it.copy(balance = b, riskPct = r) }
                onDismiss()
            }) { Text(t("save_close")) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(t("close")) } },
        title = { Text(t("ps_title")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Field(t("ps_balance"), bal, Modifier.weight(1f)) { bal = it }
                    Field(t("ps_risk"), risk, Modifier.weight(1f)) { risk = it }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Field("Entry", entry, Modifier.weight(1f)) { entry = it }
                    Field(t("ps_sl"), sl, Modifier.weight(1f)) { sl = it }
                }
                Spacer(Modifier.height(10.dp))
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Ts.c.cardAlt).padding(12.dp)) {
                    if (!ok) Text(t("ps_invalid"), color = Ts.c.muted)
                    else {
                        KeyValue(t("ps_risk_amt"), String.format(Locale.US, "%,.2f USD", riskAmt), valueColor = Ts.c.bear)
                        KeyValue(t("ps_sl_dist"), Fmt.dist(a, dist, e!!))
                        if (cs != null) {
                            val lots = units / cs.first
                            KeyValue(t("ps_volume"), String.format(Locale.US, "%.2f lot", lots), valueColor = Ts.c.brand)
                            Text(cs.second + (if (quote != "USD" && base != "USD" && a.type == AssetType.FOREX) " · " + t("ps_cross", quote) else ""),
                                style = MaterialTheme.typography.labelSmall, color = Ts.c.muted)
                        } else {
                            KeyValue(t("ps_qty"), String.format(Locale.US, "%,.4f", units), valueColor = Ts.c.brand)
                            KeyValue(t("ps_value"), String.format(Locale.US, "%,.2f USD", units * e), valueColor = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                }
                Text(t("ps_note"),
                    style = MaterialTheme.typography.labelSmall.merge(Tnum), color = Ts.c.muted, modifier = Modifier.padding(top = 8.dp))
            }
        },
    )
}

@Composable
private fun Field(label: String, v: String, modifier: Modifier, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = v, onValueChange = onChange, label = { Text(label) }, singleLine = true, modifier = modifier.padding(vertical = 4.dp),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    )
}
