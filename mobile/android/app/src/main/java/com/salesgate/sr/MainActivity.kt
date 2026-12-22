package com.salesgate.sr

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.location.Location
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import org.json.JSONObject

private val HHMM = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Asia/Dhaka"))
private const val FIX_WAIT_MS = 30_000L
private const val GOOD_FIX_M = 30f

fun Context.statusText(s: Store, waiting: Int): String = when {
    s.problem == Problem.SIGN_IN -> getString(R.string.sign_again)
    s.work == Work.ENDING -> getString(R.string.ending)
    s.work == Work.IDLE -> getString(if (s.problem == Problem.OFFICE_OVER) R.string.ended_office else R.string.idle)
    s.problem == Problem.GPS -> getString(R.string.on_gps_off)
    s.problem == Problem.NET -> getString(R.string.on_offline, waiting)
    s.lastSent > 0 -> getString(R.string.on_sent, HHMM.format(Instant.ofEpochMilli(s.lastSent)))
    else -> getString(R.string.on)
}

/** Sign-in, and then one bar with Start and Stop work above the salesman pages of the website (map, shops, orders). */
class MainActivity : Activity(), SharedPreferences.OnSharedPreferenceChangeListener {
    private val store get() = (application as App).store
    private val points get() = (application as App).points
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private lateinit var web: WebView
    private var busy: String? = null // what the salesman waits for
    private var shownWork: Work? = null
    private var afterPermission: (() -> Unit)? = null

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        setContentView(R.layout.main)
        findViewById<View>(R.id.root).setOnApplyWindowInsetsListener { v, i -> // Android 15+ draws behind the system bars and the keyboard
            if (Build.VERSION.SDK_INT >= 30) {
                val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(s.left, s.top, s.right, s.bottom)
                WindowInsets.CONSUMED
            } else v.onApplyWindowInsets(i)
        }
        setUpWeb()
        findViewById<Button>(R.id.sign_in).setOnClickListener { signIn() }
        findViewById<EditText>(R.id.password).setOnEditorActionListener { _, a, _ -> (a == EditorInfo.IME_ACTION_DONE).also { if (it) signIn() } }
        findViewById<Button>(R.id.toggle).setOnClickListener { if (store.work == Work.IDLE) startWork() else stopWork() }
        findViewById<Button>(R.id.page_retry).setOnClickListener { openPages() }
        store.prefs.registerOnSharedPreferenceChangeListener(this)
        if (store.token == null) showLogin() else showWork()
    }

    override fun onResume() {
        super.onResume()
        if (store.token != null && store.work != Work.IDLE && !TrackService.running) track() // the system or the phone's maker ended it
        render()
    }

    override fun onDestroy() {
        store.prefs.unregisterOnSharedPreferenceChangeListener(this)
        main.removeCallbacksAndMessages(null)
        io.shutdown()
        web.destroy()
        super.onDestroy()
    }

    override fun onSharedPreferenceChanged(p: SharedPreferences?, key: String?) = render()

    // ---- sign-in ----
    private fun showLogin(message: Int? = null) {
        findViewById<View>(R.id.login).visibility = View.VISIBLE
        findViewById<View>(R.id.work).visibility = View.GONE
        findViewById<TextView>(R.id.login_error).text = message?.let(::getString) ?: ""
    }

    private fun signIn() {
        val who = findViewById<EditText>(R.id.phone).text.toString()
        val password = findViewById<EditText>(R.id.password)
        val button = findViewById<Button>(R.id.sign_in)
        val error = findViewById<TextView>(R.id.login_error)
        if (!button.isEnabled) return // Enter pressed twice
        button.isEnabled = false
        error.text = getString(R.string.wait)
        val body = JSONObject().put("identifier", who).put("password", password.text.toString()).put("device", true)
        background({
            store.token = null
            val r = store.call("/auth/login", body)
            if (r.status != 200) return@background r.detail ?: getString(R.string.no_net)
            if (r.json.getString("role") != "sr") return@background getString(R.string.only_sr)
            store.token = r.json.getString("access_token")
            val me = store.call("/auth/me")
            if (me.status != 200) { store.token = null; return@background me.detail ?: getString(R.string.no_net) }
            val before = store.me?.let { JSONObject(it).optString("user_id") }
            if (before != me.json.getString("user_id")) { points.clear(); store.work = Work.IDLE } // never send one salesman's points as another's
            store.me = me.text
            store.problem = Problem.NONE
            null
        }) { problem ->
            button.isEnabled = true
            error.text = problem ?: ""
            if (problem == null) {
                password.text.clear()
                showWork()
                if (store.work != Work.IDLE) track()
            }
        }
    }

    private fun showWork() {
        findViewById<View>(R.id.login).visibility = View.GONE
        findViewById<View>(R.id.work).visibility = View.VISIBLE
        withLocation(quiet = true) { openPages() }
        render()
    }

    // ---- start and stop ----
    private fun startWork() = withLocation {
        if (!locations().isOn()) {
            say(getString(R.string.on_gps_off))
            startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            return@withLocation
        }
        working(R.string.finding)
        findFix { fix ->
            if (fix == null) { working(null); return@findFix say(getString(R.string.no_fix)) }
            working(R.string.wait)
            background({
                val r = store.call("/field/sr/check-in", JSONObject().put("lon", fix.longitude).put("lat", fix.latitude))
                when {
                    r.status == 401 -> { store.problem = Problem.SIGN_IN; getString(R.string.sign_again) }
                    r.status != 200 -> r.detail ?: getString(R.string.no_net)
                    r.json.getString("result") == "too_far" -> getString(R.string.too_far, r.json.getString("market"),
                        r.json.getDouble("distance_m").toInt(), r.json.getInt("radius_m"))
                    else -> null
                }
            }) { problem ->
                working(null)
                if (store.problem == Problem.SIGN_IN) return@background showLogin(R.string.sign_again)
                if (problem != null) return@background say(problem)
                store.lastSent = 0
                store.problem = Problem.NONE
                store.work = Work.ON
                track()
                askBattery()
            }
        }
    }

    private fun stopWork() {
        if (store.work != Work.ON) return
        AlertDialog.Builder(this).setMessage(R.string.stop_ask).setNegativeButton(R.string.no, null)
            .setPositiveButton(R.string.yes) { _, _ ->
                if (store.work == Work.ON) { // the office time may have ended it meanwhile
                    store.endedAt = store.serverNow()
                    store.work = Work.ENDING
                    track()
                }
            }.show()
    }

    /** Starts the service, or tells the running one that the work state changed. */
    private fun track() {
        try {
            startForegroundService(Intent(this, TrackService::class.java))
        } catch (e: IllegalStateException) { // the app went to the background meanwhile; onResume starts it
            android.util.Log.w("Salesgate", "service start refused", e)
        }
    }

    /** The first good position, or the best one when the time is up. */
    private fun findFix(got: (Location?) -> Unit) {
        var best: Location? = null
        var over = false
        lateinit var fixes: Fixes
        fun end() { if (!over) { over = true; locations().removeUpdates(fixes); got(best) } }
        fixes = Fixes { l ->
            main.post {
                if (best == null || l.accuracy < best!!.accuracy) best = l
                if (l.accuracy <= GOOD_FIX_M) end()
            }
        }
        locations().listen(1000, fixes)
        main.postDelayed({ if (best != null && best!!.accuracy > MAX_ERROR_M) best = null; end() }, FIX_WAIT_MS)
    }

    // ---- permissions ----
    private fun withLocation(quiet: Boolean = false, go: () -> Unit) {
        if (hasFineLocation()) return go()
        afterPermission = { if (hasFineLocation()) go() else { if (quiet) go(); askInSettings() } }
        val ask = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) ask += Manifest.permission.POST_NOTIFICATIONS
        requestPermissions(ask.toTypedArray(), 1)
    }

    override fun onRequestPermissionsResult(code: Int, p: Array<out String>, r: IntArray) {
        afterPermission?.invoke()
        afterPermission = null
    }

    private fun askInSettings() {
        AlertDialog.Builder(this).setMessage(R.string.need_location).setNegativeButton(R.string.no, null)
            .setPositiveButton(R.string.settings) { _, _ -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }.show()
    }

    /** Asked once: many phones otherwise end the tracking when the screen is off. */
    @SuppressLint("BatteryLife")
    private fun askBattery() {
        if (store.askedBattery || getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        store.askedBattery = true
        runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
    }

    // ---- the website's salesman pages ----
    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWeb() {
        web = findViewById(R.id.web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.userAgentString += " SalesgateApp/" + BuildConfig.VERSION_NAME // read by frontend/src/lib/phoneApp.ts
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) =
                cb.invoke(origin, origin.trimEnd('/') == BuildConfig.SERVER && hasFineLocation(), false)
        }
        web.webViewClient = object : WebViewClient() {
            private var failed = false

            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (ours(r.url)) return isSignedOutPage(r.url).also { if (it) webSignedOut() }
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } // phone numbers and other sites open outside
                return true
            }

            override fun doUpdateVisitedHistory(v: WebView, url: String, reload: Boolean) {
                if (Uri.parse(url).let { ours(it) && isSignedOutPage(it) }) webSignedOut()
            }

            override fun onPageStarted(v: WebView, url: String, icon: Bitmap?) { failed = false }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) { if (r.isForMainFrame) fail() }
            override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, e: WebResourceResponse) { if (r.isForMainFrame) fail() }
            override fun onPageFinished(v: WebView, url: String) { if (!failed) findViewById<View>(R.id.page_error).visibility = View.GONE }
            private fun fail() { failed = true; findViewById<View>(R.id.page_error).visibility = View.VISIBLE }
        }
    }

    private fun ours(u: Uri) = "${u.scheme}://${u.authority}" == BuildConfig.SERVER
    private fun isSignedOutPage(u: Uri) = u.path == "/signin" || u.path == "/" || u.path == ""

    /** Hands the sign-in of the app to the website, then opens the salesman's page. */
    private fun openPages() {
        val token = store.token ?: return
        val js = "localStorage.setItem('ss_token',${JSONObject.quote(token)});localStorage.setItem('ss_me',${JSONObject.quote(store.me)});location.replace('/sr')"
        web.loadDataWithBaseURL(BuildConfig.SERVER + "/sr", "<script>$js</script>", "text/html", "utf-8", null)
    }

    /** The website shows its sign-in page: the salesman tapped Sign out, or the sign-in is no longer valid. */
    private fun webSignedOut() {
        web.stopLoading()
        if (store.token == null) return
        if (store.work == Work.IDLE) {
            store.token = null
            return showLogin()
        }
        background({ if (store.call("/auth/me").status == 401) "401" else null }) {
            if (it == "401") { store.problem = Problem.SIGN_IN; showLogin(R.string.sign_again) }
            else { openPages(); say(getString(R.string.stop_first)) }
        }
    }

    @Deprecated("The replacement needs Android 13")
    override fun onBackPressed() {
        if (findViewById<View>(R.id.work).visibility == View.VISIBLE && web.url?.let { Uri.parse(it).path } != "/sr" && web.canGoBack()) web.goBack()
        else moveTaskToBack(true)
    }

    // ---- small helpers ----
    private fun working(what: Int?) { busy = what?.let(::getString); render() }

    private fun render() {
        val work = store.work
        findViewById<TextView>(R.id.status).text = busy ?: statusText(store, points.size)
        findViewById<Button>(R.id.toggle).apply {
            isEnabled = busy == null && work != Work.ENDING
            text = getString(if (work == Work.IDLE) R.string.start else R.string.stop)
            backgroundTintList = getColorStateList(if (work == Work.IDLE) R.color.go else R.color.stop)
            alpha = if (isEnabled) 1f else 0.5f
        }
        if (shownWork != null && shownWork != work && store.token != null && work != Work.ENDING) web.reload() // the page shows the new state
        shownWork = work
    }

    private fun say(message: String) {
        if (!isFinishing) AlertDialog.Builder(this).setMessage(message).setPositiveButton(android.R.string.ok, null).show()
    }

    /** Runs `job` off the main thread and gives its message (null: all well) to `then` on the main thread. */
    private fun background(job: () -> String?, then: (String?) -> Unit) = io.execute {
        val r = try {
            job()
        } catch (e: IOException) {
            android.util.Log.i("Salesgate", "request failed: $e")
            getString(R.string.no_net)
        } catch (e: org.json.JSONException) {
            android.util.Log.e("Salesgate", "unexpected answer", e)
            getString(R.string.no_net)
        }
        main.post { if (!isDestroyed) then(r) }
    }
}
