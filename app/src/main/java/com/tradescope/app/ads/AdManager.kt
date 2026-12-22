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
    /** Interstitial: at most 1 per N "natural breaks" (close an analysis, finish a scan). */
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
    /** A native request that never reports back is considered lost after this time. */
    const val NATIVE_LOAD_TIMEOUT_MS = 60_000L
    /** Must be shorter than the first retry delay. */
    const val NATIVE_PAUSE_AFTER_FAIL_MS = 25_000L

    /** Interstitial and rewarded ads expire one hour after loading; drop them a little earlier. */
    const val FULLSCREEN_MAX_AGE_MS = 55 * 60_000L

    /** Waiting times after a failed request (real ads often return "no fill"; test ads never do). */
    private val RETRY_DELAYS_MS = longArrayOf(30_000, 60_000, 120_000, 300_000, 600_000)
    /** Delay before retry number [attempt] (0-based), or null when it is time to give up. */
    fun retryDelay(attempt: Int): Long? = RETRY_DELAYS_MS.getOrNull(attempt)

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

/** Repeats a failed ad request a few times, each time waiting longer, so ad servers are never hammered. */
internal class AdRetry(private val main: Handler, private val load: () -> Unit) {
    private var attempt = 0
    private val task = Runnable { if (AdManager.inForeground) load() }   // back in the app → AdManager.loadMissing()
    fun failed() {
        val delay = AdConfig.retryDelay(attempt) ?: return
        attempt++
        main.removeCallbacks(task)
        main.postDelayed(task, delay)
    }
    fun reset() { attempt = 0; main.removeCallbacks(task) }
}

/**
 * All ad formats:
 *  - Adaptive banner at the bottom of every main screen; collapsible banner on the analysis screen.
 *  - Native ads blended into lists (markets, scan results, news, calendar, journal, analysis).
 *  - App-open ad when returning to the app.
 *  - Interstitial at natural breaks (closing an analysis, after a scan), frequency-capped.
 *  - Rewarded: unlock whole-market scan (2 h) and unlimited signal tracking (24 h).
 *  - GDPR / UMP consent before any ad request.
 * Nothing here runs while [AdSwitch] (Remote Config "ads_enabled") is off.
 */
object AdManager {
    private const val TAG = "AdManager"
    private val main = Handler(Looper.getMainLooper())
    private const val TEST_PUBLISHER = "ca-app-pub-3940256099942544/"
    private val initialized = AtomicBoolean(false)
    /** MobileAds has finished starting. It cannot be stopped again in the same process, so [_ready] also follows the switch. */
    private var sdkReady = false
    private val _ready = MutableStateFlow(false)
    /** Ads may be requested and shown: the SDK is running and the switch is on. */
    val ready: StateFlow<Boolean> = _ready

    private lateinit var app: Application
    private var consentInfo: ConsentInformation? = null
    /** The last consent update failed where a consent form is required, so no ad was requested yet. */
    private var consentRetry = false
    private var current: WeakReference<Activity>? = null
    private var started = 0
    private var backgroundAt = 0L
    private var sessionStart = System.currentTimeMillis()
    /** First time a screen of the app was shown in this process (0 = only background work so far). */
    private var coldStartAt = 0L
    private var launches = 0
    private var coldStartPending = true
    private var suppressAppOpen = false
    private var fullScreenShowing = false
    private var lastFullScreenAt = 0L

    /** True while one of the app's screens (or a full-screen ad) is visible. */
    val inForeground: Boolean get() = started > 0

    fun request(): AdRequest = AdRequest.Builder().build()

