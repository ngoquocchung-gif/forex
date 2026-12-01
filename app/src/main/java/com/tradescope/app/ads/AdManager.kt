package com.tradescope.app.ads

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.ads.mediation.admob.AdMobAdapter
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdLoader
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.appopen.AppOpenAd
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.nativead.NativeAd
import com.google.android.gms.ads.nativead.NativeAdOptions
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import com.tradescope.app.BuildConfig
import com.tradescope.app.billing.Premium
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.lang.ref.WeakReference
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Tuning knobs for every ad format. All caps exist so that ads earn as much as possible
 * without making people uninstall the app (retention is what drives long-term revenue).
 */
object AdConfig {
    /** Interstitial: at most 1 per N "natural breaks" (open an analysis, finish a scan). */
    const val INTERSTITIAL_EVERY_N = 2
    const val INTERSTITIAL_MIN_GAP_MS = 60_000L
    const val INTERSTITIAL_DAILY_CAP = 30
    /** No interstitial during the first seconds of a session (first impression matters). */
    const val SESSION_GRACE_MS = 30_000L

    /** App-open ad: when the user comes back after being away, and on cold start (not first install). */
    const val APP_OPEN_MIN_GAP_MS = 20 * 60_000L
    const val APP_OPEN_MIN_BACKGROUND_MS = 30_000L
    const val APP_OPEN_COLD_START_WINDOW_MS = 4_500L
    const val APP_OPEN_MAX_AGE_MS = 4 * 3600_000L

    /** Minimum gap between any two full-screen ads (app-open, interstitial). */
    const val FULLSCREEN_COOLDOWN_MS = 45_000L

    /** Native ads kept ready for list placements. */
    const val NATIVE_POOL_SIZE = 3
    const val NATIVE_MAX_AGE_MS = 55 * 60_000L
    const val NATIVE_MAX_SLOTS = 12

    /** Collapsible banner (higher eCPM) at most once per this interval; plain adaptive banner otherwise. */
    const val COLLAPSIBLE_MIN_GAP_MS = 3 * 60_000L

    /** Rewarded unlocks. */
    const val SCAN_UNLOCK_MS = 2 * 3600_000L
    const val TRACK_UNLOCK_MS = 24 * 3600_000L
    const val FREE_TRACK_LIMIT = 2
    const val FREE_ALERT_LIMIT = 3

    /** Native placements inside lists: first ad after [first] rows, then every [every] rows. */
    fun nativeAt(index: Int, first: Int, every: Int): Boolean = index >= first - 1 && (index - (first - 1)) % every == 0
}

/**
 * All ad formats:
 *  - Adaptive banner at the bottom of every main screen; collapsible banner on the analysis screen.
 *  - Native ads blended into lists (markets, scan results, news, calendar, journal, analysis).
 *  - App-open ad when returning to the app.
 *  - Interstitial at natural breaks (opening an analysis, after a scan), frequency-capped.
 *  - Rewarded: unlock whole-market scan (2 h) and unlimited signal tracking (24 h).
 *  - GDPR / UMP consent before any ad request.
 */
object AdManager {
    private const val TAG = "AdManager"
    private val main = Handler(Looper.getMainLooper())
    private val initialized = AtomicBoolean(false)
    private val _ready = MutableStateFlow(false)
    val ready: StateFlow<Boolean> = _ready

    private lateinit var app: Application
    private var consentInfo: ConsentInformation? = null
    private var current: WeakReference<Activity>? = null
    private var started = 0
    private var backgroundAt = 0L
    private var sessionStart = System.currentTimeMillis()
    private val processStart = System.currentTimeMillis()
    private var launches = 0
    private var coldStartPending = true
    private var suppressAppOpen = false
    private var fullScreenShowing = false
    private var lastFullScreenAt = 0L

    fun request(): AdRequest = AdRequest.Builder().build()

