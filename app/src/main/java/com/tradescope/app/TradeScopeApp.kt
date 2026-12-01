package com.tradescope.app

import android.app.Application
import android.content.Context
import com.tradescope.app.data.CalendarApi
import com.tradescope.app.data.I18nLoader
import com.tradescope.app.data.Store
import com.tradescope.app.engine.Fmt
import com.tradescope.app.work.Notifier
import com.tradescope.app.work.SignalWorker
import com.tradescope.app.widget.PriceWidget
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import java.time.ZoneId

@OptIn(FlowPreview::class)
class TradeScopeApp : Application() {
    lateinit var store: Store
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        com.tradescope.app.ads.AdManager.attach(this)
        store = Store(this)
        applyLanguage(this)
        CalendarApi.diskDir = cacheDir
        Fmt.displayZone = runCatching { ZoneId.systemDefault() }.getOrDefault(Fmt.VN)
        SignalWorker.schedule(this)
        Telemetry.init(this)
        Telemetry.userProperty("ui_lang", com.tradescope.app.engine.I18n.lang.code)
        com.tradescope.app.billing.Premium.init(this)
        // Widget follows the favorites list
        appScope.launch {
            store.favorites.drop(1).debounce(1500).collect { PriceWidget.requestRefresh(this@TradeScopeApp) }
        }
    }

    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    companion object {
        lateinit var instance: TradeScopeApp
            private set
        val store: Store get() = instance.store

        /** Nạp bản dịch theo cài đặt (hoặc ngôn ngữ hệ thống / ngôn ngữ app của Android 13+). */
        fun applyLanguage(ctx: Context) {
            val app = ctx.applicationContext as TradeScopeApp
            val sys = ctx.resources.configuration.locales[0]
            I18nLoader.apply(app.store.settings.value.lang, sys) { code ->
                runCatching { app.assets.open("i18n/$code.json").bufferedReader(Charsets.UTF_8).use { it.readText() } }.getOrNull()
            }
            Notifier.createChannels(app)
        }
    }
}
