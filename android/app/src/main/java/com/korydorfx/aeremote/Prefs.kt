package com.korydorfx.aeremote

import android.content.Context

data class Settings(val host: String, val port: Int, val token: String)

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

    var template: String
        get() = sp.getString("template", "") ?: ""
        set(v) { sp.edit().putString("template", v).apply() }
}
