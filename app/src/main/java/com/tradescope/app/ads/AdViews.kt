package com.tradescope.app.ads

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.nativead.MediaView
import com.google.android.gms.ads.nativead.NativeAd
import com.google.android.gms.ads.nativead.NativeAdView
import com.tradescope.app.BuildConfig
import com.tradescope.app.billing.Premium
import com.tradescope.app.engine.t
import com.tradescope.app.ui.theme.Ts

/**
 * Adaptive anchored banner. Stays hidden (0 height) until an ad is actually loaded,
 * so the layout never shows an empty gap. If there is no ad yet, it tries again a few times
 * while the screen is open; a failed refresh keeps the banner that is already showing.
 * [collapsible] = request a collapsible banner (higher eCPM); used on the analysis screen.
 */
@Composable
fun BannerAd(modifier: Modifier = Modifier, collapsible: Boolean = false) {
    val ready by AdManager.ready.collectAsState()
    val premium by Premium.activeFlow.collectAsState()
    if (!ready || premium) return
    val ctx = LocalContext.current
    val width = LocalConfiguration.current.screenWidthDp
    AndroidView(
        modifier = modifier.fillMaxWidth(),
        factory = {
            AdView(ctx).apply {
                visibility = View.GONE
                setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(ctx, width))
                adUnitId = if (collapsible) BuildConfig.ADMOB_COLLAPSIBLE_ID else BuildConfig.ADMOB_BANNER_ID
                val format = if (collapsible) AdDiag.COLLAPSIBLE else AdDiag.BANNER
                var loadedOnce = false
                var attempt = 0
                val retry = object : Runnable {
                    override fun run() {
                        if (AdManager.inForeground) loadAd(AdManager.bannerRequest(collapsible))
                        else postDelayed(this, 30_000)
                    }
                }
                tag = retry
                adListener = object : AdListener() {
                    override fun onAdLoaded() { loadedOnce = true; attempt = 0; visibility = View.VISIBLE; AdDiag.loaded(format) }
                    override fun onAdFailedToLoad(e: LoadAdError) {
                        AdDiag.failed(format, e)
                        if (loadedOnce) return
                        visibility = View.GONE
                        AdConfig.retryDelay(attempt)?.let { attempt++; postDelayed(retry, it) }
                    }
                    override fun onAdClicked() { AdManager.onAdClicked() }
                }
                loadAd(AdManager.bannerRequest(collapsible))
            }
        },
        onRelease = { v -> (v.tag as? Runnable)?.let { v.removeCallbacks(it) }; v.destroy() },
    )
}

/**
 * Native ad styled like the app's own cards, with a clear "Ad" badge (required by AdMob policy).
 * [slot] identifies the position so the same ad is kept while the user scrolls.
 * [media] = show the large image/video (higher revenue); use where there is room.
 */
@Composable
fun NativeAdCard(slot: String, modifier: Modifier = Modifier, media: Boolean = false) {
    val ready by AdManager.ready.collectAsState()
    val version by NativePool.version.collectAsState()
    val premium by Premium.activeFlow.collectAsState()
    if (!ready || premium) return
    val ctx = LocalContext.current
    val ad = remember(slot, version) { NativePool.forSlot(ctx, slot) } ?: return
    val colors = NativeColors(
        surface = MaterialTheme.colorScheme.surfaceContainer.toArgb(),
        stroke = Ts.c.stroke.toArgb(),
        text = MaterialTheme.colorScheme.onSurface.toArgb(),
        muted = Ts.c.muted.toArgb(),
        brand = MaterialTheme.colorScheme.primary.toArgb(),
        onBrand = MaterialTheme.colorScheme.onPrimary.toArgb(),
        badge = Ts.c.wait.toArgb(),
    )
    val label = t("ad_label")
    AndroidView(
        modifier = modifier.fillMaxWidth(),
        factory = { NativeCardView(it, media, colors, label) },
        update = { it.bind(ad) },
    )
}

private data class NativeColors(val surface: Int, val stroke: Int, val text: Int, val muted: Int, val brand: Int, val onBrand: Int, val badge: Int)

private class NativeCardView(ctx: Context, withMedia: Boolean, c: NativeColors, adLabel: String) : FrameLayout(ctx) {
    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
    private fun rounded(color: Int, r: Int, stroke: Int? = null) = GradientDrawable().apply {
        setColor(color); cornerRadius = dp(r).toFloat(); stroke?.let { setStroke(dp(1), it) }
    }

    private val adView = NativeAdView(ctx)
    private val icon = ImageView(ctx).apply { scaleType = ImageView.ScaleType.CENTER_CROP; clipToOutline = true; background = rounded(c.stroke, 10) }
    private val headline = TextView(ctx).apply {
        setTextColor(c.text); setTypeface(typeface, Typeface.BOLD); textSize = 15f; maxLines = 1; ellipsize = TextUtils.TruncateAt.END
    }
    private val badge = TextView(ctx).apply {
        text = adLabel; textSize = 10f; setTypeface(typeface, Typeface.BOLD); setTextColor(0xFF1A1A1A.toInt())
        background = rounded(c.badge, 4); setPadding(dp(5), dp(1), dp(5), dp(1))
    }
    private val advertiser = TextView(ctx).apply { setTextColor(c.muted); textSize = 12f; maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
    private val body = TextView(ctx).apply { setTextColor(c.muted); textSize = 13f; maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
    private val media: MediaView? = if (withMedia) MediaView(ctx) else null
    private val cta = Button(ctx).apply {
        isAllCaps = false; textSize = 14f; setTextColor(c.onBrand); background = rounded(c.brand, 12)
        minHeight = dp(40); minimumHeight = dp(40); stateListAnimator = null
        setPadding(dp(12), dp(8), dp(12), dp(8)); maxLines = 1
    }

    init {
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            background = rounded(c.surface, 16, c.stroke)
            setPadding(dp(14), dp(12), dp(14), dp(12))
        }
        val top = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        top.addView(icon, LinearLayout.LayoutParams(dp(40), dp(40)).apply { marginEnd = dp(10) })
        val texts = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        texts.addView(headline, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        val sub = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        sub.addView(badge)
        sub.addView(advertiser, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginStart = dp(6) })
        texts.addView(sub, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(2) })
        top.addView(texts, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginEnd = dp(20) })
        root.addView(top)
        root.addView(body, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) })
        media?.let { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, dp(170)).apply { topMargin = dp(10) }) }
        root.addView(cta, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(10) })
        adView.addView(root, LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        addView(adView, LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        adView.headlineView = headline
        adView.bodyView = body
        adView.iconView = icon
        adView.advertiserView = advertiser
        adView.callToActionView = cta
        media?.let { adView.mediaView = it }
    }

    private var bound: NativeAd? = null

    fun bind(ad: NativeAd) {
        if (bound === ad) return
        bound = ad
        headline.text = ad.headline
        body.text = ad.body ?: ""
        body.visibility = if (ad.body.isNullOrBlank()) View.GONE else View.VISIBLE
        advertiser.text = ad.advertiser ?: ad.store ?: ""
        val ic = ad.icon?.drawable
        icon.setImageDrawable(ic)
        icon.visibility = if (ic == null) View.GONE else View.VISIBLE
        cta.text = ad.callToAction ?: ""
        cta.visibility = if (ad.callToAction.isNullOrBlank()) View.GONE else View.VISIBLE
        media?.let { mv ->
            val mc = ad.mediaContent
            if (mc != null) { mv.mediaContent = mc; mv.visibility = View.VISIBLE } else mv.visibility = View.GONE
        }
        adView.setNativeAd(ad)
    }
}

