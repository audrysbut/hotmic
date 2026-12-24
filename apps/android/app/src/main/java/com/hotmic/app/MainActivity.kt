package com.hotmic.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

/**
 * Thin native shell around the HotMic web app.
 *
 * The web bundle stays the single source of truth for the call — the exact
 * same code runs in desktop/mobile browsers — so Android↔Web and
 * Android↔Android interop with existing channels comes for free. Native
 * duties: mic permission for the WebView, the JS bridge (speaker mode now,
 * call state for the background service later), and window handling.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private val speaker by lazy { SpeakerController(this) }
    /** The WebView's mic request waiting on the Android permission dialog. */
    private var pendingMicRequest: PermissionRequest? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        setContentView(webView)

        // targetSdk 35 forces edge-to-edge on Android 15+ — keep the page
        // clear of the status/nav bars without pulling in androidx.
        webView.setOnApplyWindowInsetsListener { view, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // localStorage prefs (name, volumes…)
            // Matches the web app's own audio-unlock overlay flow.
            mediaPlaybackRequiresUserGesture = true
            allowFileAccess = false
            allowContentAccess = false
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // getUserMedia() inside the WebView needs BOTH grants: this
                // web-level one, and the app's Android RECORD_AUDIO runtime
                // permission (the WebView runs with our UID). Ask for the
                // Android permission exactly when the page wants the mic.
                runOnUiThread {
                    val mic = PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    if (!request.resources.contains(mic)) {
                        request.deny() // camera etc. — HotMic never asks
                        return@runOnUiThread
                    }
                    if (
                        checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
                            PackageManager.PERMISSION_GRANTED
                    ) {
                        request.grant(arrayOf(mic))
                    } else {
                        pendingMicRequest = request
                        requestPermissions(
                            arrayOf(Manifest.permission.RECORD_AUDIO),
                            REQ_MIC,
                        )
                    }
                }
            }
        }

        // The debug build talks to the LAN dev server over HTTPS with a
        // self-signed certificate (bun run dev:lan). Trust it in debug ONLY —
        // release loads the real site and must never bypass cert errors.
        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedSslError(
                view: WebView,
                handler: SslErrorHandler,
                error: SslError,
            ) {
                if (BuildConfig.DEBUG) handler.proceed() else handler.cancel()
            }
        }

        webView.addJavascriptInterface(Bridge(), BRIDGE_NAME)

        // Background survival: don't let Android drop/freeze the renderer
        // while the app is backgrounded — the WebRTC call lives in it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            webView.setRendererPriorityPolicy(
                WebView.RENDERER_PRIORITY_IMPORTANT,
                true,
            )
        }

        CallService.attachActivity(this)
        webView.loadUrl(BuildConfig.WEB_URL)
    }

    override fun onDestroy() {
        // The WebView (and the call inside it) dies with the activity —
        // take the foreground service down with it.
        CallService.detachActivity(this)
        CallService.stop(this)
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    /** Exposed to the page as `window.HotMicAndroid`. */
    inner class Bridge {
        @JavascriptInterface
        fun setSpeakerMode(enabled: Boolean): Boolean = speaker.setSpeaker(enabled)

        @JavascriptInterface
        fun isSpeakerOn(): Boolean = speaker.isSpeakerOn()

        @JavascriptInterface
        fun isSpeakerAvailable(): Boolean = speaker.available()

        /**
         * Page → service: the web app is the single source of truth for call
         * state; it reports transitions and the service follows.
         */
        @JavascriptInterface
        fun callStateChanged(active: Boolean, muted: Boolean, code: String): Boolean {
            runOnUiThread {
                if (active) {
                    ensureNotificationPermission()
                    CallService.start(this@MainActivity, code, muted)
                } else {
                    CallService.stop(this@MainActivity)
                }
            }
            return true
        }

        /** Page → service: mute state changed (notification icon/text). */
        @JavascriptInterface
        fun muteChanged(muted: Boolean): Boolean {
            runOnUiThread { CallService.update(this@MainActivity, muted) }
            return true
        }

        /** Page → native: open the full-screen QR scanner. */
        @JavascriptInterface
        fun startQrScan(): Boolean {
            runOnUiThread {
                startActivityForResult(
                    Intent(this@MainActivity, ScanActivity::class.java),
                    REQ_SCAN,
                )
            }
            return true
        }
    }

    /**
     * Scanner result → the page. The raw QR text is JSON-quoted so any
     * quotes/backslashes survive the JS literal; the web decides whether it
     * carries a valid HotMic code.
     */
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_SCAN || resultCode != RESULT_OK) return
        val raw = data?.getStringExtra(ScanActivity.EXTRA_RESULT) ?: return
        webView.evaluateJavascript(
            "window.HotMicNative&&window.HotMicNative.onScannedCode(" +
                "${JSONObject.quote(raw)})",
            null,
        )
    }

    /** Android 13+: the ongoing-call notification needs its own grant. */
    private fun ensureNotificationPermission() {
        if (
            Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS)
        }
    }

    /**
     * Resolve pending permission requests once the user answered the system
     * dialogs: the WebView's mic request (granted → getUserMedia proceeds;
     * denied → the web side shows its existing "Microphone access denied"),
     * and the notification grant (the already-running service's notification
     * was dropped while ungranted — re-post it now).
     */
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted =
            grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
        when (requestCode) {
            REQ_MIC -> {
                val pending = pendingMicRequest
                pendingMicRequest = null
                if (pending != null) {
                    if (granted) {
                        pending.grant(
                            arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE),
                        )
                    } else {
                        pending.deny()
                    }
                }
            }
            REQ_NOTIFICATIONS -> if (granted) CallService.refresh(this)
        }
    }

    /** Native → page: `window.HotMicNative.<js>`. */
    fun notifyPage(js: String) {
        runOnUiThread {
            webView.evaluateJavascript(
                "window.HotMicNative&&window.HotMicNative.$js",
                null,
            )
        }
    }

    companion object {
        private const val BRIDGE_NAME = "HotMicAndroid"
        private const val REQ_MIC = 1000
        private const val REQ_NOTIFICATIONS = 1001
        private const val REQ_SCAN = 1002
    }
}
