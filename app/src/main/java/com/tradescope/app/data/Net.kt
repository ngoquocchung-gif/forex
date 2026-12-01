package com.tradescope.app.data

import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.zip.GZIPInputStream

class HttpException(val code: Int, msg: String) : Exception(msg)

/** HTTP GET đơn giản (không cần thư viện ngoài, không cần API key). */
object Net {
    const val UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36"

    /** Host lỗi liên tiếp → tạm bỏ qua một lúc để app không bị treo. */
    private val failures = HashMap<String, Pair<Int, Long>>()

    fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    @Throws(Exception::class)
    fun get(url: String, timeoutMs: Int = 15000, headers: Map<String, String> = emptyMap()): String {
        val host = URL(url).host
        synchronized(failures) {
            val f = failures[host]
            if (f != null && f.first >= 3 && System.currentTimeMillis() - f.second < 60_000) {
                throw Exception("Skipping $host after repeated failures")
            }
        }
        var conn: HttpURLConnection? = null
        try {
            conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.instanceFollowRedirects = true
            conn.setRequestProperty("User-Agent", UA)
            conn.setRequestProperty("Accept", "*/*")
            conn.setRequestProperty("Accept-Encoding", "gzip")
            conn.setRequestProperty("Accept-Language", "${com.tradescope.app.engine.I18n.lang.code},en;q=0.8")
            headers.forEach { (k, v) -> conn.setRequestProperty(k, v) }
            val code = conn.responseCode
            if (code !in 200..299) throw HttpException(code, "HTTP $code – $host")
            val raw = conn.inputStream
            val stream = if ("gzip".equals(conn.contentEncoding, true)) GZIPInputStream(raw) else raw
            val bos = ByteArrayOutputStream()
            stream.use { it.copyTo(bos) }
            synchronized(failures) { failures.remove(host) }
            return bos.toString("UTF-8")
        } catch (e: Exception) {
            // chỉ tính lỗi mạng / quá tải; 404 của một mã sai không làm chặn cả host
            val transient = e !is HttpException || e.code == 429 || e.code >= 500
            if (transient) synchronized(failures) {
                val f = failures[host]
                failures[host] = ((f?.first ?: 0) + 1) to System.currentTimeMillis()
            }
            throw e
        } finally {
            conn?.disconnect()
        }
    }
}