    // ================================================================ lifecycle
    /** Call once from Application.onCreate. */
    fun attach(application: Application) {
        app = application
        val prefs = application.getSharedPreferences("ads", Context.MODE_PRIVATE)
        launches = prefs.getInt("launches", 0) + 1
        prefs.edit().putInt("launches", launches).apply()
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(a: Activity) {
                started++
                if (!isAdActivity(a)) current = WeakReference(a)
                if (started == 1) onForeground()
            }
            override fun onActivityResumed(a: Activity) { if (!isAdActivity(a)) current = WeakReference(a) }
            override fun onActivityStopped(a: Activity) {
                started = (started - 1).coerceAtLeast(0)
                if (started == 0 && !a.isChangingConfigurations) backgroundAt = System.currentTimeMillis()
            }
            override fun onActivityCreated(a: Activity, b: Bundle?) {}
            override fun onActivityPaused(a: Activity) {}
            override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
            override fun onActivityDestroyed(a: Activity) {}
        })
    }

    private fun isAdActivity(a: Activity) = !a.javaClass.name.startsWith("com.tradescope")
    private fun activity(): Activity? = current?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }

    /** The next return to the app should not show an app-open ad (we sent the user to a browser, share sheet…). */
    fun suppressNextAppOpen() { suppressAppOpen = true }

    /** An ad was clicked: returning from the advertiser's page must not trigger another full-screen ad. */
    internal fun onAdClicked() { suppressAppOpen = true }

    private fun onForeground() {
        val now = System.currentTimeMillis()
        if (backgroundAt == 0L) return                   // cold start is handled when the ad loads
        val away = now - backgroundAt
        backgroundAt = 0L
        if (away > 30 * 60_000L) sessionStart = now
        if (suppressAppOpen) { suppressAppOpen = false; return }
        if (away >= AdConfig.APP_OPEN_MIN_BACKGROUND_MS) main.postDelayed({ showAppOpenIfAllowed() }, 250)
    }

    // ================================================================ consent + init
    /** Call in Activity.onCreate. */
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
        val appCtx = ctx.applicationContext
        Thread {
            MobileAds.initialize(appCtx) {
                main.post {
                    _ready.value = true
                    loadAppOpen()
                    loadInterstitial()
                    loadRewarded()
                    NativePool.fill(appCtx)
                }
            }
        }.start()
    }

    private fun fullScreenAllowed(now: Long = System.currentTimeMillis()) =
        !fullScreenShowing && now - lastFullScreenAt >= AdConfig.FULLSCREEN_COOLDOWN_MS

    // ================================================================ app open
    private var appOpen: AppOpenAd? = null
    private var appOpenLoadedAt = 0L
    private var loadingAppOpen = false
    private var lastAppOpenAt = 0L

    private fun loadAppOpen() {
        if (!_ready.value || loadingAppOpen || appOpen != null) return
        loadingAppOpen = true
        AppOpenAd.load(app, BuildConfig.ADMOB_APP_OPEN_ID, request(), object : AppOpenAd.AppOpenAdLoadCallback() {
            override fun onAdLoaded(ad: AppOpenAd) {
                appOpen = ad; appOpenLoadedAt = System.currentTimeMillis(); loadingAppOpen = false
                // Cold start: show only if it arrived quickly and this is not the very first launch.
                if (coldStartPending) {
                    coldStartPending = false
                    if (launches >= 2 && System.currentTimeMillis() - processStart <= AdConfig.APP_OPEN_COLD_START_WINDOW_MS) showAppOpenIfAllowed()
                }
            }
            override fun onAdFailedToLoad(e: LoadAdError) { loadingAppOpen = false; coldStartPending = false }
        })
    }

    private fun showAppOpenIfAllowed() {
        if (Premium.active) return
        val now = System.currentTimeMillis()
        val ad = appOpen
        if (ad == null || now - appOpenLoadedAt > AdConfig.APP_OPEN_MAX_AGE_MS) { appOpen = null; loadAppOpen(); return }
        if (now - lastAppOpenAt < AdConfig.APP_OPEN_MIN_GAP_MS || !fullScreenAllowed(now)) return
        val act = activity() ?: return
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() { fullScreenShowing = false; appOpen = null; loadAppOpen() }
            override fun onAdFailedToShowFullScreenContent(e: AdError) { fullScreenShowing = false; appOpen = null; loadAppOpen() }
            override fun onAdClicked() { AdManager.onAdClicked() }
        }
        fullScreenShowing = true
        lastAppOpenAt = now; lastFullScreenAt = now
        ad.show(act)
    }

    // ================================================================ interstitial
    private var interstitial: InterstitialAd? = null
    private var loadingInterstitial = false
    private var breaks = 0
    private var shownDay: LocalDate = LocalDate.now()
    private var shownToday = 0

    private fun loadInterstitial() {
        if (interstitial != null || loadingInterstitial || !_ready.value) return
        loadingInterstitial = true
        InterstitialAd.load(app, BuildConfig.ADMOB_INTERSTITIAL_ID, request(), object : InterstitialAdLoadCallback() {
            override fun onAdLoaded(ad: InterstitialAd) { interstitial = ad; loadingInterstitial = false }
            override fun onAdFailedToLoad(e: LoadAdError) { interstitial = null; loadingInterstitial = false }
        })
    }

    /**
     * Call at a natural break (opening an analysis, a finished scan). [onDone] always runs,
     * right away if no ad is shown, or after the ad is closed.
     */
    fun maybeShowInterstitial(activity: Activity?, onDone: () -> Unit) {
        if (Premium.active) { onDone(); return }
        breaks++
        val now = System.currentTimeMillis()
        if (LocalDate.now() != shownDay) { shownDay = LocalDate.now(); shownToday = 0 }
        val ad = interstitial
        val allowed = activity != null && ad != null &&
            breaks >= AdConfig.INTERSTITIAL_EVERY_N &&
            now - sessionStart >= AdConfig.SESSION_GRACE_MS &&
            now - lastInterstitialAt >= AdConfig.INTERSTITIAL_MIN_GAP_MS &&
            shownToday < AdConfig.INTERSTITIAL_DAILY_CAP &&
            fullScreenAllowed(now)
        if (!allowed) { loadInterstitial(); onDone(); return }
        ad!!.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() { fullScreenShowing = false; interstitial = null; loadInterstitial(); onDone() }
            override fun onAdFailedToShowFullScreenContent(e: AdError) { fullScreenShowing = false; interstitial = null; loadInterstitial(); onDone() }
            override fun onAdClicked() { AdManager.onAdClicked() }
        }
        breaks = 0; shownToday++
        fullScreenShowing = true
        lastInterstitialAt = now; lastFullScreenAt = now
        ad.show(activity!!)
    }
    private var lastInterstitialAt = 0L

    // ================================================================ rewarded
    private var rewarded: RewardedAd? = null
    private var loadingRewarded = false
    private val _rewardedReady = MutableStateFlow(false)
    val rewardedReady: StateFlow<Boolean> = _rewardedReady

    fun loadRewarded() {
        if (rewarded != null || loadingRewarded || !_ready.value) return
        loadingRewarded = true
        RewardedAd.load(app, BuildConfig.ADMOB_REWARDED_ID, request(), object : RewardedAdLoadCallback() {
            override fun onAdLoaded(ad: RewardedAd) { rewarded = ad; loadingRewarded = false; _rewardedReady.value = true }
            override fun onAdFailedToLoad(e: LoadAdError) { rewarded = null; loadingRewarded = false; _rewardedReady.value = false }
        })
    }

    /** Shows a rewarded ad. [onReward] runs only when the user earns the reward. */
    fun showRewarded(activity: Activity, onReward: () -> Unit, onUnavailable: () -> Unit) {
        val ad = rewarded
        if (ad == null) { loadRewarded(); onUnavailable(); return }
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                fullScreenShowing = false; rewarded = null; _rewardedReady.value = false; loadRewarded()
            }
            override fun onAdFailedToShowFullScreenContent(e: AdError) {
                fullScreenShowing = false; rewarded = null; _rewardedReady.value = false; loadRewarded(); onUnavailable()
            }
            override fun onAdClicked() { AdManager.onAdClicked() }
        }
        fullScreenShowing = true
        // A rewarded ad the user chose to watch resets the interstitial clock: no forced ad right after.
        lastInterstitialAt = System.currentTimeMillis(); lastFullScreenAt = lastInterstitialAt
        ad.show(activity) { onReward() }
    }

    // ================================================================ banners
    private var lastCollapsibleAt = 0L

    /** Banner request; collapsible (bottom) when allowed, which earns more than a plain banner. */
    internal fun bannerRequest(collapsible: Boolean): AdRequest {
        val now = System.currentTimeMillis()
        if (!collapsible || now - lastCollapsibleAt < AdConfig.COLLAPSIBLE_MIN_GAP_MS) return request()
        lastCollapsibleAt = now
        val extras = Bundle().apply {
            putString("collapsible", "bottom")
            putString("collapsible_request_id", UUID.randomUUID().toString())
        }
        return AdRequest.Builder().addNetworkExtrasBundle(AdMobAdapter::class.java, extras).build()
    }
}

