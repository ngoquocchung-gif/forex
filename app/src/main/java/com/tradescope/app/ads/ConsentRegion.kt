package com.tradescope.app.ads

import android.content.Context
import android.telephony.TelephonyManager
import java.util.Locale
import java.util.TimeZone

/**
 * Best guess of whether the user is in a place where ads need a consent form first (EEA, UK, Switzerland).
 * Used only when Google's consent server gives no answer. Needs no permission and stores nothing.
 */
internal object ConsentRegion {
    private val COUNTRIES = setOf(
        // EU
        "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
        "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
        // EEA, UK and Switzerland, plus their territories that have their own country code
        "IS", "LI", "NO", "GB", "CH", "AX", "GP", "MQ", "GF", "RE", "YT", "MF", "GI", "GG", "JE", "IM",
    )
    private val ZONES = setOf(
        "Atlantic/Canary", "Atlantic/Madeira", "Atlantic/Azores", "Atlantic/Reykjavik", "Atlantic/Faroe",
        "Arctic/Longyearbyen", "Africa/Ceuta", "Asia/Nicosia", "Asia/Famagusta",
    )

    fun formRequired(ctx: Context): Boolean {
        val tm = runCatching { ctx.getSystemService(TelephonyManager::class.java) }.getOrNull()
        return formRequired(
            network = runCatching { tm?.networkCountryIso }.getOrNull(),
            sim = runCatching { tm?.simCountryIso }.getOrNull(),
            locale = Locale.getDefault().country,
            zone = TimeZone.getDefault().id,
        )
    }

    /** The mobile network and SIM decide; without them (tablet on Wi-Fi) the time zone and the phone's region do. */
    fun formRequired(network: String?, sim: String?, locale: String?, zone: String?): Boolean {
        val known = listOf(network, sim).filterNot { it.isNullOrBlank() }.map { it!!.uppercase(Locale.ROOT) }
        if (known.isNotEmpty()) return known.any { it in COUNTRIES }
        return locale.orEmpty().uppercase(Locale.ROOT) in COUNTRIES || zone.orEmpty().startsWith("Europe/") || zone in ZONES
    }
}
