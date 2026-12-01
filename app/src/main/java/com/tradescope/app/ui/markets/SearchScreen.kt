package com.tradescope.app.ui.markets

import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Spacer
import com.tradescope.app.ads.NativeAdCard
import androidx.compose.foundation.lazy.itemsIndexed
import com.tradescope.app.engine.t
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.tradescope.app.ui.components.PillRow
import com.tradescope.app.ui.components.SmallTag
import com.tradescope.app.ui.openAnalysis
import com.tradescope.app.ui.theme.Ts

private val SUGGEST: List<String> get() = listOf(t("a_gold").substringBefore(" ("), "Bitcoin", "EUR/USD", t("a_wti"), "NVDA", "Nasdaq", t("a_silver").substringBefore(" ("), "USD/JPY", "Tesla", "Ethereum")

@Composable
fun SearchScreen(nav: NavHostController, vm: MarketsViewModel = viewModel()) {
    val ctx = LocalContext.current
    var q by rememberSaveable { mutableStateOf("") }
    val hits by vm.hits.collectAsStateWithLifecycle()
    val searching by vm.searching.collectAsStateWithLifecycle()
    val favs by vm.store.favorites.collectAsStateWithLifecycle()
    val st by vm.state.collectAsStateWithLifecycle()
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    LaunchedEffect(hits) { if (hits.isNotEmpty()) vm.load(hits.take(12)) }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, t("back")) }
            OutlinedTextField(
                value = q,
                onValueChange = { q = it; vm.search(it) },
                modifier = Modifier.weight(1f).focusRequester(focus),
                placeholder = { Text(t("search_ph")) },
                leadingIcon = { Icon(Icons.Rounded.Search, null) },
                trailingIcon = { if (q.isNotEmpty()) IconButton(onClick = { q = ""; vm.search("") }) { Icon(Icons.Rounded.Close, t("clear")) } },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    unfocusedContainerColor = Ts.c.cardAlt, focusedContainerColor = Ts.c.cardAlt,
                    unfocusedBorderColor = Ts.c.stroke,
                ),
            )
        }
        if (searching) LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
        if (q.isBlank()) {
            Column(Modifier.padding(16.dp)) {
                Text(t("suggestions"), style = MaterialTheme.typography.titleMedium)
                PillRow(SUGGEST, -1, { val sg = SUGGEST[it]; q = sg; vm.search(sg) }, Modifier.padding(top = 10.dp))
                Text(
                    t("search_info"),
                    color = Ts.c.muted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 16.dp),
                )
                NativeAdCard("search_idle", Modifier.padding(top = 20.dp), media = true)
            }
        }
        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            itemsIndexed(hits, key = { _, a -> a.symbol }) { i, a ->
                Column {
                    AssetRow(a, st.quotes[a.symbol], a.symbol in st.failed, a.symbol in favs,
                        onClick = { nav.openAnalysis(ctx, a) }, onFav = { vm.store.toggleFavorite(a) })
                    Row(Modifier.padding(start = 66.dp, top = 4.dp)) {
                        SmallTag(a.type.label, Ts.c.brand)
                    }
                    if (hits.size >= 5 && i == 3) { Spacer(Modifier.height(10.dp)); NativeAdCard("search_hits") }
                }
            }
            if (q.isNotBlank() && hits.isEmpty() && !searching) {
                item { Text(t("no_results", q), color = Ts.c.muted, modifier = Modifier.padding(8.dp)) }
            }
        }
    }
}

