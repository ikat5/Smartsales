package com.salesgate.sr

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.location.Location
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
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
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject

private val HHMM = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Asia/Dhaka"))
private const val FIX_WAIT_MS = 30_000L
private const val GOOD_FIX_M = 30f
private const val PHOTO = 2
private val HOME = mapOf("sr" to "/sr", "dealer" to "/dealer", "shop" to "/shop") // role to its first page

fun Context.statusText(s: Store, waiting: Int): String = when {
    s.problem == Problem.SIGN_IN -> getString(R.string.sign_again)
    s.work == Work.ENDING -> getString(R.string.ending)
    s.work == Work.IDLE -> getString(if (s.problem == Problem.OFFICE_OVER) R.string.ended_office else R.string.idle)
    s.problem == Problem.GPS -> getString(R.string.on_gps_off)
    s.problem == Problem.NET -> getString(R.string.on_offline, waiting)
    s.lastSent > 0 -> getString(R.string.on_sent, HHMM.format(Instant.ofEpochMilli(s.lastSent)))
    else -> getString(R.string.on)
}

/** Sign-in or shop sign-up, and then the pages of the role from the website. The pages have Start and Stop work; a bar of the
 * app has them too, for a salesman whose page is not there (no internet) or does not know them. */
class MainActivity : Activity(), SharedPreferences.OnSharedPreferenceChangeListener {
    private val store get() = (application as App).store
    private val points get() = (application as App).points
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private lateinit var web: WebView
    private var busy: String? = null // what the salesman waits for
    private var shownWork: Work? = null
    private var afterPermission: (() -> Unit)? = null
    @Volatile private var workNow = "{}" // read by the page on its own thread
    private var failed = false // the page did not open
    private var pageHasWork = false // the open page shows Start and Stop work itself
    private val barLater = Runnable { showBar(!pageHasWork) }
    private var joining = false // the sign-up page of a new shop is open, nobody is signed in yet
    private var photoAsked: ValueCallback<Array<Uri>>? = null
    private var cameraFile: Uri? = null
    private var interrupted = false // the work was cut off by a dead phone or a killed app; the page tells it once
    private var pushToken: String? = null // where Firebase finds this phone
    private val role get() = store.me?.let { JSONObject(it).optString("role") }
    private val home get() = HOME[role] ?: "/sr"

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        setContentView(R.layout.main)
        findViewById<View>(R.id.root).setOnApplyWindowInsetsListener { v, i -> // Android 15+ draws behind the system bars and the keyboard
            if (Build.VERSION.SDK_INT >= 30) {
                val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(s.left, 0, s.right, s.bottom)
                for (id in listOf(R.id.login, R.id.work)) findViewById<View>(id).setPadding(0, s.top, 0, 0) // this strip takes the colour of the page
                WindowInsets.CONSUMED
            } else v.onApplyWindowInsets(i)
        }
        setUpWeb()
        FirebaseMessaging.getInstance().token.addOnCompleteListener { // fails without Google Play services: then there is only the bell in the app
            if (it.isSuccessful) { pushToken = it.result; givePushToken() } else android.util.Log.w("Salesgate", "no push token", it.exception)
        }
        findViewById<Button>(R.id.sign_in).setOnClickListener { signIn() }
        findViewById<Button>(R.id.join).setOnClickListener { showJoin() }
        findViewById<EditText>(R.id.password).setOnEditorActionListener { _, a, _ -> (a == EditorInfo.IME_ACTION_DONE).also { if (it) signIn() } }
        findViewById<Button>(R.id.toggle).setOnClickListener { if (store.work == Work.IDLE) startWork() else stopWork() }
        findViewById<Button>(R.id.page_retry).setOnClickListener { if (joining) showJoin() else openPages() }
        store.prefs.registerOnSharedPreferenceChangeListener(this)
        interrupted = cutOff()
        if (store.token == null) showLogin() else showWork()
    }

    private fun cutOff() = store.token != null && store.work == Work.ON && !TrackService.running

    override fun onResume() {
        super.onResume()
        if (cutOff() && !interrupted && web.url != null) web.evaluateJavascript("dispatchEvent(new Event('ss_resumed'))", null)
        if (store.token != null && store.work != Work.IDLE && !TrackService.running) track() // the system or the phone's maker ended it
        render()
    }

    /** A push message was tapped while the app was open behind other apps. */
    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        setIntent(i)
        if (store.token != null && newsKind() != null) openPages()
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
        joining = false
        tint(Color.WHITE, Color.WHITE)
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
            if (r.json.getString("role") !in HOME) return@background getString(R.string.wrong_role)
            adopt(r.json.getString("access_token"))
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

    /** Keeps this sign-in. Not on the main thread. Gives the problem, or null. */
    private fun adopt(token: String): String? {
        store.token = token
        val me = store.call("/auth/me")
        if (me.status != 200) { store.token = null; return me.detail ?: getString(R.string.no_net) }
        val before = store.me?.let { JSONObject(it).optString("user_id") }
        if (before != me.json.getString("user_id")) { points.clear(); store.work = Work.IDLE } // never send one salesman's points as another's
        store.me = me.text
        store.problem = Problem.NONE
        return null
    }

    private fun showWork() {
        joining = false
        showPages()
        if (role == "sr") withLocation(quiet = true) { openPages() } else {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3) // Android itself stops asking after two refusals
            openPages()
        }
        render()
    }

    private fun showPages() {
        findViewById<View>(R.id.login).visibility = View.GONE
        findViewById<View>(R.id.work).visibility = View.VISIBLE
        showBar(false)
    }

    private fun showBar(on: Boolean) {
        findViewById<View>(R.id.bar).visibility = if (on && role == "sr" && !joining && store.token != null) View.VISIBLE else View.GONE
    }

    /** Without a page that has the buttons after this time, the bar comes. */
    private fun barIn(ms: Long) {
        main.removeCallbacks(barLater)
        main.postDelayed(barLater, ms)
    }

    // ---- sign-up of a shop, on the website's page ----
    private fun showJoin() {
        joining = true
        tint(Color.WHITE, Color.WHITE)
        showPages()
        web.loadUrl(BuildConfig.SERVER + "/join")
    }

    /** The sign-up page went on to the shop's page: take over the sign-in it made. */
    private fun joined() {
        joining = false
        web.evaluateJavascript("localStorage.getItem('ss_token')") { quoted ->
            val token = runCatching { org.json.JSONTokener(quoted).nextValue() as? String }.getOrNull() ?: return@evaluateJavascript showLogin(R.string.sign_again)
            background({ adopt(token) }) { problem -> if (problem != null) { showLogin(); say(problem) } }
        }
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
        if (code != 1) return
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

    /** What the website may ask the phone (frontend/src/lib/visitProof.ts and phoneApp.ts). Nothing here gives away data. Start and Stop
     * do what the buttons of this app do: Stop asks first, and only pages of our own server are opened here. */
    private inner class Bridge {
        /** The newest position of this phone came from a fake-GPS app. The server decides what that means for the visit. */
        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun mocked(): Boolean {
            if (!hasFineLocation()) return false
            val l = locations().run { getProviders(true).mapNotNull(::getLastKnownLocation).maxByOrNull { it.elapsedRealtimeNanos } } ?: return false
            @Suppress("DEPRECATION")
            return if (Build.VERSION.SDK_INT >= 31) l.isMock else l.isFromMockProvider
        }

        /** The state of the work, for a page that shows Start and Stop itself; the event ss_work tells it that this changed. */
        @JavascriptInterface
        fun work(): String {
            main.post { if (!isDestroyed) { pageHasWork = true; showBar(failed) } }
            return workNow
        }

        @JavascriptInterface
        fun startWork() { main.post { if (!isDestroyed && role == "sr" && busy == null && store.work == Work.IDLE) this@MainActivity.startWork() } }

        @JavascriptInterface
        fun stopWork() { main.post { if (!isDestroyed && busy == null) this@MainActivity.stopWork() } }

        /** The colours at the top and the bottom of the page, so that it seems to run on behind the system bars. */
        @JavascriptInterface
        fun edges(top: String, bottom: String) {
            val (t, b) = runCatching { Color.parseColor(top) to Color.parseColor(bottom) }.getOrNull() ?: return
            main.post { if (!isDestroyed && !joining && store.token != null) tint(t, b) }
        }
    }

    private fun tint(top: Int, bottom: Int) {
        findViewById<View>(R.id.work).setBackgroundColor(top)
        findViewById<View>(R.id.root).setBackgroundColor(bottom)
        val dark = Color.luminance(top) < 0.4f
        findViewById<TextView>(R.id.status).setTextColor(if (dark) Color.WHITE else getColor(R.color.ink))
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (if (dark) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) or
            (if (Color.luminance(bottom) < 0.4f) 0 else View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR)
    }

    // ---- the website's salesman pages ----
    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWeb() {
        web = findViewById(R.id.web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.userAgentString += " SalesgateApp/" + BuildConfig.VERSION_NAME // read by frontend/src/lib/phoneApp.ts
        web.addJavascriptInterface(Bridge(), "SalesgateApp")
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) {
                if (origin.trimEnd('/') != BuildConfig.SERVER || hasFineLocation()) cb.invoke(origin, origin.trimEnd('/') == BuildConfig.SERVER, false)
                else { // a shop gives its place only when it taps the button for it
                    afterPermission = { cb.invoke(origin, hasFineLocation(), false) }
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
                }
            }

            override fun onShowFileChooser(v: WebView, got: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                photoAsked?.onReceiveValue(null)
                photoAsked = got
                return try {
                    @Suppress("DEPRECATION") // the replacement needs AndroidX
                    startActivityForResult(photoIntent(p.acceptTypes.any { it.startsWith("video") }), PHOTO)
                    true
                } catch (e: android.content.ActivityNotFoundException) {
                    android.util.Log.w("Salesgate", "no app for photos", e)
                    photoAsked = null
                    false
                }
            }
        }
        web.webViewClient = object : WebViewClient() {

            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (ours(r.url)) return isSignedOutPage(r.url).also { if (it) webSignedOut() }
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } // phone numbers and other sites open outside
                return true
            }

            override fun doUpdateVisitedHistory(v: WebView, url: String, reload: Boolean) {
                val u = Uri.parse(url)
                if (!ours(u)) return
                if (isSignedOutPage(u)) webSignedOut() else if (joining && u.path == HOME["shop"]) joined()
            }

            override fun onPageStarted(v: WebView, url: String, icon: Bitmap?) { failed = false; pageHasWork = false; barIn(20_000) } // a sleeping server takes long
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) { if (r.isForMainFrame) fail() }
            override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, e: WebResourceResponse) { if (r.isForMainFrame) fail() }
            override fun onPageFinished(v: WebView, url: String) {
                if (!failed) findViewById<View>(R.id.page_error).visibility = View.GONE
                if (!pageHasWork) barIn(5_000)
                givePushToken()
            }
            private fun fail() { failed = true; showBar(true); findViewById<View>(R.id.page_error).visibility = View.VISIBLE }
        }
    }

    private fun ours(u: Uri) = "${u.scheme}://${u.authority}" == BuildConfig.SERVER
    private fun isSignedOutPage(u: Uri) = u.path == "/signin" || u.path == "/" || u.path == ""

    /** Hands the sign-in of the app to the website, then opens the first page of the role. */
    private fun openPages() {
        val token = store.token ?: return
        val news = newsKind()?.let { "?news=$it" } ?: if (interrupted && role == "sr") "?resumed=1" else ""
        interrupted = false
        intent.removeExtra("news") // opened once
        val js = "localStorage.setItem('ss_token',${JSONObject.quote(token)});localStorage.setItem('ss_me',${JSONObject.quote(store.me)});location.replace('$home$news')"
        web.loadDataWithBaseURL(BuildConfig.SERVER + home, "<script>$js</script>", "text/html", "utf-8", null)
    }

    /** What a tapped push message is about. Other apps can start this activity too, so only plain words pass. */
    private fun newsKind() = intent.getStringExtra("news")?.takeIf { Regex("[a-z_]{1,40}").matches(it) }

    /** The website registers it for the signed-in user (frontend/src/lib/api.ts, followPush). */
    private fun givePushToken() {
        val token = pushToken ?: return
        if (web.url?.let { ours(Uri.parse(it)) } != true) return
        web.evaluateJavascript("if(localStorage.getItem('ss_push')!==${JSONObject.quote(token)}){localStorage.setItem('ss_push',${JSONObject.quote(token)});dispatchEvent(new Event('ss_push'))}", null)
    }

    /** The website shows its sign-in page: the user tapped Sign out, or the sign-in is no longer valid. */
    private fun webSignedOut() {
        web.stopLoading()
        if (store.token == null) { if (joining) showLogin(); return }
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
        val path = web.url?.let { Uri.parse(it).path }
        if (joining && path == "/join") showLogin()
        else if (findViewById<View>(R.id.work).visibility == View.VISIBLE && path != home && web.canGoBack()) web.goBack()
        else moveTaskToBack(true)
    }

    // ---- photos of a shop, for the file fields of the website ----
    /** The camera, or a picture already on the phone. Below Android 10 only the second: the camera would need a storage permission there. */
    private fun photoIntent(video: Boolean): Intent {
        val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (video) "*/*" else "image/*")
        if (video) pick.putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
        val both = Intent.createChooser(pick, null)
        if (Build.VERSION.SDK_INT >= 29) {
            cameraFile = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply {
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Salesgate")
            })
            val take = mutableListOf<Intent>()
            if (cameraFile != null) take += Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, cameraFile).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            // short and small: the server takes 8 MB
            if (video) take += Intent(MediaStore.ACTION_VIDEO_CAPTURE).putExtra(MediaStore.EXTRA_DURATION_LIMIT, 20).putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 0)
            if (take.isNotEmpty()) both.putExtra(Intent.EXTRA_INITIAL_INTENTS, take.toTypedArray())
        }
        return both
    }

    @Deprecated("The replacement needs AndroidX")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code != PHOTO) return
        val shot = cameraFile
        val chosen = if (result == RESULT_OK) data?.data ?: shot else null
        if (shot != null && chosen != shot) contentResolver.delete(shot, null, null) // the empty place kept for the camera
        photoAsked?.onReceiveValue(chosen?.let { arrayOf(it) })
        photoAsked = null
        cameraFile = null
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
        val now = JSONObject().put("state", work.name.lowercase()).put("busy", busy != null).put("text", busy ?: statusText(store, points.size)).toString()
        if (now != workNow) {
            workNow = now
            if (pageHasWork) web.evaluateJavascript("dispatchEvent(new Event('ss_work'))", null)
        }
        if (!pageHasWork && shownWork != null && shownWork != work && store.token != null && work != Work.ENDING) web.reload() // the page shows the new state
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
