package com.tradescope.app.ui.profile

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tradescope.app.billing.Premium
import com.tradescope.app.engine.t
import com.tradescope.app.ui.components.TsCard
import com.tradescope.app.ui.findActivity
import com.tradescope.app.ui.openUrl
import com.tradescope.app.ui.theme.Ts
import kotlinx.coroutines.delay

/** "Remove ads" offer, or the active-premium state with restore / manage. */
@Composable
fun PremiumCard() {
    val ctx = LocalContext.current
    val active by Premium.activeFlow.collectAsState()
    val offers by Premium.offers.collectAsState()
    val available by Premium.available.collectAsState()
    val loading by Premium.loading.collectAsState()
    val failures by Premium.failures.collectAsState()
    var msg by remember { mutableStateOf<String?>(null) }

    // Prices still missing: keep asking Play while this card is visible (a few times, slower each time)
    LaunchedEffect(offers.isEmpty(), active) {
        if (active || offers.isNotEmpty()) return@LaunchedEffect
        for (wait in listOf(0L, 3_000L, 10_000L, 30_000L)) { delay(wait); Premium.refresh() }
    }
    var seenFailures by remember { mutableIntStateOf(failures) }
    LaunchedEffect(failures) {
        if (failures != seenFailures) { seenFailures = failures; msg = t("pm_unavailable") }
    }

    TsCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(if (active) Icons.Rounded.Verified else Icons.Rounded.WorkspacePremium, null,
                tint = if (active) Ts.c.bull else Ts.c.wait, modifier = Modifier.size(28.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (active) t("pm_active") else t("pm_title"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(t("pm_sub"), style = MaterialTheme.typography.bodySmall, color = Ts.c.muted)
            }
        }
        Spacer(Modifier.size(12.dp))
        if (!active) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                offers.forEach { o ->
                    val label = if (o.isSub) t("pm_monthly", o.price) else t("pm_lifetime", o.price)
                    if (o.isSub) Button(onClick = { ctx.findActivity()?.let { if (!Premium.buy(it, o)) msg = t("pm_unavailable") } }, modifier = Modifier.fillMaxWidth()) { Text(label) }
                    else OutlinedButton(onClick = { ctx.findActivity()?.let { if (!Premium.buy(it, o)) msg = t("pm_unavailable") } }, modifier = Modifier.fillMaxWidth()) { Text(label) }
                }
                // Never leave the card without a button: say what is going on and offer a retry
                if (offers.isEmpty()) {
                    if (loading || available == null) Text(t("loading"), style = MaterialTheme.typography.bodySmall, color = Ts.c.muted)
                    else {
                        Text(t("pm_unavailable"), style = MaterialTheme.typography.bodySmall, color = Ts.c.muted)
                        OutlinedButton(onClick = { Premium.refresh() }, modifier = Modifier.fillMaxWidth()) { Text(t("retry")) }
                    }
                }
            }
        }
        Row {
            TextButton(onClick = {
                Premium.restore { ok -> msg = if (ok) t("pm_restored") else t("pm_none_found") }
            }) { Text(t("pm_restore")) }
            if (active) TextButton(onClick = { openUrl(ctx, Premium.manageUrl(ctx)) }) { Text(t("pm_manage")) }
        }
        msg?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = Ts.c.muted) }
    }
}
