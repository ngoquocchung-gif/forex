package com.tradescope.app.ads

import android.util.Log
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.tradescope.app.BuildConfig
import com.tradescope.app.billing.Premium
import com.tradescope.app.engine.Fmt

/**
 * Remembers the last result of every ad format, so the reason for missing ads can be read on the phone
 * (Profile → tap the version line 7 times) and in Logcat (tag AdManager), in release builds too.
 */
object AdDiag {
    const val BANNER = "Banner"
    const val COLLAPSIBLE = "Banner thu gọn"
    const val NATIVE = "Native"
    const val INTERSTITIAL = "Interstitial"
    const val APP_OPEN = "App open"
    const val REWARDED = "Rewarded"
    private val FORMATS = listOf(BANNER, COLLAPSIBLE, NATIVE, INTERSTITIAL, APP_OPEN, REWARDED)

    private val last = HashMap<String, String>()

    /** Last error of the consent (UMP) step, null = no error. */
    var consent: String? = null

    private fun now() = Fmt.time(System.currentTimeMillis() / 1000)

    fun loaded(format: String) { last[format] = "OK, tải được lúc ${now()}" }

    fun failed(format: String, e: LoadAdError) {
        Log.w("AdManager", "$format failed: code=${e.code} ${e.message}")
        last[format] = "LỖI ${e.code} lúc ${now()}: ${e.message}\n   → ${hint(e.code)}"
    }

    private fun hint(code: Int): String = when (code) {
        AdRequest.ERROR_CODE_NO_FILL, AdRequest.ERROR_CODE_MEDIATION_NO_FILL ->
            "Yêu cầu đã tới Google nhưng không có quảng cáo trả về: app chưa được AdMob duyệt, tài khoản bị giới hạn, hoặc chưa có nhà quảng cáo."
        AdRequest.ERROR_CODE_INVALID_REQUEST -> "Sai mã đơn vị quảng cáo, sai định dạng, hoặc app chưa được AdMob duyệt."
        AdRequest.ERROR_CODE_NETWORK_ERROR -> "Lỗi mạng, hoặc máy đang chặn quảng cáo (DNS riêng, VPN, AdGuard)."
        AdRequest.ERROR_CODE_APP_ID_MISSING -> "Thiếu ADMOB_APP_ID."
        else -> "Lỗi phía Google, đợi một lúc rồi thử lại."
    }

    fun report(): String = buildString {
        appendLine("App: ${BuildConfig.APPLICATION_ID} ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}, ${BuildConfig.BUILD_TYPE})")
        appendLine(AdSwitch.report())
        // MobileAds must not be called, not even for its version, before ads are switched on
        appendLine("SDK quảng cáo: " + if (AdManager.ready.value) "đã khởi tạo, ${MobileAds.getVersion()}" else "KHÔNG chạy")
        appendLine("Premium: " + if (Premium.active) "ĐANG BẬT → app tắt hết quảng cáo" else "tắt")
        appendLine("Đồng ý quảng cáo (UMP): " + (if (AdManager.canRequestAds) "được phép" else "chưa được phép") + (consent?.let { " – $it" } ?: ""))
        appendLine("Mã banner: ${BuildConfig.ADMOB_BANNER_ID}")
        appendLine()
        for (f in FORMATS) appendLine("• $f: ${last[f] ?: "chưa có kết quả"}")
    }.trimEnd()
}
