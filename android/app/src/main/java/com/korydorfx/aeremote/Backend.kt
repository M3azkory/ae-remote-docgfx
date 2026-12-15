package com.korydorfx.aeremote

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** The two ways the phone reaches the Mac: directly (Wi-Fi / Tailscale) or through Google Drive. */
interface Backend {
    val mode: String
    /** Normalised: project, templateFound, template, captureTool, lastSeenSec (-1 = live connection). */
    suspend fun status(): JSONObject
    suspend fun jobs(): JSONArray
    suspend fun job(id: String): JSONObject
    suspend fun thumb(jobId: String, secId: String): Bitmap?
    suspend fun upload(name: String, bytes: ByteArray): JSONObject
    suspend fun build(jobId: String, ids: List<String>, template: String)
    suspend fun ping()
}

class DirectBackend(private val api: Api) : Backend {
    override val mode = MODE_WIFI
    override suspend fun status(): JSONObject = api.get("/status").put("lastSeenSec", -1)
    override suspend fun jobs(): JSONArray = api.get("/jobs").getJSONArray("jobs")
    override suspend fun job(id: String): JSONObject = api.get("/jobs/${Uri.encode(id)}").getJSONObject("job")
    override suspend fun thumb(jobId: String, secId: String): Bitmap? =
        api.image("/jobs/${Uri.encode(jobId)}/thumb/${Uri.encode(secId)}?w=360")
    override suspend fun upload(name: String, bytes: ByteArray): JSONObject = api.uploadPdf(name, bytes)
    override suspend fun build(jobId: String, ids: List<String>, template: String) {
        val body = JSONObject().put("ids", JSONArray(ids)).put("render", true)
        if (template.isNotBlank()) body.put("template", template.trim())
        api.post("/jobs/${Uri.encode(jobId)}/build", body)
    }
    override suspend fun ping() { api.get("/ping") }
}

/** Talks to the AE Remote Apps Script web app, which keeps the jobs in your Google Drive. */
class DriveBackend(private val d: DriveSettings) : Backend {
    override val mode = MODE_DRIVE

    private suspend fun call(action: String, extra: JSONObject = JSONObject()): JSONObject = withContext(Dispatchers.IO) {
        if (!d.isSet) throw ApiException("Add the Google Drive web app URL and key in Settings first")
        val body = extra.put("action", action).put("key", d.key.trim())
        try {
            var url = URL(d.url.trim())
            var conn = url.openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15_000
            conn.readTimeout = 120_000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "text/plain;charset=utf-8")
            val bytes = body.toString().toByteArray(Charsets.UTF_8)
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }
            var code = conn.responseCode
            var hops = 0
            // Apps Script replies with a redirect to the result; fetch it with GET.
            while (code in 300..399 && hops < 5) {
                val loc = conn.getHeaderField("Location") ?: break
                conn.disconnect()
                url = URL(url, loc)
                conn = url.openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 15_000
                conn.readTimeout = 120_000
                code = conn.responseCode
                hops++
            }
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val text = stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            conn.disconnect()
            val json = try { JSONObject(text) } catch (e: Exception) {
                throw ApiException("Google Drive relay didn't answer properly ($code). Check the web app URL, and that it's deployed with access \"Anyone\".")
            }
            if (!json.optBoolean("ok", false)) throw ApiException(json.optString("error", "Google Drive relay error"))
            json
        } catch (e: IOException) {
            throw ApiException("Can't reach Google. Check your internet connection.")
        }
    }

    override suspend fun status(): JSONObject {
        val r = call("macstatus")
        val mac = r.optJSONObject("mac") ?: JSONObject()
        return JSONObject()
            .put("project", mac.optString("project", ""))
            .put("templateFound", mac.optBoolean("templateFound", false))
            .put("template", mac.optString("template", "Doc GFX"))
            .put("captureTool", mac.optBoolean("captureTool", true))
            .put("busy", mac.optBoolean("busy", false))
            .put("macKnown", r.isNull("mac").not())
            .put("lastSeenSec", r.optInt("lastSeenSec", -1))
    }
    override suspend fun jobs(): JSONArray = call("jobs").getJSONArray("jobs")
    override suspend fun job(id: String): JSONObject = call("job", JSONObject().put("id", id)).getJSONObject("job")
    override suspend fun thumb(jobId: String, secId: String): Bitmap? = try {
        val b64 = call("thumb", JSONObject().put("id", jobId).put("sec", secId)).getString("data")
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    } catch (e: Exception) { null }
    override suspend fun upload(name: String, bytes: ByteArray): JSONObject {
        val b64 = withContext(Dispatchers.Default) { Base64.encodeToString(bytes, Base64.NO_WRAP) }
        return call("upload", JSONObject().put("name", name).put("data", b64)).getJSONObject("job")
    }
    override suspend fun build(jobId: String, ids: List<String>, template: String) {
        val body = JSONObject().put("id", jobId).put("ids", JSONArray(ids)).put("render", true)
        if (template.isNotBlank()) body.put("template", template.trim())
        call("build", body)
    }
    override suspend fun ping() { call("ping") }
}
