package com.tradescope.app

import androidx.compose.ui.unit.Density
import androidx.compose.ui.platform.LocalDensity
import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.tradescope.app.ads.AdManager
import com.tradescope.app.engine.I18n
import com.tradescope.app.ui.AppRoot
import com.tradescope.app.ui.theme.TradeScopeTheme
import com.tradescope.app.work.Notifier

class MainActivity : ComponentActivity() {

    /** Mã được mở từ thông báo. */
    var pendingSymbol by mutableStateOf<String?>(null)

    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        // Only on a real start: after a rotation or theme change the old intent must not open the analysis again
        if (savedInstanceState == null) pendingSymbol = intent?.getStringExtra(EXTRA_SYMBOL)
        // Android 13+ có thể đổi ngôn ngữ riêng cho app trong Cài đặt hệ thống → nạp lại
        TradeScopeApp.applyLanguage(this)
        AdManager.gatherConsentAndInit(this)
        setContent {
            val settings by TradeScopeApp.store.settings.collectAsStateWithLifecycle()
            val dir = if (I18n.lang.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr
            // Respect the user's font size, but cap it at 1.3× so dense trading screens keep their layout
            val density = LocalDensity.current
            val capped = Density(density.density, minOf(density.fontScale, 1.3f))
            CompositionLocalProvider(LocalLayoutDirection provides dir, LocalDensity provides capped) {
                TradeScopeTheme(themeMode = settings.theme) {
                    AppRoot(
                        pendingSymbol = pendingSymbol,
                        onPendingConsumed = { pendingSymbol = null },
                    )
                }
            }
        }
    }

    /** Đổi ngôn ngữ trong app: lưu, nạp bản dịch, khởi động lại giao diện (xóa phân tích cũ đang hiển thị). */
    fun changeLanguage(code: String) {
        TradeScopeApp.store.updateSettings { it.copy(lang = code) }
        TradeScopeApp.applyLanguage(this)
        val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        startActivity(i)
        finish()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_SYMBOL)?.let { pendingSymbol = it }
    }

    fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && !Notifier.canNotify(this)) {
            notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    companion object {
        const val EXTRA_SYMBOL = "symbol"
    }
}
