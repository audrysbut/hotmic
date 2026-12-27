package com.hotmic.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.widget.FrameLayout
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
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
 * duties: mic/camera permission for the WebView, the JS bridge (speaker mode
 * now, call state for the background service later), and window handling.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private val speaker by lazy { SpeakerController(this) }
    /** The WebView's permission request waiting on Android permission dialogs. */
    private var pendingWebPermission: PermissionRequest? = null
    /** File chooser callback for <input type="file"> inside the WebView. */
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Deterministic edge-to-edge: opt in ourselves (Android 15 enforces
        // it for targetSdk 35 anyway) so system-bar insets always reach us.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        }

        webView = WebView(this)

        // Pad a plain WRAPPER, not the WebView itself: Chromium's WebView
        // consumes window insets internally and ignores fitsSystemWindows —
        // padding the WebView directly left it full-screen [0,0][1080,1920]
        // with the control bar sitting under the 3-button nav. Padding the
        // wrapper shrinks the WebView, and including the IME type also keeps
        // the page above the keyboard.
        val wrapper = FrameLayout(this)
        wrapper.setOnApplyWindowInsetsListener { view, insets ->
            val pad = insets.getInsets(
                WindowInsets.Type.systemBars() or WindowInsets.Type.ime(),
            )
            view.setPadding(pad.left, pad.top, pad.right, pad.bottom)
            insets
        }
        wrapper.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(wrapper)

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
                // getUserMedia() inside the WebView needs BOTH grants: the
                // web-level one, and the app's Android runtime permission(s)
                // (the WebView runs with our UID). Ask for Android permission
                // exactly when the page asks for mic/camera.
                runOnUiThread {
                    val wantsAudio =
                        request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    val wantsVideo =
                        request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (!wantsAudio && !wantsVideo) {
                        request.deny()
                        return@runOnUiThread
                    }

                    val needed = mutableListOf<String>()
                    if (wantsAudio &&
                        checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
                            PackageManager.PERMISSION_GRANTED
                    ) {
                        needed.add(Manifest.permission.RECORD_AUDIO)
                    }
                    if (wantsVideo &&
                        checkSelfPermission(Manifest.permission.CAMERA) !=
                            PackageManager.PERMISSION_GRANTED
                    ) {
                        needed.add(Manifest.permission.CAMERA)
                    }

                    if (needed.isEmpty()) {
                        grantWebPermissions(request)
                    } else {
                        pendingWebPermission = request
                        requestPermissions(needed.toTypedArray(), REQ_MEDIA)
                    }
                }
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    val intent = fileChooserParams.createIntent()
                    if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQ_FILE_CHOOSER)
                    true
                } catch (_: Exception) {
                    filePathCallback = null
                    callback.onReceiveValue(null)
                    false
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

    /** Grant the subset of web media resources the app is allowed to use. */
    private fun grantWebPermissions(request: PermissionRequest) {
        val grant = mutableListOf<String>()
        if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        ) {
            grant.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        }
        if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
            checkSelfPermission(Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        ) {
            grant.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
        }
        if (grant.isEmpty()) request.deny() else request.grant(grant.toTypedArray())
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
        if (requestCode == REQ_FILE_CHOOSER) {
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return
            val uris = if (resultCode == RESULT_OK) {
                WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            } else {
                null
            }
            callback.onReceiveValue(uris)
            return
        }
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
     * dialogs: the WebView's mic/camera request (granted resources are
     * forwarded; denied ones make getUserMedia reject on the web side), and
     * the notification grant (the already-running service's notification was
     * dropped while ungranted — re-post it now).
     */
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQ_MEDIA -> {
                val pending = pendingWebPermission
                pendingWebPermission = null
                if (pending != null) {
                    grantWebPermissions(pending)
                }
            }
            REQ_NOTIFICATIONS -> {
                val granted =
                    grantResults.isNotEmpty() &&
                        grantResults[0] == PackageManager.PERMISSION_GRANTED
                if (granted) CallService.refresh(this)
            }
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
        private const val REQ_MEDIA = 1000
        private const val REQ_NOTIFICATIONS = 1001
        private const val REQ_SCAN = 1002
        private const val REQ_FILE_CHOOSER = 1003
    }
}
