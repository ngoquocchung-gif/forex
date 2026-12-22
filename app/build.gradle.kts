import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

fun prop(name: String): String = (project.findProperty(name) as String?) ?: ""

// Firebase (Analytics + Crashlytics + Remote Config) is switched on only when app/google-services.json exists (see README)
val hasFirebase = file("google-services.json").exists()
if (hasFirebase) {
    // Bản Debug có mã gói riêng, nên file này phải chứa cả hai app; thiếu thì bước processDebugGoogleServices sẽ báo lỗi
    if ("\"com.tradescope.app.debug\"" !in file("google-services.json").readText())
        logger.error("google-services.json thiếu app com.tradescope.app.debug: thêm app này trong Firebase rồi tải lại file (xem README mục 9)")
    apply(plugin = "com.google.gms.google-services")
    apply(plugin = "com.google.firebase.crashlytics")
}

// Ký bản release: tạo file keystore.properties ở thư mục gốc (xem README)
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.tradescope.app"
    compileSdk = 36

    defaultConfig {
        // App tên Aupip, nhưng GIỮ mã gói cũ: đổi mã này thì Google Play coi là app khác, mất cập nhật và các gói Premium
        applicationId = "com.tradescope.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 4
        versionName = "1.0.3"
        manifestPlaceholders["admobAppId"] = prop("ADMOB_APP_ID")
        buildConfigField("String", "ADMOB_BANNER_ID", "\"${prop("ADMOB_BANNER_ID")}\"")
        buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"${prop("ADMOB_INTERSTITIAL_ID")}\"")
        buildConfigField("String", "ADMOB_REWARDED_ID", "\"${prop("ADMOB_REWARDED_ID")}\"")
        buildConfigField("String", "ADMOB_APP_OPEN_ID", "\"${prop("ADMOB_APP_OPEN_ID")}\"")
        buildConfigField("String", "ADMOB_NATIVE_ID", "\"${prop("ADMOB_NATIVE_ID")}\"")
        buildConfigField("String", "ADMOB_COLLAPSIBLE_ID", "\"${prop("ADMOB_COLLAPSIBLE_ID")}\"")
        buildConfigField("String", "PRIVACY_POLICY_URL", "\"${prop("PRIVACY_POLICY_URL")}\"")
        buildConfigField("String", "PREMIUM_SUB_ID", "\"${prop("PREMIUM_SUB_ID")}\"")
        buildConfigField("String", "PREMIUM_LIFETIME_ID", "\"${prop("PREMIUM_LIFETIME_ID")}\"")
    }

    signingConfigs {
        if (keystoreProps.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystoreProps.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            // Debug builds always use Google's TEST ad units, so testing never clicks your real ads
            manifestPlaceholders["admobAppId"] = "ca-app-pub-3940256099942544~3347511713"
            buildConfigField("String", "ADMOB_BANNER_ID", "\"ca-app-pub-3940256099942544/9214589741\"")
            buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"ca-app-pub-3940256099942544/1033173712\"")
            buildConfigField("String", "ADMOB_REWARDED_ID", "\"ca-app-pub-3940256099942544/5224354917\"")
            buildConfigField("String", "ADMOB_APP_OPEN_ID", "\"ca-app-pub-3940256099942544/9257395921\"")
            buildConfigField("String", "ADMOB_NATIVE_ID", "\"ca-app-pub-3940256099942544/2247696110\"")
            buildConfigField("String", "ADMOB_COLLAPSIBLE_ID", "\"ca-app-pub-3940256099942544/2014213617\"")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.browser)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.play.services.ads)
    implementation(libs.user.messaging.platform)
    implementation(libs.billing)
    implementation(libs.okhttp)
    // Ads/UMP pull an old Fragment; ≥ 1.3 is required for registerForActivityResult (release lint)
    implementation(libs.androidx.fragment)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.analytics)
    implementation(libs.firebase.crashlytics)
    implementation(libs.firebase.config)

    // AdMob mediation adapters – turned on with MEDIATION_ADAPTERS in gradle.properties
    // (only after the matching ad network is set up in AdMob → Mediation; see README)
    val adapters = mapOf(
        "meta" to "com.google.ads.mediation:facebook:6.18.0.0",
        "applovin" to "com.google.ads.mediation:applovin:13.0.1.0",
        "unity" to "com.google.ads.mediation:unity:4.12.5.0",
        "liftoff" to "com.google.ads.mediation:vungle:7.4.2.0",
        "ironsource" to "com.google.ads.mediation:ironsource:8.5.0.0",
    )
    prop("MEDIATION_ADAPTERS").split(",").map { it.trim().lowercase() }.filter { it.isNotEmpty() }.forEach { name ->
        adapters[name]?.let { implementation(it) } ?: logger.warn("Unknown mediation adapter: $name")
    }
    debugImplementation(libs.androidx.ui.tooling)
}
