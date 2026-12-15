package com.korydorfx.aeremote

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class ApiException(message: String) : Exception(message)

/** Talks to the AE Remote panel running inside After Effects on the Mac. */
class Api(private val s: Settings) {

    private val base: String get() = "http://${s.host.trim()}:${s.port}"

    suspend fun get(path: String): JSONObject = withContext(Dispatchers.IO) { request("GET", path, null, null, null) }

    suspend fun post(path: String, body: JSONObject = JSONObject()): JSONObject = withContext(Dispatchers.IO) {
        request("POST", path, body.toString().toByteArray(Charsets.UTF_8), "application/json; charset=utf-8", null)
    }

    /** Uploads a script PDF and returns the new job. */
    suspend fun uploadPdf(fileName: String, bytes: ByteArray): JSONObject = withContext(Dispatchers.IO) {
        request("POST", "/jobs", bytes, "application/pdf", URLEncoder.encode(fileName, "UTF-8").replace("+", "%20"))
            .getJSONObject("job")
    }

    suspend fun image(path: String): Bitmap? = withContext(Dispatchers.IO) {
        val conn = open("GET", path, 30_000)
        try {
            if (conn.responseCode !in 200..299) return@withContext null
            val bytes = conn.inputStream.use { it.readBytes() }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (e: IOException) {
            null
        } finally {
            conn.disconnect()
        }
    }

    private fun open(method: String, path: String, readTimeout: Int): HttpURLConnection {
        if (s.host.isBlank()) throw ApiException("Add your Mac's address in Settings first")
        val conn = URL(base + path).openConnection() as HttpURLConnection
        conn.connectTimeout = 8_000
        conn.readTimeout = readTimeout
        conn.requestMethod = method
        conn.setRequestProperty("X-Token", s.token.trim())
        return conn
    }

    private fun request(method: String, path: String, body: ByteArray?, type: String?, fileName: String?): JSONObject {
        val conn = open(method, path, 120_000)
        try {
            if (fileName != null) conn.setRequestProperty("X-Filename", fileName)
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", type ?: "application/octet-stream")
                conn.setFixedLengthStreamingMode(body.size)
                conn.outputStream.use { it.write(body) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val text = stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val json = try { JSONObject(text) } catch (e: Exception) { throw ApiException("Unexpected reply from the Mac ($code)") }
            if (!json.optBoolean("ok", false)) throw ApiException(json.optString("error", "Error $code"))
            return json
        } catch (e: IOException) {
            throw ApiException("Can't reach ${s.host}:${s.port}. Is After Effects open with the AE Remote panel, and Tailscale on?")
        } finally {
            conn.disconnect()
        }
    }
}
