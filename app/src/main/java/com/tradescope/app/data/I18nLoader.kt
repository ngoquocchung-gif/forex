package com.tradescope.app.data

import com.tradescope.app.engine.I18n
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.util.Locale

/** Nạp bản dịch từ file JSON (assets/i18n/<code>.json). */
object I18nLoader {
    private val json = Json { isLenient = true }

    fun parse(text: String): Map<String, String> {
        val o = json.parseToJsonElement(text) as? JsonObject ?: return emptyMap()
        return o.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.takeIf { it !is JsonNull }?.let { k to it.content } }.toMap()
    }

    /**
     * @param code mã ngôn ngữ người dùng chọn; rỗng = theo hệ thống.
     * @param system locale hệ thống/ứng dụng hiện tại.
     * @param read đọc nội dung file theo mã ngôn ngữ (null nếu không có).
     */
    fun apply(code: String, system: Locale, read: (String) -> String?): I18n.Lang {
        val lang = (if (code.isBlank()) null else I18n.byCode(code)) ?: I18n.resolve(system)
        val en = runCatching { parse(read("en") ?: "{}") }.getOrDefault(emptyMap())
        val tbl = if (lang.code == "en") en else runCatching { parse(read(lang.code) ?: "{}") }.getOrDefault(emptyMap())
        I18n.install(lang, tbl, en)
        return lang
    }
}
