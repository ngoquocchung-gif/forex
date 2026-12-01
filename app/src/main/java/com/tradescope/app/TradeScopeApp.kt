package com.tradescope.app

import android.app.Application
import android.content.Context
import com.tradescope.app.data.CalendarApi
import com.tradescope.app.data.I18nLoader
import com.tradescope.app.data.Store
import com.tradescope.app.engine.Fmt
import com.tradescope.app.work.Notifier
import com.tradescope.app.work.SignalWorker
import java.time.ZoneId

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
    }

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
