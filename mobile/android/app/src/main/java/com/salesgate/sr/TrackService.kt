package com.salesgate.sr

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import java.io.IOException
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import org.json.JSONObject

const val FIX_EVERY_MS = 15_000L
private const val BATCH = 200 // the server's limit

fun Context.hasFineLocation() = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
fun Context.locations(): LocationManager = getSystemService(LocationManager::class.java)
fun Context.isOnline() = getSystemService(ConnectivityManager::class.java)
    .run { getNetworkCapabilities(activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true }
fun LocationManager.isOn() = if (Build.VERSION.SDK_INT >= 28) isLocationEnabled else isProviderEnabled(LocationManager.GPS_PROVIDER)

@SuppressLint("MissingPermission") // every caller checks hasFineLocation first
fun LocationManager.listen(everyMs: Long, l: LocationListener) {
    if (Build.VERSION.SDK_INT >= 31 && hasProvider(LocationManager.FUSED_PROVIDER))
        requestLocationUpdates(LocationManager.FUSED_PROVIDER,
            LocationRequest.Builder(everyMs).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build(), Runnable::run, l)
    else requestLocationUpdates(LocationManager.GPS_PROVIDER, everyMs, 0f, l, Looper.getMainLooper())
}

/** All methods are written out: phones before Android 11 have no default ones. */
open class Fixes(private val got: (Location) -> Unit) : LocationListener {
    override fun onLocationChanged(l: Location) = got(l)
    override fun onProviderEnabled(p: String) {}
    override fun onProviderDisabled(p: String) {}
    @Deprecated("Called by Android 9 and older") override fun onStatusChanged(p: String?, s: Int, b: Bundle?) {}
}

private const val NOTE = 1
private const val CHANNEL = "track"

private fun Context.note(text: Int = R.string.on): Notification {
    val app = applicationContext as App
    getSystemService(NotificationManager::class.java)
        .createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
    return Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_note).setContentTitle(getString(R.string.app_name))
        .setContentText(if (text == R.string.on) statusText(app.store, app.points.size) else getString(text)).setOngoing(text == R.string.on)
        .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)).build()
}

/** Tracking could not go on by itself: a message that opens the app. */
fun Context.askToOpen() = getSystemService(NotificationManager::class.java).notify(NOTE + 1, note(R.string.restart))

/** Runs from Start work to Stop work, also with the screen off: collects positions while there is internet and sends them; what the server did not take waits. */
class TrackService : Service() {
    private val store get() = (application as App).store
    private val points get() = (application as App).points
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private var next: ScheduledFuture<*>? = null
    private var wake: PowerManager.WakeLock? = null
    private var last: Location? = null
    private var listening = false
    @Volatile private var intervalMs = 60_000L
    private val fixes = object : Fixes({ onFix(it) }) {
        override fun onProviderEnabled(p: String) = sendSoon(0)
        override fun onProviderDisabled(p: String) = sendSoon(0)
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            else startForeground(NOTE, note())
            if (store.work == Work.ON && !listening) {
                locations().listen(FIX_EVERY_MS, fixes)
                listening = true
            }
        } catch (e: RuntimeException) { // Android refused: permission taken away, or a restart in the background
            Log.w(TAG, "tracking could not start", e)
            askToOpen()
            stopSelf()
            return START_NOT_STICKY
        }
        getSystemService(NotificationManager::class.java).cancel(NOTE + 1)
        running = true
        if (store.work == Work.IDLE) return finish()
        if (store.work == Work.ENDING) stopListening()
        if (wake == null) wake = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "salesgate:track").apply { @SuppressLint("WakelockTimeout") acquire() }
        sendSoon(0)
        return START_STICKY
    }

    private fun onFix(l: Location) {
        val sinceMs = last?.let { (l.elapsedRealtimeNanos - it.elapsedRealtimeNanos) / 1_000_000 } ?: 0
        if (store.work != Work.ON || !keep(l.accuracy, last?.distanceTo(l), sinceMs, intervalMs)) return
        if (!isOnline()) return // the owner's rule: no route is recorded without internet
        last = l
        val ageMs = (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000
        points.add(Point(store.serverNow() - ageMs, l.latitude, l.longitude, l.accuracy,
            if (l.hasSpeed()) l.speed else null, if (l.hasBearing()) l.bearing else null))
    }

    @Synchronized private fun sendSoon(delayMs: Long) {
        next?.cancel(false)
        if (!worker.isShutdown) next = worker.schedule(::send, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun send() {
        try {
            val r = sendAll()
            when {
                r == null -> store.problem = Problem.SIGN_IN // the points wait until the salesman signs in again
                store.work == Work.ENDING -> {
                    val end = store.call("/field/sr/end-day", JSONObject().put("ts", Instant.ofEpochMilli(store.endedAt).toString()))
                    if (end.status == 401) store.problem = Problem.SIGN_IN else done(Problem.NONE) // 409: the server has no work to stop
                }
                r.json.optBoolean("stop") -> done(if (r.json.optString("reason") == "work_ended") Problem.NONE else Problem.OFFICE_OVER)
                else -> store.problem = if (locations().isOn()) Problem.NONE else Problem.GPS
            }
        } catch (e: IOException) {
            Log.i(TAG, "not sent, will retry: $e")
            store.problem = Problem.NET
        } catch (e: Exception) { // a surprise must not end the tracking
            Log.e(TAG, "sending failed", e)
        }
        if (store.work != Work.IDLE) {
            getSystemService(NotificationManager::class.java).notify(NOTE, note())
            sendSoon(intervalMs)
        }
    }

    /** Sends everything stored, oldest first. Returns the last answer, or null when the sign-in is no longer valid. */
    private fun sendAll(): Reply? {
        while (true) {
            val batch = points.first(BATCH)
            val r = store.call("/field/sr/pings", body = """{"points":[${batch.joinToString(",") { it.json() }}]}""")
            if (r.status == 401) return null
            if (r.status == 422) Log.e(TAG, "the server refused ${batch.size} points: ${r.text}") // sending them again cannot help
            else if (r.status != 200) throw IOException("Server answered ${r.status}")
            points.drop(batch.size)
            if (r.status == 200) {
                store.lastSent = store.serverNow()
                intervalMs = r.json.optLong("interval_s", 60).coerceIn(15, 600) * 1000
                if (batch.size < BATCH) return r
            }
        }
    }

    private fun done(why: Problem) {
        points.clear()
        store.problem = why
        store.work = Work.IDLE
        finish()
    }

    private fun finish(): Int {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        return START_NOT_STICKY
    }

    private fun stopListening() {
        if (listening) locations().removeUpdates(fixes)
        listening = false
    }

    override fun onDestroy() {
        running = false
        stopListening()
        worker.shutdown()
        wake?.release()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "Salesgate"
        @Volatile var running = false
            private set
    }
}
