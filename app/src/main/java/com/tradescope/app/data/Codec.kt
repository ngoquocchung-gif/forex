package com.tradescope.app.data

import com.tradescope.app.engine.Asset
import com.tradescope.app.engine.AssetType
import com.tradescope.app.engine.JournalEntry
import com.tradescope.app.engine.TrackedPlan
import com.tradescope.app.engine.TrackedSignal
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/** Chuyển đổi đối tượng ↔ JSON để lưu trên máy (không cần plugin serialization). */
object Codec {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    private fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content
    private fun JsonObject.d(k: String) = (this[k] as? JsonPrimitive)?.doubleOrNull
    private fun JsonObject.l(k: String) = (this[k] as? JsonPrimitive)?.longOrNull
    private fun JsonObject.b(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull ?: false

    // ---------------- Asset
    fun asset(a: Asset): JsonObject = buildJsonObject {
        put("symbol", a.symbol); put("name", a.name); put("desc", a.desc); put("type", a.type.name)
        put("ccy", a.currencies.joinToString(",")); put("news", a.newsQuery)
        a.volumeProxy?.let { put("vp", it) }; put("vpi", a.volumeProxyInverse)
        a.decimals?.let { put("dec", it) }; a.exchangeTz?.let { put("tz", it) }
    }

    fun asset(o: JsonObject): Asset? {
        val sym = o.s("symbol") ?: return null
        return Asset(
            sym, o.s("name") ?: sym, o.s("desc") ?: "",
            runCatching { AssetType.valueOf(o.s("type") ?: "OTHER") }.getOrDefault(AssetType.OTHER),
            (o.s("ccy") ?: "USD").split(",").filter { it.isNotBlank() }, o.s("news") ?: sym,
            o.s("vp"), o.b("vpi"), o.l("dec")?.toInt(), o.s("tz"),
        )
    }

    fun assets(list: List<Asset>): String = JsonArray(list.map { asset(it) }).toString()
    fun assets(text: String?): List<Asset> = runCatching {
        (json.parseToJsonElement(text ?: return emptyList()) as JsonArray).mapNotNull { asset(it as JsonObject) }
    }.getOrDefault(emptyList())

    // ---------------- Journal
    fun entry(e: JournalEntry): JsonObject = buildJsonObject {
        put("id", e.id); put("symbol", e.symbol); put("name", e.name); put("t", e.t); put("price", e.price)
        put("score", e.score); put("verdict", e.verdict); put("dir", e.dir); put("entry", e.entry); put("sl", e.sl)
        put("tp1", e.tp1); put("tp2", e.tp2); put("status", e.status)
        e.r?.let { put("r", it) }; e.fillT?.let { put("fillT", it) }; e.exitT?.let { put("exitT", it) }
        e.p1d?.let { put("p1d", it) }; put("done", e.done)
    }

    fun entry(o: JsonObject): JournalEntry? = runCatching {
        JournalEntry(
            o.l("id")!!, o.s("symbol")!!, o.s("name") ?: "", o.l("t")!!, o.d("price") ?: 0.0, o.d("score") ?: 0.0,
            o.s("verdict") ?: "WAIT", o.l("dir")?.toInt() ?: 0, o.d("entry") ?: 0.0, o.d("sl") ?: 0.0,
            o.d("tp1") ?: 0.0, o.d("tp2") ?: 0.0, o.s("status") ?: "pending", o.d("r"), o.l("fillT"), o.l("exitT"),
            o.d("p1d"), o.b("done"),
        )
    }.getOrNull()

    fun journal(list: List<JournalEntry>): String = JsonArray(list.map { entry(it) }).toString()
    fun journal(text: String?): MutableList<JournalEntry> = runCatching {
        (json.parseToJsonElement(text ?: return mutableListOf()) as JsonArray).mapNotNull { entry(it as JsonObject) }.toMutableList()
    }.getOrDefault(mutableListOf())

    // ---------------- Tracked signals
    private fun plan(p: TrackedPlan): JsonObject = buildJsonObject {
        put("dir", p.dir); put("lo", p.zoneLo); put("hi", p.zoneHi); put("sl", p.sl); put("tp1", p.tp1); put("tp2", p.tp2)
        p.touchT?.let { put("touch", it) }; p.confT?.let { put("confT", it) }; p.confPrice?.let { put("confP", it) }
        put("dead", p.dead); put("done", p.done)
    }

    private fun plan(o: JsonObject): TrackedPlan = TrackedPlan(
        o.l("dir")?.toInt() ?: 1, o.d("lo") ?: 0.0, o.d("hi") ?: 0.0, o.d("sl") ?: 0.0, o.d("tp1") ?: 0.0, o.d("tp2") ?: 0.0,
        o.l("touch"), o.l("confT"), o.d("confP"), o.b("dead"), o.b("done"),
    )

    fun signal(s: TrackedSignal): JsonObject = buildJsonObject {
        put("symbol", s.symbol); put("name", s.name); put("t", s.reportT); put("verdict", s.verdict)
        put("plans", buildJsonArray { s.plans.forEach { add(plan(it)) } })
        put("bt", s.bullTrigger); put("st", s.bearTrigger)
        s.bullTarget?.let { put("bT", it) }; s.bearTarget?.let { put("sT", it) }
        put("bf", s.bullFired); put("sf", s.bearFired)
    }

    fun signal(o: JsonObject): TrackedSignal? = runCatching {
        TrackedSignal(
            o.s("symbol")!!, o.s("name") ?: "", o.l("t")!!, o.s("verdict") ?: "WAIT",
            ((o["plans"] as? JsonArray) ?: JsonArray(emptyList())).map { plan(it as JsonObject) }.toMutableList(),
            o.d("bt") ?: 0.0, o.d("st") ?: 0.0, o.d("bT"), o.d("sT"), o.b("bf"), o.b("sf"),
        )
    }.getOrNull()

    fun signals(list: Collection<TrackedSignal>): String = JsonArray(list.map { signal(it) }).toString()
    fun signals(text: String?): MutableList<TrackedSignal> = runCatching {
        (json.parseToJsonElement(text ?: return mutableListOf()) as JsonArray).mapNotNull { signal(it as JsonObject) }.toMutableList()
    }.getOrDefault(mutableListOf())

    fun parse(text: String): JsonElement = json.parseToJsonElement(text)
}
