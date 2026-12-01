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
import java.util.concurrent.TimeUnit

object Notifier {
    const val CH_SIGNAL = "signals"
    const val CH_NEWS = "news"

    fun createChannels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_SIGNAL, t("ch_signal"), NotificationManager.IMPORTANCE_HIGH).apply {
            description = t("ch_signal_d")
        })
        nm.createNotificationChannel(NotificationChannel(CH_NEWS, t("ch_news"), NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = t("ch_news_d")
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
            .setPriority(if (channel == CH_SIGNAL) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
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
                store.saveSignals(list)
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
