package top.musnow.piano

import android.webkit.WebResourceResponse
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL

// WebView calls this on its resource thread. Remote data is always returned as plain text.
internal object ScoreDownload {
    private const val MAX_BYTES = 16_000_000

    private fun response(code: Int, bytes: ByteArray = byteArrayOf()) = WebResourceResponse(
        "text/plain", "UTF-8", code, if (code == 200) "OK" else "Download failed",
        mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"),
        bytes.inputStream()
    )

    fun fetch(address: String?): WebResourceResponse {
        if (address.isNullOrBlank()) return response(400)
        try {
            var url = URL(address)
            repeat(6) {
                if (url.protocol !in listOf("https", "http") || url.host.isBlank() || url.userInfo != null) {
                    return response(400)
                }
                val connection = url.openConnection() as HttpURLConnection
                try {
                    connection.instanceFollowRedirects = false
                    connection.useCaches = false
                    connection.connectTimeout = 10000
                    connection.readTimeout = 15000
                    val status = connection.responseCode
                    if (status in listOf(301, 302, 303, 307, 308)) {
                        val location = connection.getHeaderField("Location") ?: return response(502)
                        url = URL(url, location)
                        return@repeat
                    }
                    if (status !in 200..299) return response(if (status in 400..599) status else 502)
                    if (connection.contentLengthLong > MAX_BYTES) return response(413)
                    val bytes = ByteArrayOutputStream()
                    connection.inputStream.use { input ->
                        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            if (bytes.size() + count > MAX_BYTES) return response(413)
                            bytes.write(buffer, 0, count)
                        }
                    }
                    return response(200, bytes.toByteArray())
                } finally {
                    connection.disconnect()
                }
            }
            return response(502)
        } catch (_: SocketTimeoutException) {
            return response(504)
        } catch (_: IOException) {
            return response(502)
        } catch (_: IllegalArgumentException) {
            return response(400)
        }
    }
}
