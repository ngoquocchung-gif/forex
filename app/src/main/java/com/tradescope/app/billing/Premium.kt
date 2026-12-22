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
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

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

    /** true while the price list is being fetched from Play. */
    private val _loading = MutableStateFlow(false)
    val loading: StateFlow<Boolean> = _loading

    /** Counts checkouts that Play ended with an error (not a user cancel), so the card can say so. */
    private val _failures = MutableStateFlow(0)
    val failures: StateFlow<Int> = _failures

    // Last answers from Play, shown in the hidden diagnostics dialog
    @Volatile private var setupNote = "chưa kết nối"
    @Volatile private var purchaseNote = "chưa mua lần nào"
    private val productNotes = ConcurrentHashMap<String, String>()

    private lateinit var app: TradeScopeApp
    private var client: BillingClient? = null
    private val connecting = AtomicBoolean(false)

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
        if (!connecting.compareAndSet(false, true)) return   // a second startConnection would report a false error
        c.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(r: BillingResult) {
                connecting.set(false)
                setupNote = note(r)
                _available.value = r.responseCode == BillingClient.BillingResponseCode.OK
                if (r.responseCode == BillingClient.BillingResponseCode.OK) onReady()
                else Log.w(TAG, "Billing setup: ${r.debugMessage}")
            }
            override fun onBillingServiceDisconnected() { connecting.set(false) }
        })
    }

    /**
     * Fetches the price list again if it is still empty. Called whenever the "Remove ads" card is on screen:
     * the first try at app start can fail (no network, Play not ready, products just created in Play Console).
     */
    fun refresh() {
        val c = client ?: return
        if (_offers.value.isNotEmpty() || _loading.value) return
        if (c.isReady) queryProducts() else connect()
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
        val lists = listOf(products, inapp).filter { it.isNotEmpty() }
        if (lists.isEmpty() || !_loading.compareAndSet(false, true)) return
        // Play answers on a background thread, possibly both queries at once
        val found = Collections.synchronizedList(mutableListOf<Offer>())
        val pending = AtomicInteger(lists.size)
        for (list in lists) {
            c.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build()) { r, result ->
                if (r.responseCode == BillingClient.BillingResponseCode.OK) {
                    result.productDetailsList.forEach { pd ->
                        val offer = toOffer(pd)
                        productNotes[pd.productId] = if (offer != null) "OK, giá ${offer.price}" else "có trên Play nhưng không có giá"
                        if (offer != null) found += offer
                    }
                    result.unfetchedProductList.forEach { u ->
                        Log.w(TAG, "Product ${u.productId} not fetched: status=${u.statusCode}")
                        productNotes[u.productId] = "KHÔNG LẤY ĐƯỢC, mã ${u.statusCode}: " + unfetchedHint(u.statusCode)
                    }
                } else {
                    Log.w(TAG, "Products: ${r.responseCode} ${r.debugMessage}")
                    productNotes["truy vấn"] = note(r)
                }
                if (pending.decrementAndGet() == 0) {
                    if (found.isNotEmpty()) _offers.value = found.sortedBy { if (it.isSub) 0 else 1 }
                    _loading.value = false
                }
            }
        }
    }

    private fun toOffer(pd: ProductDetails): Offer? {
        if (pd.productType == BillingClient.ProductType.SUBS) {
            val offer = pd.subscriptionOfferDetails?.firstOrNull() ?: return null
            val phase = offer.pricingPhases.pricingPhaseList.lastOrNull() ?: return null
            return Offer(pd, phase.formattedPrice, offer.offerToken, true)
        }
        val one = pd.oneTimePurchaseOfferDetails ?: return null
        return Offer(pd, one.formattedPrice, null, false)
    }

    fun buy(activity: Activity, offer: Offer): Boolean {
        val c = client ?: return false
        if (!c.isReady) { connect(); return false }
        val p = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(offer.details)
        offer.offerToken?.let { p.setOfferToken(it) }
        val r = c.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(p.build())).build())
        purchaseNote = "mở cửa sổ mua ${offer.details.productId}: ${note(r)}"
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
        purchaseNote = note(r)
        when (r.responseCode) {
            BillingClient.BillingResponseCode.OK, BillingClient.BillingResponseCode.USER_CANCELED -> {}
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> restore(null)
            else -> { Log.w(TAG, "Purchase: ${r.responseCode} ${r.debugMessage}"); _failures.value += 1 }
        }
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

    private fun note(r: BillingResult): String =
        if (r.responseCode == BillingClient.BillingResponseCode.OK) "OK"
        else "LỖI ${r.responseCode} ${r.debugMessage} → " + when (r.responseCode) {
            BillingClient.BillingResponseCode.USER_CANCELED -> "người dùng hủy"
            BillingClient.BillingResponseCode.BILLING_UNAVAILABLE ->
                "chưa đăng nhập Google Play, Play quá cũ, hoặc quốc gia không hỗ trợ thanh toán"
            BillingClient.BillingResponseCode.ITEM_UNAVAILABLE -> "tài khoản này chưa được mua gói, hoặc gói chưa kích hoạt"
            BillingClient.BillingResponseCode.DEVELOPER_ERROR -> "sai mã gói, hoặc app không phải bản cài từ Google Play"
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> "tài khoản này đã mua rồi"
            else -> "lỗi mạng hoặc phía Google Play, thử lại sau"
        }

    private fun unfetchedHint(status: Int): String = when (status) {
        3 -> "không tìm thấy. Kiểm tra: app cài từ link thử nghiệm, tài khoản có trong danh sách thử, gói vừa tạo thì đợi vài giờ."
        4 -> "gói chưa có giá đang hoạt động cho tài khoản hoặc quốc gia này."
        else -> "lỗi phía Google Play hoặc sai định dạng mã."
    }

    /** Text for the hidden diagnostics dialog (Profile → tap the version line 7 times). */
    fun report(ctx: Context): String = buildString {
        val installer = runCatching {
            @Suppress("DEPRECATION") ctx.packageManager.getInstallerPackageName(ctx.packageName)
        }.getOrNull()
        appendLine("Mua Premium")
        appendLine("Nguồn cài app: " + if (installer == "com.android.vending") "Google Play" else "KHÔNG phải Google Play (${installer ?: "cài từ file"}) → có thể không mua được")
        appendLine("Kết nối Google Play: $setupNote")
        for (id in listOf(BuildConfig.PREMIUM_SUB_ID, BuildConfig.PREMIUM_LIFETIME_ID)) appendLine("• $id: ${productNotes[id] ?: "chưa có kết quả"}")
        productNotes["truy vấn"]?.let { appendLine("Lỗi truy vấn gần nhất: $it") }
        appendLine("Lần mua gần nhất: $purchaseNote")
    }.trimEnd()

    /** Play Store page where the user manages / cancels the subscription. */
    fun manageUrl(ctx: Context): String =
        "https://play.google.com/store/account/subscriptions?sku=${BuildConfig.PREMIUM_SUB_ID}&package=${ctx.packageName}"
}
