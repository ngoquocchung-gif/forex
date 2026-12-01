package com.tradescope.app.engine

import java.util.Locale

/**
 * Hệ thống đa ngôn ngữ dùng chung cho engine và giao diện.
 * Bản dịch nằm trong assets/i18n/<code>.json (khóa → chuỗi, tham số {0}, {1}…).
 * Thêm ngôn ngữ mới: thêm 1 file JSON + 1 dòng trong [LANGS].
 */
object I18n {

    /** news = (hl, gl, ceid) của Google News cho ngôn ngữ đó. */
    data class Lang(val code: String, val native: String, val rtl: Boolean = false, val hl: String, val gl: String, val ceid: String) {
        val locale: Locale get() = Locale.forLanguageTag(code)
    }

    val LANGS = listOf(
        Lang("en", "English", hl = "en-US", gl = "US", ceid = "US:en"),
        Lang("es", "Español", hl = "es-419", gl = "MX", ceid = "MX:es-419"),
        Lang("pt", "Português", hl = "pt-BR", gl = "BR", ceid = "BR:pt-419"),
        Lang("fr", "Français", hl = "fr", gl = "FR", ceid = "FR:fr"),
        Lang("de", "Deutsch", hl = "de", gl = "DE", ceid = "DE:de"),
        Lang("it", "Italiano", hl = "it", gl = "IT", ceid = "IT:it"),
        Lang("pl", "Polski", hl = "pl", gl = "PL", ceid = "PL:pl"),
        Lang("ru", "Русский", hl = "ru", gl = "RU", ceid = "RU:ru"),
        Lang("tr", "Türkçe", hl = "tr", gl = "TR", ceid = "TR:tr"),
        Lang("ar", "العربية", rtl = true, hl = "ar", gl = "EG", ceid = "EG:ar"),
        Lang("hi", "हिन्दी", hl = "hi", gl = "IN", ceid = "IN:hi"),
        Lang("id", "Bahasa Indonesia", hl = "id", gl = "ID", ceid = "ID:id"),
        Lang("vi", "Tiếng Việt", hl = "vi", gl = "VN", ceid = "VN:vi"),
        Lang("th", "ไทย", hl = "th", gl = "TH", ceid = "TH:th"),
        Lang("ja", "日本語", hl = "ja", gl = "JP", ceid = "JP:ja"),
        Lang("ko", "한국어", hl = "ko", gl = "KR", ceid = "KR:ko"),
        Lang("zh-CN", "简体中文", hl = "zh-CN", gl = "CN", ceid = "CN:zh-Hans"),
        Lang("zh-TW", "繁體中文", hl = "zh-TW", gl = "TW", ceid = "TW:zh-Hant"),
    )

    @Volatile var lang: Lang = LANGS[0]
        private set
    @Volatile private var table: Map<String, String> = emptyMap()
    @Volatile private var fallback: Map<String, String> = emptyMap()

    val locale: Locale get() = lang.locale

    fun byCode(code: String): Lang? = LANGS.firstOrNull { it.code.equals(code, true) }

    /** Chọn ngôn ngữ hỗ trợ gần nhất với locale hệ thống. */
    fun resolve(sys: Locale): Lang {
        if (sys.language == "zh") {
            val trad = sys.script.equals("Hant", true) || sys.country in setOf("TW", "HK", "MO")
            return byCode(if (trad) "zh-TW" else "zh-CN")!!
        }
        val l = if (sys.language == "in") "id" else sys.language   // Java cũ dùng "in" cho tiếng Indonesia
        return LANGS.firstOrNull { it.code == l } ?: LANGS[0]
    }

    fun install(l: Lang, t: Map<String, String>, en: Map<String, String>) {
        lang = l; table = t; fallback = en
    }

    fun has(key: String) = table.containsKey(key) || fallback.containsKey(key)

    fun t(key: String, vararg a: Any?): String {
        val raw = table[key] ?: fallback[key] ?: key
        if (a.isEmpty()) return raw
        val sb = StringBuilder(raw.length + 16)
        var i = 0
        while (i < raw.length) {
            val c = raw[i]
            if (c == '{') {
                val end = raw.indexOf('}', i)
                val idx = if (end > i) raw.substring(i + 1, end).toIntOrNull() else null
                if (idx != null) {
                    sb.append(a.getOrNull(idx)?.toString() ?: "")
                    i = end + 1
                    continue
                }
            }
            sb.append(c); i++
        }
        return sb.toString()
    }
}

/** Dịch nhanh: t("key", tham số...). */
fun t(key: String, vararg a: Any?): String = I18n.t(key, *a)
