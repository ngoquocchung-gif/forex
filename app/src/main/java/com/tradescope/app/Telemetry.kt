package com.tradescope.app

import android.content.Context
import android.os.Bundle
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.crashlytics.FirebaseCrashlytics

/**
 * Firebase Analytics + Crashlytics (Remote Config: see ads/AdSwitch.kt), used only when the project has app/google-services.json.
 * Without that file Firebase is never initialised and every call here is a no-op,
 * so the app builds and runs the same way.
 */
object Telemetry {
    private var analytics: FirebaseAnalytics? = null
    private var crashlytics: FirebaseCrashlytics? = null

    val enabled: Boolean get() = analytics != null

    fun init(ctx: Context) {
        try {
            if (FirebaseApp.getApps(ctx).isEmpty()) return
            analytics = FirebaseAnalytics.getInstance(ctx)
            crashlytics = FirebaseCrashlytics.getInstance()
        } catch (e: Throwable) {
            Log.w("Telemetry", "Firebase unavailable: ${e.message}")
            analytics = null; crashlytics = null
        }
    }

    /** Analytics event. Names: lowercase, letters/digits/underscore, ≤ 40 chars. */
    fun event(name: String, vararg params: Pair<String, Any?>) {
        val fa = analytics ?: return
        try {
            val b = Bundle()
            for ((k, v) in params) when (v) {
                null -> {}
                is Int -> b.putLong(k, v.toLong())
                is Long -> b.putLong(k, v)
                is Double -> b.putDouble(k, v)
                is Boolean -> b.putString(k, v.toString())
                else -> b.putString(k, v.toString().take(100))
            }
            fa.logEvent(name, b)
        } catch (_: Throwable) {
        }
    }

    fun screen(name: String) = event(FirebaseAnalytics.Event.SCREEN_VIEW, FirebaseAnalytics.Param.SCREEN_NAME to name)

    fun userProperty(name: String, value: String?) {
        try { analytics?.setUserProperty(name, value) } catch (_: Throwable) {}
    }

    /** Non-fatal error report (e.g. a data source failing in a way we didn't expect). */
    fun error(t: Throwable, where: String = "") {
        val c = crashlytics ?: return
        try {
            if (where.isNotEmpty()) c.log(where)
            c.recordException(t)
        } catch (_: Throwable) {
        }
    }

    fun log(msg: String) {
        try { crashlytics?.log(msg) } catch (_: Throwable) {}
    }
}
