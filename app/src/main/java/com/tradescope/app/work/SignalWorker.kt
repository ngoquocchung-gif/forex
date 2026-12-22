package com.tradescope.app.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.tradescope.app.MainActivity
import com.tradescope.app.R
import com.tradescope.app.TradeScopeApp
import com.tradescope.app.data.AnalysisService
import com.tradescope.app.data.CalendarApi
import com.tradescope.app.engine.Analyzer
import com.tradescope.app.engine.Fmt
import com.tradescope.app.engine.Tracker
import com.tradescope.app.engine.t
import com.tradescope.app.engine.Candle
import com.tradescope.app.Telemetry
import com.tradescope.app.data.plausible
import java.util.concurrent.TimeUnit

object Notifier {
    const val CH_SIGNAL = "signals"
    const val CH_NEWS = "news"
    const val CH_PRICE = "price_alerts"

    fun createChannels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_SIGNAL, t("ch_signal"), NotificationManager.IMPORTANCE_HIGH).apply {
            description = t("ch_signal_d")
        })
        nm.createNotificationChannel(NotificationChannel(CH_NEWS, t("ch_news"), NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = t("ch_news_d")
        })
        nm.createNotificationChannel(NotificationChannel(CH_PRICE, t("ch_price"), NotificationManager.IMPORTANCE_HIGH).apply {
            description = t("ch_price_d")
        })
    }

    fun canNotify(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun show(ctx: Context, channel: String, id: Int, title: String, body: String, symbol: String? = null) {
        if (!canNotify(ctx)) return
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            symbol?.let { putExtra(MainActivity.EXTRA_SYMBOL, it) }
        }
        val pi = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_signal)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(if (channel != CH_NEWS) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify(id, n)
        } catch (_: SecurityException) {
        }
    }
}

/** Chạy định kỳ ~15 phút: theo dõi vùng BUY/SELL của các mã đang bật chuông và nhắc tin quan trọng. */
class SignalWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as TradeScopeApp
        val store = app.store
        val st = store.settings.value
        val now = System.currentTimeMillis() / 1000
        if (st.alerts) {
            val list = store.loadSignals()
            if (list.isNotEmpty()) {
                val events = runCatching { CalendarApi.events() }.getOrDefault(emptyList())
                for (s in list) {
                    if (now - s.reportT > Tracker.EXPIRY_HOURS * 3600L) continue
                    val a = store.asset(s.symbol) ?: continue
                    val bars = AnalysisService.m5(s.symbol)
                    if (bars.isEmpty()) continue
                    val soon = events.filter { it.impact == "High" && it.country in a.currencies && it.time in now..(now + Analyzer.NEWS_BLACKOUT_MIN * 60) }
                    for (ev in Tracker.check(s, a, bars, now, soon)) {
                        val key = "sig|${s.symbol}|${s.reportT}|${ev.type}|${ev.dir}"
                        if (store.wasNotified(key)) continue
                        store.markNotified(key)
                        Notifier.show(applicationContext, Notifier.CH_SIGNAL, key.hashCode(), ev.title, ev.body, s.symbol)
                    }
                }
                store.mergeSignals(list)
            }
        }
        // Cảnh báo giá: dùng nến M5 kể từ lúc đặt để không bỏ sót cú quét nhanh giữa 2 lần kiểm tra
        val alerts = store.priceAlerts.value
        if (alerts.isNotEmpty()) {
            for ((symbol, group) in alerts.groupBy { it.symbol }) {
                val a = store.asset(symbol) ?: continue
                val bars = AnalysisService.m5(symbol)
                if (bars.isEmpty()) continue
                for (al in group) {
                    val hit = PriceAlertCheck.hit(al.above, al.level, al.createdSec, bars) ?: continue
                    store.removePriceAlert(al.id)
                    val lv = Fmt.price(a, al.level)
                    Notifier.show(applicationContext, Notifier.CH_PRICE, ("pa" + al.id).hashCode(),
                        t(if (al.above) "pa_hit_up_t" else "pa_hit_dn_t", a.name, lv),
                        t("pa_hit_b", Fmt.price(a, bars.last().c), Fmt.time(hit.t)), symbol)
                    Telemetry.event("price_alert_hit", "symbol" to symbol)
                }
            }
        }
        if (st.newsAlerts) {
            val ccys = store.favoriteAssets().flatMap { it.currencies }.toSet()
            val events = runCatching { CalendarApi.events() }.getOrDefault(emptyList())
            for (e in events) {
                if (e.impact != "High" || e.country !in ccys) continue
                if (e.time < now || e.time > now + 35 * 60) continue
                val key = "news|${e.time}|${e.country}|${e.title}"
                if (store.wasNotified(key)) continue
                store.markNotified(key)
                Notifier.show(applicationContext, Notifier.CH_NEWS, key.hashCode(),
                    t("nt_news_t", e.country, e.title),
                    t("nt_news_b", Fmt.time(e.time), e.forecast.ifBlank { "—" }, e.previous.ifBlank { "—" }))
            }
        }
        runCatching { com.tradescope.app.widget.PriceWidget.refresh(applicationContext) }
        return Result.success()
    }

    companion object {
        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SignalWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("signals", ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}

/** Kiểm tra cảnh báo giá trên chuỗi nến (thuần logic, dễ test). */
object PriceAlertCheck {
    /** Nến đầu tiên (sau [sinceSec]) chạm mức; null nếu chưa chạm. */
    fun hit(above: Boolean, level: Double, sinceSec: Long, bars: List<Candle>): Candle? =
        bars.firstOrNull { it.t >= sinceSec && (if (above) it.h >= level else it.l <= level) }
}

/** While the app is open: fire price alerts the moment a live tick crosses the level. */
object ForegroundAlerts {
    fun onTick(ctx: Context, tick: com.tradescope.app.data.Tick) {
        if (!tick.isLive) return
        val store = (ctx.applicationContext as TradeScopeApp).store
        val hits = store.priceAlerts.value.filter {
            it.symbol == tick.symbol && tick.exchangeMs / 1000 >= it.createdSec && tick.plausible(it.level) &&
                (if (it.above) tick.price >= it.level else tick.price <= it.level)
        }
        if (hits.isEmpty()) return
        val a = store.asset(tick.symbol) ?: return
        for (al in hits) {
            store.removePriceAlert(al.id)
            Notifier.show(ctx, Notifier.CH_PRICE, ("pa" + al.id).hashCode(),
                t(if (al.above) "pa_hit_up_t" else "pa_hit_dn_t", a.name, Fmt.price(a, al.level)),
                t("pa_hit_b", Fmt.price(a, tick.price), Fmt.time(tick.exchangeMs / 1000)), a.symbol)
            Telemetry.event("price_alert_hit", "symbol" to a.symbol, "live" to true)
        }
    }
}
