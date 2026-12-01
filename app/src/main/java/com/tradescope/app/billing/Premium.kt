package com.tradescope.app.billing

import android.app.Activity
import android.content.Context
import android.util.Log
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.tradescope.app.BuildConfig
import com.tradescope.app.Telemetry
import com.tradescope.app.TradeScopeApp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * "Remove ads" through Google Play Billing (library 8):
 *  - a monthly subscription  (product id = PREMIUM_SUB_ID in gradle.properties)
 *  - a one-time lifetime unlock (PREMIUM_LIFETIME_ID)
 * Premium = no banner / native / interstitial / app-open ads, and every rewarded unlock
 * (whole-market scan, unlimited tracking and price alerts) is permanently on.
 */
object Premium : PurchasesUpdatedListener {
    private const val TAG = "Premium"

    private val _active = MutableStateFlow(false)
    val activeFlow: StateFlow<Boolean> = _active
    val active: Boolean get() = _active.value

    data class Offer(val details: ProductDetails, val price: String, val offerToken: String?, val isSub: Boolean)
    private val _offers = MutableStateFlow<List<Offer>>(emptyList())
    val offers: StateFlow<List<Offer>> = _offers

    /** null = not connected yet, true/false = Play billing available on this device. */
    private val _available = MutableStateFlow<Boolean?>(null)
    val available: StateFlow<Boolean?> = _available

    private lateinit var app: TradeScopeApp
    private var client: BillingClient? = null

    fun init(application: TradeScopeApp) {
        app = application
        _active.value = app.store.premiumCached          // instant, before Play answers
        client = BillingClient.newBuilder(application)
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build()
        connect()
    }

    private fun connect() {
        val c = client ?: return
        if (c.isReady) { onReady(); return }
        c.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(r: BillingResult) {
                _available.value = r.responseCode == BillingClient.BillingResponseCode.OK
                if (r.responseCode == BillingClient.BillingResponseCode.OK) onReady()
                else Log.w(TAG, "Billing setup: ${r.debugMessage}")
            }
            override fun onBillingServiceDisconnected() {}
        })
    }

    private fun onReady() {
        queryProducts()
        restore(null)
    }

    private fun queryProducts() {
        val c = client ?: return
        val products = buildList {
            if (BuildConfig.PREMIUM_SUB_ID.isNotBlank()) add(
                QueryProductDetailsParams.Product.newBuilder().setProductId(BuildConfig.PREMIUM_SUB_ID)
                    .setProductType(BillingClient.ProductType.SUBS).build(),
            )
        }
        val inapp = buildList {
            if (BuildConfig.PREMIUM_LIFETIME_ID.isNotBlank()) add(
                QueryProductDetailsParams.Product.newBuilder().setProductId(BuildConfig.PREMIUM_LIFETIME_ID)
                    .setProductType(BillingClient.ProductType.INAPP).build(),
            )
        }
        val found = mutableListOf<Offer>()
        var pending = (if (products.isNotEmpty()) 1 else 0) + (if (inapp.isNotEmpty()) 1 else 0)
        fun done() { if (--pending <= 0) _offers.value = found.sortedBy { if (it.isSub) 0 else 1 } }
        for (list in listOf(products, inapp)) {
            if (list.isEmpty()) continue
            c.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build()) { r, result ->
                if (r.responseCode == BillingClient.BillingResponseCode.OK) {
                    for (pd in result.productDetailsList) {
                        if (pd.productType == BillingClient.ProductType.SUBS) {
                            val offer = pd.subscriptionOfferDetails?.firstOrNull() ?: continue
                            val phase = offer.pricingPhases.pricingPhaseList.lastOrNull() ?: continue
                            found += Offer(pd, phase.formattedPrice, offer.offerToken, true)
                        } else {
                            val one = pd.oneTimePurchaseOfferDetails ?: continue
                            found += Offer(pd, one.formattedPrice, null, false)
                        }
                    }
                } else Log.w(TAG, "Products: ${r.debugMessage}")
                done()
            }
        }
    }

    fun buy(activity: Activity, offer: Offer): Boolean {
        val c = client ?: return false
        if (!c.isReady) { connect(); return false }
        val p = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(offer.details)
        offer.offerToken?.let { p.setOfferToken(it) }
        val r = c.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(p.build())).build())
        Telemetry.event("premium_checkout", "product" to offer.details.productId)
        return r.responseCode == BillingClient.BillingResponseCode.OK
    }

    /** Re-check what the user owns. [onDone] gets true if a premium purchase was found. */
    fun restore(onDone: ((Boolean) -> Unit)?) {
        val c = client
        if (c == null || !c.isReady) { connect(); onDone?.invoke(active); return }
        val owned = mutableListOf<Purchase>()
        var okCount = 0
        var pending = 2
        fun finish() {
            if (--pending > 0) return
            val ids = setOf(BuildConfig.PREMIUM_SUB_ID, BuildConfig.PREMIUM_LIFETIME_ID)
            val mine = owned.filter { p -> p.purchaseState == Purchase.PurchaseState.PURCHASED && p.products.any { it in ids } }
            mine.forEach { acknowledge(it) }
            // Only trust a "not owned" answer when both queries succeeded (no network = keep cached state)
            if (mine.isNotEmpty() || okCount == 2) setActive(mine.isNotEmpty())
            onDone?.invoke(active)
        }
        for (type in listOf(BillingClient.ProductType.SUBS, BillingClient.ProductType.INAPP)) {
            c.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(type).build()) { r, list ->
                if (r.responseCode == BillingClient.BillingResponseCode.OK) { owned += list; okCount++ }
                finish()
            }
        }
    }

    override fun onPurchasesUpdated(r: BillingResult, purchases: MutableList<Purchase>?) {
        if (r.responseCode != BillingClient.BillingResponseCode.OK || purchases == null) return
        val ids = setOf(BuildConfig.PREMIUM_SUB_ID, BuildConfig.PREMIUM_LIFETIME_ID)
        for (p in purchases) {
            if (p.purchaseState != Purchase.PurchaseState.PURCHASED || p.products.none { it in ids }) continue
            acknowledge(p)
            setActive(true)
            Telemetry.event("premium_purchase", "product" to p.products.firstOrNull())
        }
    }

    private fun acknowledge(p: Purchase) {
        if (p.isAcknowledged) return
        client?.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.purchaseToken).build()) { r ->
            if (r.responseCode != BillingClient.BillingResponseCode.OK) Log.w(TAG, "Acknowledge: ${r.debugMessage}")
        }
    }

    private fun setActive(on: Boolean) {
        _active.value = on
        if (::app.isInitialized) app.store.premiumCached = on
        Telemetry.userProperty("premium", on.toString())
    }

    /** Play Store page where the user manages / cancels the subscription. */
    fun manageUrl(ctx: Context): String =
        "https://play.google.com/store/account/subscriptions?sku=${BuildConfig.PREMIUM_SUB_ID}&package=${ctx.packageName}"
}