/** Keeps a few native ads loaded and hands one to each list slot (re-used while fresh). */
object NativePool {
    private class Entry(val ad: NativeAd, val at: Long)
    private val queue = ArrayDeque<Entry>()
    private val slots = LinkedHashMap<String, Entry>()
    private var loading = false
    private val _version = MutableStateFlow(0)
    /** Bumps when a new ad arrives, so empty slots can retry. */
    val version: StateFlow<Int> = _version

    fun fill(ctx: Context) {
        if (loading || !AdManager.ready.value || Premium.active) return
        val need = AdConfig.NATIVE_POOL_SIZE - queue.size
        if (need <= 0) return
        loading = true
        var pending = need
        val loader = AdLoader.Builder(ctx.applicationContext, BuildConfig.ADMOB_NATIVE_ID)
            .forNativeAd { ad ->
                queue.addLast(Entry(ad, System.currentTimeMillis()))
                _version.value++
                if (--pending <= 0) loading = false
            }
            .withAdListener(object : com.google.android.gms.ads.AdListener() {
                override fun onAdFailedToLoad(e: LoadAdError) { loading = false }
                override fun onAdClicked() { AdManager.onAdClicked() }
            })
            .withNativeAdOptions(
                NativeAdOptions.Builder()
                    .setAdChoicesPlacement(NativeAdOptions.ADCHOICES_TOP_RIGHT)
                    .setMediaAspectRatio(NativeAdOptions.NATIVE_MEDIA_ASPECT_RATIO_LANDSCAPE)
                    .build()
            )
            .build()
        loader.loadAds(AdManager.request(), need.coerceIn(1, 5))
    }

    /** The ad for a list slot, or null if none is ready yet. */
    fun forSlot(ctx: Context, slot: String): NativeAd? {
        val now = System.currentTimeMillis()
        slots[slot]?.let { if (now - it.at < AdConfig.NATIVE_MAX_AGE_MS) return it.ad; it.ad.destroy(); slots.remove(slot) }
        while (queue.isNotEmpty() && now - queue.first().at >= AdConfig.NATIVE_MAX_AGE_MS) queue.removeFirst().ad.destroy()
        val e = queue.removeFirstOrNull()
        fill(ctx)
        if (e == null) return null
        slots[slot] = e
        if (slots.size > AdConfig.NATIVE_MAX_SLOTS) {
            val oldest = slots.keys.first(); slots.remove(oldest)?.ad?.destroy()
        }
        return e.ad
    }
}
