package com.tradescope.app.ui.profile

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import com.tradescope.app.ads.AdDiag
import com.tradescope.app.ads.AdSwitch
import com.tradescope.app.billing.Premium

/** Hidden developer dialog with the last result of every ad format and of the Premium purchase. Vietnamese only: it is not meant for app users. */
@Composable
fun AdDiagDialog(onDismiss: () -> Unit) {
    val ctx = LocalContext.current
    fun report() = AdDiag.report() + "\n\n" + Premium.report(ctx)
    val clipboard = LocalClipboardManager.current
    var text by remember { mutableStateOf(report()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Chẩn đoán quảng cáo và mua Premium") },
        text = {
            SelectionContainer {
                Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.verticalScroll(rememberScrollState()))
            }
        },
        confirmButton = {
            Row {
                TextButton(onClick = { AdSwitch.refresh { text = report() } }) { Text("Làm mới") }
                TextButton(onClick = { clipboard.setText(AnnotatedString(text)) }) { Text("Sao chép") }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Đóng") } },
    )
}
