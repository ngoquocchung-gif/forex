package com.tradescope.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.tradescope.app.MainActivity
import com.tradescope.app.R
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.data.YahooApi
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.t
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext

/**
 * Home-screen widget: price and daily change of the first 5 favorites.
 * Refreshed by the background worker (~15 min), when added, and every 30 min by the system.
 * Tapping a row opens that asset's analysis; tapping elsewhere opens the app.
 */
class PriceWidget : AppWidgetProvider() {

    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        render(ctx, load(ctx))          // show the last known prices right away
        requestRefresh(ctx)             // then fetch fresh ones
    }

    override fun onEnabled(ctx: Context) = requestRefresh(ctx)

    data class Row(val symbol: String, val name: String, val price: String, val chg: String, val up: Boolean?)
    data class Snapshot(val rows: List<Row>, val atSec: Long)

    companion object {
        private const val MAX_ROWS = 5
        private const val PREFS = "widget"
        private val ROW_IDS = intArrayOf(R.id.row1, R.id.row2, R.id.row3, R.id.row4, R.id.row5)
        private val NAME_IDS = intArrayOf(R.id.name1, R.id.name2, R.id.name3, R.id.name4, R.id.name5)
        private val PRICE_IDS = intArrayOf(R.id.price1, R.id.price2, R.id.price3, R.id.price4, R.id.price5)
        private val CHG_IDS = intArrayOf(R.id.chg1, R.id.chg2, R.id.chg3, R.id.chg4, R.id.chg5)
        private const val UP = 0xFF2EBD85.toInt()
        private const val DOWN = 0xFFF6465D.toInt()
        private const val FLAT = 0xFF8B93A7.toInt()

        private fun ids(ctx: Context): IntArray =
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, PriceWidget::class.java))

        fun hasWidgets(ctx: Context) = ids(ctx).isNotEmpty()

        fun requestRefresh(ctx: Context) {
            WorkManager.getInstance(ctx).enqueueUniqueWork(
                "widget_refresh", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<WidgetWorker>().build(),
            )
        }

        /** Fetch quotes for the favorites and redraw every widget. Safe to call when no widget exists. */
        suspend fun refresh(ctx: Context) {
            if (!hasWidgets(ctx)) return
            val store = (ctx.applicationContext as TradeScopeApp).store
            val favs = store.favoriteAssets().take(MAX_ROWS)
            val rows = coroutineScope {
                favs.map { a ->
                    async(Dispatchers.IO) {
                        val q = runCatching { YahooApi.quote(a) }.getOrNull()
                        if (q == null) Row(a.symbol, a.name, "—", "", null)
                        else Row(a.symbol, a.name, Fmt.price(a, q.price), Fmt.pct(q.changePct), q.changePct?.let { it >= 0 })
                    }
                }.awaitAll()
            }
            // keep the last good price for assets that failed this time
            val old = load(ctx).rows.associateBy { it.symbol }
            val merged = rows.map { r -> if (r.price == "—") old[r.symbol] ?: r else r }
            val snap = Snapshot(merged, System.currentTimeMillis() / 1000)
            save(ctx, snap)
            withContext(Dispatchers.Main) { render(ctx, snap) }
        }

        private fun save(ctx: Context, s: Snapshot) {
            val text = s.rows.joinToString("\n") { listOf(it.symbol, it.name, it.price, it.chg, it.up?.toString() ?: "").joinToString("\t") }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("rows", text).putLong("at", s.atSec).apply()
        }

        private fun load(ctx: Context): Snapshot {
            val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val rows = (p.getString("rows", "") ?: "").lines().mapNotNull { line ->
                val f = line.split("\t")
                if (f.size < 5) null else Row(f[0], f[1], f[2], f[3], f[4].toBooleanStrictOrNull())
            }
            return Snapshot(rows, p.getLong("at", 0))
        }

        private fun render(ctx: Context, s: Snapshot) {
            val mgr = AppWidgetManager.getInstance(ctx)
            val wids = ids(ctx)
            if (wids.isEmpty()) return
            val v = RemoteViews(ctx.packageName, R.layout.widget_prices)
            v.setOnClickPendingIntent(R.id.widget_root, openIntent(ctx, null, 0))
            v.setTextViewText(R.id.updated, if (s.atSec > 0) t("wg_updated", Fmt.time(s.atSec)) else "")
            if (s.rows.isEmpty()) {
                v.setViewVisibility(R.id.empty, View.VISIBLE)
                v.setTextViewText(R.id.empty, t("wg_empty"))
            } else v.setViewVisibility(R.id.empty, View.GONE)
            for (i in 0 until MAX_ROWS) {
                val r = s.rows.getOrNull(i)
                if (r == null) { v.setViewVisibility(ROW_IDS[i], View.GONE); continue }
                v.setViewVisibility(ROW_IDS[i], View.VISIBLE)
                v.setTextViewText(NAME_IDS[i], r.name)
                v.setTextViewText(PRICE_IDS[i], r.price)
                v.setTextViewText(CHG_IDS[i], r.chg)
                v.setTextColor(CHG_IDS[i], when (r.up) { true -> UP; false -> DOWN; null -> FLAT })
                v.setOnClickPendingIntent(ROW_IDS[i], openIntent(ctx, r.symbol, i + 1))
            }
            mgr.updateAppWidget(wids, v)
        }

        private fun openIntent(ctx: Context, symbol: String?, req: Int): PendingIntent {
            val i = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                symbol?.let { putExtra(MainActivity.EXTRA_SYMBOL, it) }
                action = "widget_$req"   // distinct intents so each row keeps its own extra
            }
            return PendingIntent.getActivity(ctx, 7000 + req, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
    }
}

class WidgetWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        PriceWidget.refresh(applicationContext)
        return Result.success()
    }
}
