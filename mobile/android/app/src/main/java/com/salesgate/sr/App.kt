package com.salesgate.sr

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.SharedPreferences
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

enum class Work { IDLE, ON, ENDING }
enum class Problem { NONE, NET, GPS, SIGN_IN, OFFICE_OVER }

class App : Application() {
    lateinit var store: Store
    lateinit var points: Points

    override fun onCreate() {
        super.onCreate()
        store = Store(getSharedPreferences("app", Context.MODE_PRIVATE))
        points = Points(File(filesDir, "points.txt"))
        getSystemService(NotificationManager::class.java).createNotificationChannel( // the server names it "news" too
            NotificationChannel("news", getString(R.string.news_channel), NotificationManager.IMPORTANCE_HIGH))
    }
}

/** What the screen and the service share. It is on disk, so a restarted app goes on where it was. */
class Store(val prefs: SharedPreferences) {
    private fun put(f: SharedPreferences.Editor.() -> Unit) = prefs.edit().apply(f).apply()

    var token: String? get() = prefs.getString("token", null); set(v) = put { putString("token", v) }
    var me: String? get() = prefs.getString("me", null); set(v) = put { putString("me", v) } // the /auth/me answer, as the web page keeps it
    var work: Work get() = Work.valueOf(prefs.getString("work", null) ?: "IDLE"); set(v) = put { putString("work", v.name) }
    var problem: Problem get() = Problem.valueOf(prefs.getString("problem", null) ?: "NONE"); set(v) = put { putString("problem", v.name) }
    var endedAt: Long get() = prefs.getLong("endedAt", 0); set(v) = put { putLong("endedAt", v) }
    var lastSent: Long get() = prefs.getLong("lastSent", 0); set(v) = put { putLong("lastSent", v) }
    var askedBattery: Boolean get() = prefs.getBoolean("battery", false); set(v) = put { putBoolean("battery", v) }

    /** Server clock minus phone clock, from the last answer: a phone with a wrong clock still records right times. */
    var skew: Long get() = prefs.getLong("skew", 0); set(v) = put { putLong("skew", v) }
    fun serverNow() = System.currentTimeMillis() + skew
}

class Reply(val status: Int, private val body: String) {
    val json: JSONObject by lazy { JSONObject(body) }
    val text get() = body

    /** The server's own message for the user, when it sent one. */
    val detail: String? get() = runCatching { json.getString("detail") }.getOrNull()
}

/** One request to the website's API. Throws IOException when there is no answer or the server is not up. Never call on the main thread. */
fun Store.call(path: String, json: JSONObject? = null, body: String? = json?.toString()): Reply {
    val c = URL(BuildConfig.SERVER + "/api" + path).openConnection() as HttpURLConnection
    try {
        c.connectTimeout = 20_000
        c.readTimeout = 70_000 // the free server needs about a minute to wake up
        token?.let { c.setRequestProperty("Authorization", "Bearer $it") }
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val status = c.responseCode
        if (status >= 500) throw IOException("Server answered $status")
        if (c.date > 0) skew = c.date - System.currentTimeMillis()
        val text = (if (status < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        if (status == 200 && !text.startsWith("{")) throw IOException("Not an API answer") // a hotel or mobile-data sign-in page
        return Reply(status, text)
    } finally {
        c.disconnect()
    }
}
