package com.gabbycss.quadbasket

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private var web: BotWebView? = null
    private var ready = false
    private var active = false
    private var insets: JSONObject? = null

    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { sendState() }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        Notices.channels(this)
        root = FrameLayout(this)
        setContentView(root)
        applyTheme(true, Color.parseColor("#14122B"))
        watchInsets()
        createWebView()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = web ?: return
                page.evaluateJavascript("!!(window.qbBack && window.qbBack() === true)") {
                    if (it != "true") moveTaskToBack(true)
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() {
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/web/") { path -> WebViewAssetLoader.AssetsPathHandler(this).handle("web/$path") }
            .build()

        val page = BotWebView(this)
        web = page
        ready = false
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        page.setBackgroundColor(Color.TRANSPARENT)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(false)
            javaScriptCanOpenWindowsAutomatically = false
        }
        // Only the bundled page can ever load here, so only it can reach this object.
        page.addJavascriptInterface(Bridge(this), "QBNative")
        page.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (url.scheme == "data" || url.scheme == "blob") return null
                // Nothing is fetched from outside. (The price WebSocket does not pass through here.)
                if (url.scheme != "https" || url.host != ASSET_HOST) return refused()
                return when (url.path) {
                    "/web/index.html" -> indexPage()
                    "/web/qb-shell.js" -> shellScript()
                    else -> assets.shouldInterceptRequest(url) ?: refused()
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.scheme == "https" && url.host == ASSET_HOST) return false
                if (request.isForMainFrame) openExternal(url)
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                BotService.set(this@MainActivity, false, "", false, 0L)
                root.removeView(view)
                view.destroy()
                web = null
                recreate()
                return true
            }
        }
        root.addView(page, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        page.loadUrl("https://$ASSET_HOST/web/index.html")
    }

    /** The bundled page, with one script put first so QB_SHELL exists before any UI script runs. */
    private fun indexPage(): WebResourceResponse {
        val html = assets.open("web/index.html").bufferedReader().use { it.readText() }
        val head = Regex("<head[^>]*>").find(html)
        val at = if (head != null) head.range.last + 1 else 0
        val out = html.substring(0, at) + "<script src=\"qb-shell.js\"></script>" + html.substring(at)
        return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(out.toByteArray()))
    }

    private fun shellScript(): WebResourceResponse {
        val shell = JSONObject().put("platform", "android").put("version", versionName())
        val js = "window.QB_SHELL = $shell;"
        return WebResourceResponse("text/javascript", "utf-8", ByteArrayInputStream(js.toByteArray()))
    }

    private fun refused() =
        WebResourceResponse("text/plain", "utf-8", 403, "Refused", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    @Suppress("DEPRECATION")
    private fun versionName(): String = packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"

    /** One message from the page. Main thread. */
    fun handle(message: JSONObject) {
        if (isDestroyed) return
        when (message.optString("type")) {
            "ready" -> {
                ready = true
                sendState()
                sendInsets()
            }
            "theme" -> {
                val bar = message.optString("bar")
                if (bar.matches(Regex("#[0-9a-fA-F]{6}"))) applyTheme(message.optBoolean("dark", true), Color.parseColor(bar))
            }
            "notify" -> Notices.result(this, message.optString("id"), message.optString("title"), message.optString("body"))
            "askNotify" -> askNotify()
            "background" -> {
                val on = message.optBoolean("on")
                web?.keepAwake = on
                BotService.set(this, on, message.optString("text"), message.optBoolean("awake", true), message.optLong("wakeAt", 0L))
            }
            "open" -> {
                val url = Uri.parse(message.optString("url"))
                if (url.scheme == "https" || url.scheme == "mailto") openExternal(url)
            }
            "haptic" -> haptic(message.optString("kind"))
            "http" -> Broker.http(this, message)
            "secret" -> send(Broker.secret(this, message))
        }
    }

    private fun openExternal(url: Uri) {
        if (url.scheme != "https" && url.scheme != "mailto") return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
    }

    fun send(event: JSONObject) {
        if (!ready) return
        web?.evaluateJavascript("window.qbEvent && window.qbEvent($event)", null)
    }

    private fun sendState() {
        send(JSONObject().put("type", "state").put("notify", notifyState()).put("active", active))
    }

    private fun sendInsets() {
        insets?.let { send(it) }
    }

    private fun preferences() = getSharedPreferences("shell", Context.MODE_PRIVATE)

    private fun mustAsk() = Build.VERSION.SDK_INT >= 33 &&
        ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    private fun notifyState(): String {
        if (NotificationManagerCompat.from(this).areNotificationsEnabled()) return "granted"
        val canAsk = mustAsk() && (!preferences().getBoolean("asked", false) ||
            shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
        return if (canAsk) "ask" else "denied"
    }

    private fun askNotify() {
        if (mustAsk()) {
            preferences().edit().putBoolean("asked", true).apply()
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            sendState()
        }
    }

    @Suppress("DEPRECATION")
    private fun haptic(kind: String) {
        val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        if (!vibrator.hasVibrator()) return
        val pattern = when (kind) {
            "win" -> longArrayOf(0, 30, 70, 50)
            "loss" -> longArrayOf(0, 120)
            else -> longArrayOf(0, 15)
        }
        if (Build.VERSION.SDK_INT >= 26) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
        } else {
            vibrator.vibrate(pattern, -1)
        }
    }

    private fun applyTheme(dark: Boolean, color: Int) {
        window.setBackgroundDrawable(ColorDrawable(color))
        root.setBackgroundColor(color)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    private fun watchInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view: View, windowInsets: WindowInsetsCompat ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val keyboard = windowInsets.isVisible(WindowInsetsCompat.Type.ime())
            val ime = if (keyboard) windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom else 0
            // The web view shrinks above the keyboard; the page handles the bars itself.
            view.setPadding(0, 0, 0, ime)
            val density = resources.displayMetrics.density
            insets = JSONObject()
                .put("type", "insets")
                .put("top", (bars.top / density).toDouble())
                .put("bottom", if (keyboard) 0.0 else (bars.bottom / density).toDouble())
                .put("left", (bars.left / density).toDouble())
                .put("right", (bars.right / density).toDouble())
            sendInsets()
            WindowInsetsCompat.CONSUMED
        }
    }

    override fun onResume() {
        super.onResume()
        web?.onResume()
        BotService.retry(this)
        active = true
        if (ready) sendState()
    }

    override fun onStop() {
        active = false
        sendState()
        // While the bot is on, the page must keep its timers and its connection.
        web?.let { if (!it.keepAwake) it.onPause() }
        super.onStop()
    }

    override fun onDestroy() {
        // The bot lives in the page, so without the page there is nothing to keep running.
        BotService.set(this, false, "", false, 0L)
        web?.let {
            root.removeView(it)
            it.destroy()
        }
        web = null
        super.onDestroy()
    }

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
    }
}
