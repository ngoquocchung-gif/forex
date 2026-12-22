package com.tradescope.app.ads

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.remoteconfig.ConfigUpdate
import com.google.firebase.remoteconfig.ConfigUpdateListener
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.google.firebase.remoteconfig.FirebaseRemoteConfigException
import com.google.firebase.remoteconfig.FirebaseRemoteConfigSettings
import com.tradescope.app.BuildConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Remote on/off switch for ALL ads: the boolean parameter [KEY] in Firebase Remote Config.
 *
 * OFF until Firebase says otherwise: first launch, no network, no app/google-services.json, parameter missing.
 * After one successful fetch the last value is remembered by Remote Config and used at the next start.
 * While it is off [AdManager] never touches MobileAds and never asks for ad consent.
 */
object AdSwitch {
    const val KEY = "ads_enabled"
    private const val TAG = "AdSwitch"
    /** Remote Config limits how often an app may fetch. Changes still arrive at once through the real-time listener. */
    private const val MIN_FETCH_SEC = 3600L

    private val _enabled = MutableStateFlow(false)
    val enabledFlow: StateFlow<Boolean> = _enabled
    val enabled: Boolean get() = _enabled.value

    private var rc: FirebaseRemoteConfig? = null
    private var started = false
    private var onChange: (Boolean) -> Unit = {}
    private var status = "chưa chạy"

    /** Call when the first screen opens. [listener] runs on the main thread each time the switch changes. */
    fun start(ctx: Context, listener: (Boolean) -> Unit) {
        if (started) return
        started = true
        onChange = listener
        try {
            if (FirebaseApp.getApps(ctx).isEmpty()) {
                status = "KHÔNG có Firebase (thiếu app/google-services.json)"
                Log.w(TAG, "Firebase is not configured, ads stay off")
                return
            }
            val c = FirebaseRemoteConfig.getInstance()
            rc = c
            c.setConfigSettingsAsync(
                FirebaseRemoteConfigSettings.Builder()
                    .setMinimumFetchIntervalInSeconds(if (BuildConfig.DEBUG) 0L else MIN_FETCH_SEC)
                    .build()
            )
            c.setDefaultsAsync(mapOf<String, Any>(KEY to false))
            // The value saved by the last session first, then ask the server
            c.ensureInitialized().addOnCompleteListener { publish(); refresh() }
            c.addOnConfigUpdateListener(object : ConfigUpdateListener {
                override fun onUpdate(configUpdate: ConfigUpdate) {
                    if (KEY in configUpdate.updatedKeys) c.activate().addOnCompleteListener { publish() }
                }
                override fun onError(error: FirebaseRemoteConfigException) {
                    Log.w(TAG, "Real-time updates unavailable: ${error.message}")
                }
            })
        } catch (e: Throwable) {
            status = "LỖI: ${e.message}"
            Log.w(TAG, "Remote Config unavailable: ${e.message}")
        }
    }

    /** Asks the server again (each return to the app); Remote Config itself skips calls that come too early. */
    fun refresh(onDone: () -> Unit = {}) {
        val c = rc
        if (c == null) { onDone(); return }
        c.fetchAndActivate().addOnCompleteListener { task ->
            status = if (task.isSuccessful) "OK" else "LỖI tải cấu hình: ${task.exception?.message}"
            publish()
            onDone()
        }
    }

    // Firebase task listeners run on the main thread, so the switch only ever changes there
    private fun publish() {
        val on = rc?.getBoolean(KEY) ?: false
        if (on == _enabled.value) return
        _enabled.value = on
        Log.i(TAG, "$KEY = $on")
        onChange(on)
    }

    fun report(): String {
        val source = when (rc?.getValue(KEY)?.source) {
            FirebaseRemoteConfig.VALUE_SOURCE_REMOTE -> "từ Firebase"
            FirebaseRemoteConfig.VALUE_SOURCE_DEFAULT -> "mặc định trong app, chưa nhận được từ Firebase"
            else -> "mặc định"
        }
        return "Công tắc $KEY: ${if (enabled) "BẬT" else "TẮT"} ($source), Remote Config: $status"
    }
}
