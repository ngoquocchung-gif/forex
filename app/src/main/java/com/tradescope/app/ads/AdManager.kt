package com.tradescope.app.ads

import android.app.Activity
import android.content.Context
import android.util.Log
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import com.tradescope.app.BuildConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Quản lý quảng cáo:
 *  - Banner thích ứng ở cuối màn hình Thị trường / Phân tích / Lịch.
 *  - Quảng cáo xen kẽ (interstitial) khi mở phân tích, có giới hạn tần suất.
 *  - Quảng cáo có thưởng (rewarded) để mở khóa "Quét toàn bộ thị trường" trong 2 giờ.
 *  - Hỏi đồng ý theo GDPR/UMP trước khi tải quảng cáo.
 */
object AdManager {
    private const val TAG = "AdManager"
    private val initialized = AtomicBoolean(false)
    private val _ready = MutableStateFlow(false)
    val ready: StateFlow<Boolean> = _ready

    private var consentInfo: ConsentInformation? = null
    private var interstitial: InterstitialAd? = null
    private var rewarded: RewardedAd? = null
    private var loadingInterstitial = false
    private var loadingRewarded = false
    private var lastInterstitialAt = 0L
    private var opensSinceAd = 0

    /** Mỗi N lần mở phân tích mới hiện 1 quảng cáo, tối thiểu cách nhau MIN_GAP_MS. */
    private const val EVERY_N = 3
    private const val MIN_GAP_MS = 90_000L

    /** Gọi trong Activity.onCreate. */
    fun gatherConsentAndInit(activity: Activity) {
        val info = UserMessagingPlatform.getConsentInformation(activity)
        consentInfo = info
        val params = ConsentRequestParameters.Builder().build()
        info.requestConsentInfoUpdate(activity, params, {
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { err ->
                if (err != null) Log.w(TAG, "Consent: ${err.message}")
                if (info.canRequestAds()) initAds(activity)
            }
        }, { err ->
            Log.w(TAG, "Consent update error: ${err.message}")
            initAds(activity)
        })
        // Đã có đồng ý từ phiên trước → khởi tạo luôn cho nhanh
        if (info.canRequestAds()) initAds(activity)
    }

    val privacyOptionsRequired: Boolean
        get() = consentInfo?.privacyOptionsRequirementStatus == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

    fun showPrivacyOptions(activity: Activity) {
        UserMessagingPlatform.showPrivacyOptionsForm(activity) { err ->
            if (err != null) Log.w(TAG, "Privacy form: ${err.message}")
        }
    }

    private fun initAds(ctx: Context) {
        if (!initialized.compareAndSet(false, true)) return
        val app = ctx.applicationContext
        Thread {
            MobileAds.initialize(app) {
                android.os.Handler(android.os.Looper.getMainLooper()).post {
                    _ready.value = true
                    loadInterstitial(app)
                    loadRewarded(app)
                }
            }
        }.start()
    }

    // ---------------------------------------------------------------- interstitial
    private fun loadInterstitial(ctx: Context) {
        if (interstitial != null || loadingInterstitial || !_ready.value) return
        loadingInterstitial = true
        InterstitialAd.load(ctx, BuildConfig.ADMOB_INTERSTITIAL_ID, AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) { interstitial = ad; loadingInterstitial = false }
                override fun onAdFailedToLoad(e: LoadAdError) { interstitial = null; loadingInterstitial = false }
            })
    }

    /** Gọi khi người dùng mở một màn hình phân tích. [onDone] luôn được gọi (dù có quảng cáo hay không). */
    fun maybeShowInterstitial(activity: Activity?, onDone: () -> Unit) {
        opensSinceAd++
        val ad = interstitial
        val now = System.currentTimeMillis()
        if (activity == null || ad == null || opensSinceAd < EVERY_N || now - lastInterstitialAt < MIN_GAP_MS) {
            activity?.let { loadInterstitial(it) }
            onDone(); return
        }
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                interstitial = null; loadInterstitial(activity); onDone()
            }
            override fun onAdFailedToShowFullScreenContent(e: com.google.android.gms.ads.AdError) {
                interstitial = null; loadInterstitial(activity); onDone()
            }
        }
        opensSinceAd = 0
        lastInterstitialAt = now
        ad.show(activity)
    }

    // ---------------------------------------------------------------- rewarded
    private val _rewardedReady = MutableStateFlow(false)
    val rewardedReady: StateFlow<Boolean> = _rewardedReady

    fun loadRewarded(ctx: Context) {
        if (rewarded != null || loadingRewarded || !_ready.value) return
        loadingRewarded = true
        RewardedAd.load(ctx, BuildConfig.ADMOB_REWARDED_ID, AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) { rewarded = ad; loadingRewarded = false; _rewardedReady.value = true }
                override fun onAdFailedToLoad(e: LoadAdError) { rewarded = null; loadingRewarded = false; _rewardedReady.value = false }
            })
    }

    /** Hiện quảng cáo có thưởng. [onReward] chỉ chạy khi người dùng xem xong. */
    fun showRewarded(activity: Activity, onReward: () -> Unit, onUnavailable: () -> Unit) {
        val ad = rewarded
        if (ad == null) { loadRewarded(activity); onUnavailable(); return }
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                rewarded = null; _rewardedReady.value = false; loadRewarded(activity)
            }
        }
        ad.show(activity) { onReward() }
    }
}

/** Banner thích ứng (adaptive anchored banner). */
@Composable
fun BannerAd(modifier: Modifier = Modifier) {
    val ready by AdManager.ready.collectAsState()
    if (!ready) return
    val ctx = LocalContext.current
    val width = LocalConfiguration.current.screenWidthDp
    AndroidView(
        modifier = modifier.fillMaxWidth(),
        factory = {
            AdView(ctx).apply {
                setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(ctx, width))
                adUnitId = BuildConfig.ADMOB_BANNER_ID
                adListener = object : AdListener() {}
                loadAd(AdRequest.Builder().build())
            }
        },
        onRelease = { it.destroy() },
    )
}
