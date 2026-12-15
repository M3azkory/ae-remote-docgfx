package com.korydorfx.aeremote

import android.content.Context

data class Settings(val host: String, val port: Int, val token: String)
data class DriveSettings(val url: String, val key: String) {
    val isSet: Boolean get() = url.isNotBlank() && key.isNotBlank()
}

const val MODE_WIFI = "wifi"
const val MODE_DRIVE = "drive"

class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("aeremote", Context.MODE_PRIVATE)

    fun settings() = Settings(
        host = sp.getString("host", "") ?: "",
        port = sp.getInt("port", 7777),
        token = sp.getString("token", "") ?: ""
    )

    fun saveSettings(s: Settings) {
        sp.edit().putString("host", s.host.trim()).putInt("port", s.port).putString("token", s.token.trim()).apply()
    }

    fun drive() = DriveSettings(sp.getString("driveUrl", "") ?: "", sp.getString("driveKey", "") ?: "")

    fun saveDrive(d: DriveSettings) {
        sp.edit().putString("driveUrl", d.url.trim()).putString("driveKey", d.key.trim()).apply()
    }

    var mode: String
        get() = sp.getString("mode", MODE_WIFI) ?: MODE_WIFI
        set(v) { sp.edit().putString("mode", v).apply() }

    var template: String
        get() = sp.getString("template", "") ?: ""
        set(v) { sp.edit().putString("template", v).apply() }

    fun backend(mode: String): Backend =
        if (mode == MODE_DRIVE) DriveBackend(drive()) else DirectBackend(Api(settings()))
}