    // ================================================================ lifecycle
    /** Call once from Application.onCreate. */
    fun attach(application: Application) {
        app = application
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(a: Activity) {
                started++
                if (!isAdActivity(a)) current = WeakReference(a)
                if (coldStartAt == 0L) onColdStart()          // after [current] is set: ads may be switched on right away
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

    /**
     * Runs when the first screen opens, not when the process starts: WorkManager and the widget also start
     * the process in the background, which used to count as a "launch" and use up the cold-start window.
     */
    private fun onColdStart() {
        coldStartAt = System.currentTimeMillis()
        sessionStart = coldStartAt
        val prefs = app.getSharedPreferences("ads", Context.MODE_PRIVATE)
        launches = prefs.getInt("launches", 0) + 1
        prefs.edit().putInt("launches", launches).apply()
        AdSwitch.start(app) { on -> onSwitch(on) }
    }

    /** ads_enabled changed (main thread). */
    private fun onSwitch(on: Boolean) {
        if (!on) {
            _ready.value = false                          // hides banners and native cards, stops every request
            appOpenRetry.reset(); interstitialRetry.reset(); rewardedRetry.reset()
            appOpen = null; interstitial = null; rewarded = null
            _rewardedReady.value = false
            main.post { if (!AdSwitch.enabled) NativePool.clear() }
        } else if (sdkReady) {
            _ready.value = true
            loadMissing()
        } else {
            val act = activity()?.takeIf { inForeground }   // in the background: wait, a consent form needs a visible screen
            if (act != null) gatherConsentAndInit(act) else consentRetry = true
        }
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
        AdSwitch.refresh()
        if (consentRetry) activity()?.let { gatherConsentAndInit(it) }
        loadMissing()
        if (away > 30 * 60_000L) sessionStart = now
        if (suppressAppOpen) { suppressAppOpen = false; return }
        if (away >= AdConfig.APP_OPEN_MIN_BACKGROUND_MS) main.postDelayed({ showAppOpenIfAllowed() }, 250)
    }

    // ================================================================ consent + init
    /** Call in Activity.onCreate. Does nothing while ads are switched off; [onSwitch] calls it again when they are turned on. */
    fun gatherConsentAndInit(activity: Activity) {
        if (!AdSwitch.enabled) return
        consentRetry = false
        val info = UserMessagingPlatform.getConsentInformation(activity)
        consentInfo = info
        val params = ConsentRequestParameters.Builder().build()
        info.requestConsentInfoUpdate(activity, params, {
            if (!AdSwitch.enabled) return@requestConsentInfoUpdate
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { err ->
                AdDiag.consent = err?.message
                if (err != null) Log.w(TAG, "Consent: ${err.message}")
                if (info.canRequestAds()) initAds(activity)
            }
        }, { err ->
            AdDiag.consent = err.message
            Log.w(TAG, "Consent update error: ${err.message}")
            // No answer from the consent server: keep an earlier consent, or go on where no consent form is required.
            // In the EEA / UK / Switzerland wait, and ask again when the user comes back to the app.
            if (info.canRequestAds() || !ConsentRegion.formRequired(activity)) initAds(activity)
            else consentRetry = true
        })
        if (info.canRequestAds()) initAds(activity)
    }

    val canRequestAds: Boolean get() = consentInfo?.canRequestAds() == true

    val privacyOptionsRequired: Boolean
        get() = consentInfo?.privacyOptionsRequirementStatus == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

    fun showPrivacyOptions(activity: Activity) {
        UserMessagingPlatform.showPrivacyOptionsForm(activity) { err ->
            if (err != null) Log.w(TAG, "Privacy form: ${err.message}")
        }
    }

    private fun initAds(ctx: Context) {
        if (!AdSwitch.enabled || !debugUsesTestIds()) return
        if (!initialized.compareAndSet(false, true)) return
        val appCtx = ctx.applicationContext
        Thread {
            // Switched off in the last moment: leave the SDK alone, turning ads on again starts it
            if (!AdSwitch.enabled) { initialized.set(false); return@Thread }
            MobileAds.initialize(appCtx) {
                main.post {
                    sdkReady = true
                    _ready.value = AdSwitch.enabled
                    loadMissing()
                }
            }
        }.start()
    }

    /** Safety net for app/build.gradle.kts: a debug build with a real ad unit id must not start ads at all. */
    private fun debugUsesTestIds(): Boolean {
        if (!BuildConfig.DEBUG) return true
        val ok = listOf(
            BuildConfig.ADMOB_BANNER_ID, BuildConfig.ADMOB_COLLAPSIBLE_ID, BuildConfig.ADMOB_NATIVE_ID,
            BuildConfig.ADMOB_INTERSTITIAL_ID, BuildConfig.ADMOB_APP_OPEN_ID, BuildConfig.ADMOB_REWARDED_ID,
        ).all { it.startsWith(TEST_PUBLISHER) }
        if (!ok) Log.e(TAG, "Debug build has a real ad unit id, ads are blocked")
        return ok
    }

    /** Requests every format that has no usable ad (after start-up and each time the user comes back). */
    private fun loadMissing() {
        if (!_ready.value || Premium.active) return
        appOpenRetry.reset(); interstitialRetry.reset(); rewardedRetry.reset()
        loadAppOpen()
        loadInterstitial()
        loadRewarded()
        NativePool.refill(app)
    }

    private fun expired(loadedAt: Long) = System.currentTimeMillis() - loadedAt > AdConfig.FULLSCREEN_MAX_AGE_MS

    private fun fullScreenAllowed(now: Long = System.currentTimeMillis()) =
        !fullScreenShowing && now - lastFullScreenAt >= AdConfig.FULLSCREEN_COOLDOWN_MS

    // ================================================================ app open
    private var appOpen: AppOpenAd? = null
    private var appOpenLoadedAt = 0L
    private var loadingAppOpen = false
    private var lastAppOpenAt = 0L
    private val appOpenRetry = AdRetry(main) { loadAppOpen() }

    private fun loadAppOpen() {
        if (!_ready.value || loadingAppOpen || appOpen != null || Premium.active) return
        loadingAppOpen = true
        AppOpenAd.load(app, BuildConfig.ADMOB_APP_OPEN_ID, request(), object : AppOpenAd.AppOpenAdLoadCallback() {
            override fun onAdLoaded(ad: AppOpenAd) {
                if (!AdSwitch.enabled) { loadingAppOpen = false; return }
                appOpen = ad; appOpenLoadedAt = System.currentTimeMillis(); loadingAppOpen = false
                appOpenRetry.reset(); AdDiag.loaded(AdDiag.APP_OPEN)
                // Cold start: show only if it arrived quickly and this is not the very first launch.
                if (coldStartPending) {
                    coldStartPending = false
                    if (launches >= 2 && System.currentTimeMillis() - coldStartAt <= AdConfig.APP_OPEN_COLD_START_WINDOW_MS) showAppOpenIfAllowed()
                }
            }
            override fun onAdFailedToLoad(e: LoadAdError) {
                loadingAppOpen = false; coldStartPending = false
                AdDiag.failed(AdDiag.APP_OPEN, e); appOpenRetry.failed()
            }
        })
    }

    private fun showAppOpenIfAllowed() {
        if (!AdSwitch.enabled || Premium.active) return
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
    private var interstitialLoadedAt = 0L
    private var loadingInterstitial = false
    private val interstitialRetry = AdRetry(main) { loadInterstitial() }
    private var breaks = 0
    private var shownDay: LocalDate = LocalDate.now()
    private var shownToday = 0

    private fun loadInterstitial() {
        if (interstitial != null && expired(interstitialLoadedAt) && !fullScreenShowing) interstitial = null
        if (interstitial != null || loadingInterstitial || !_ready.value || Premium.active) return
        loadingInterstitial = true
        InterstitialAd.load(app, BuildConfig.ADMOB_INTERSTITIAL_ID, request(), object : InterstitialAdLoadCallback() {
            override fun onAdLoaded(ad: InterstitialAd) {
                if (!AdSwitch.enabled) { loadingInterstitial = false; return }
                interstitial = ad; interstitialLoadedAt = System.currentTimeMillis(); loadingInterstitial = false
                interstitialRetry.reset(); AdDiag.loaded(AdDiag.INTERSTITIAL)
            }
            override fun onAdFailedToLoad(e: LoadAdError) {
                interstitial = null; loadingInterstitial = false
                AdDiag.failed(AdDiag.INTERSTITIAL, e); interstitialRetry.failed()
            }
        })
    }

    /**
     * Call at a natural break (a closed analysis, a finished scan). [onDone] always runs,
     * right away if no ad is shown, or after the ad is closed.
     */
    fun maybeShowInterstitial(activity: Activity?, onDone: () -> Unit) {
        if (!AdSwitch.enabled || Premium.active) { onDone(); return }
        breaks++
        val now = System.currentTimeMillis()
        if (LocalDate.now() != shownDay) { shownDay = LocalDate.now(); shownToday = 0 }
        val ad = interstitial?.takeIf { !expired(interstitialLoadedAt) }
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
    private var rewardedLoadedAt = 0L
    private var loadingRewarded = false
    private val rewardedRetry = AdRetry(main) { loadRewarded() }
    private val _rewardedReady = MutableStateFlow(false)
    val rewardedReady: StateFlow<Boolean> = _rewardedReady

    fun loadRewarded() {
        if (rewarded != null && expired(rewardedLoadedAt) && !fullScreenShowing) { rewarded = null; _rewardedReady.value = false }
        if (rewarded != null || loadingRewarded || !_ready.value || Premium.active) return
        loadingRewarded = true
        RewardedAd.load(app, BuildConfig.ADMOB_REWARDED_ID, request(), object : RewardedAdLoadCallback() {
            override fun onAdLoaded(ad: RewardedAd) {
                if (!AdSwitch.enabled) { loadingRewarded = false; return }
                rewarded = ad; rewardedLoadedAt = System.currentTimeMillis(); loadingRewarded = false; _rewardedReady.value = true
                rewardedRetry.reset(); AdDiag.loaded(AdDiag.REWARDED)
            }
            override fun onAdFailedToLoad(e: LoadAdError) {
                rewarded = null; loadingRewarded = false; _rewardedReady.value = false
                AdDiag.failed(AdDiag.REWARDED, e); rewardedRetry.failed()
            }
        })
    }

    /** Shows a rewarded ad. [onReward] runs only when the user earns the reward. */
    fun showRewarded(activity: Activity, onReward: () -> Unit, onUnavailable: () -> Unit) {
        val ad = rewarded?.takeIf { AdSwitch.enabled && !expired(rewardedLoadedAt) }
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
    /** Access-ordered: when it is full, the slot used longest ago is dropped first. */
    private val slots = LinkedHashMap<String, Entry>(16, 0.75f, true)
    private var loading = false
    private var loadingSince = 0L
    private var pausedUntil = 0L
    private val _version = MutableStateFlow(0)
    /** Bumps when a new ad arrives, so empty slots can retry. */
    val version: StateFlow<Int> = _version

    private var retryCtx: Context? = null
    private val retry = AdRetry(Handler(Looper.getMainLooper())) { retryCtx?.let { fill(it) } }

    /** Drops every native ad (ads were switched off). */
    fun clear() {
        retry.reset()
        (queue + slots.values).forEach { it.ad.destroy() }
        queue.clear(); slots.clear()
        _version.value++
    }

    /** Like [fill], but also restarts the retry schedule (app start, user came back). */
    fun refill(ctx: Context) { retry.reset(); pausedUntil = 0L; fill(ctx) }

    fun fill(ctx: Context) {
        val now = System.currentTimeMillis()
        if (loading && now - loadingSince < AdConfig.NATIVE_LOAD_TIMEOUT_MS) return
        // After a failure wait for the retry; otherwise every list row that scrolls by would send a new request
        if (now < pausedUntil) return
        if (!AdManager.ready.value || Premium.active) return
        val need = AdConfig.NATIVE_POOL_SIZE - queue.size
        if (need <= 0) return
        loading = true
        loadingSince = now
        retryCtx = ctx.applicationContext
        lateinit var loader: AdLoader
        loader = AdLoader.Builder(ctx.applicationContext, BuildConfig.ADMOB_NATIVE_ID)
            .forNativeAd { ad ->
                if (!AdSwitch.enabled) { ad.destroy(); if (!loader.isLoading) loading = false; return@forNativeAd }
                queue.addLast(Entry(ad, System.currentTimeMillis()))
                _version.value++
                retry.reset(); AdDiag.loaded(AdDiag.NATIVE)
                // Google may return fewer ads than requested, so ask the loader instead of counting
                if (!loader.isLoading) loading = false
            }
            .withAdListener(object : com.google.android.gms.ads.AdListener() {
                override fun onAdFailedToLoad(e: LoadAdError) {
                    loading = false
                    pausedUntil = System.currentTimeMillis() + AdConfig.NATIVE_PAUSE_AFTER_FAIL_MS
                    AdDiag.failed(AdDiag.NATIVE, e)
                    if (queue.isEmpty()) retry.failed()
                }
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
