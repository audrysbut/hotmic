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
import android.provider.DocumentsContract
import android.util.Base64
import android.util.Log
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.widget.FrameLayout
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thin native shell around the HotMic web app.
 *
 * The web bundle stays the single source of truth for the call — the exact
 * same code runs in desktop/mobile browsers — so Android↔Web and
 * Android↔Android interop with existing channels comes for free. Native
 * duties: mic/camera permission for the WebView, the JS bridge (speaker mode,
 * call state for the foreground service, folder picking), and window handling.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private val speaker by lazy { SpeakerController(this) }
    /** The WebView's permission request waiting on Android permission dialogs. */
    private var pendingWebPermission: PermissionRequest? = null
    /** File chooser callback for <input type="file"> inside the WebView. */
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    /** Pending native folder picker request id (SAF). */
    private var pendingFolderRequestId: String? = null
    /** Sequential read cache for SAF file chunk reads. */
    private var readStreamUri: String? = null
    private var readStream: java.io.InputStream? = null
    private var readStreamOffset: Long = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Deterministic edge-to-edge: opt in ourselves (Android 15 enforces
        // it for targetSdk 35 anyway) so system-bar insets always reach us.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        }

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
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

            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) {
                    Log.d(
                        LOG_TAG,
                        "[JS:${consoleMessage.messageLevel()}] ${consoleMessage.message()} " +
                            "(${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})",
                    )
                }
                return super.onConsoleMessage(consoleMessage)
            }
        }

        // The debug build talks to the LAN dev server over HTTPS with a
        // self-signed certificate (bun run dev:lan). Trust it in debug ONLY —
        // release loads the real site and must never bypass cert errors.
        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(
                view: WebView,
                url: String?,
                favicon: android.graphics.Bitmap?,
            ) {
                if (BuildConfig.DEBUG) Log.d(LOG_TAG, "onPageStarted: $url")
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (BuildConfig.DEBUG) Log.d(LOG_TAG, "onPageFinished: $url")
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (BuildConfig.DEBUG) {
                    Log.e(
                        LOG_TAG,
                        "onReceivedError(main=${request.isForMainFrame}): " +
                            "${error.errorCode} ${error.description} url=${request.url}",
                    )
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                if (BuildConfig.DEBUG) {
                    Log.w(
                        LOG_TAG,
                        "onReceivedHttpError(main=${request.isForMainFrame}): " +
                            "${errorResponse.statusCode} url=${request.url}",
                    )
                }
            }

            override fun onReceivedSslError(
                view: WebView,
                handler: SslErrorHandler,
                error: SslError,
            ) {
                if (BuildConfig.DEBUG) {
                    Log.w(LOG_TAG, "onReceivedSslError(proceeding in debug): ${error.primaryError} url=${error.url}")
                    handler.proceed()
                } else {
                    handler.cancel()
                }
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
        val initialUrl = resolveWebUrl(intent)
        if (BuildConfig.DEBUG) Log.i(LOG_TAG, "loading initial URL: $initialUrl")
        webView.loadUrl(initialUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (BuildConfig.DEBUG) {
            val overrideUrl = intent.getStringExtra(EXTRA_WEB_URL)?.takeIf { it.isNotBlank() }
            if (overrideUrl != null) {
                Log.i(LOG_TAG, "onNewIntent reloading web_url: $overrideUrl")
                webView.loadUrl(overrideUrl)
            }
        }
    }

    private fun resolveWebUrl(intent: Intent?): String {
        if (BuildConfig.DEBUG) {
            val overrideUrl = intent?.getStringExtra(EXTRA_WEB_URL)?.takeIf { it.isNotBlank() }
            if (overrideUrl != null) return overrideUrl
        }
        return BuildConfig.WEB_URL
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

        /** Page → native: open SAF folder picker for file transfer. */
        @JavascriptInterface
        fun pickFolder(requestId: String): Boolean {
            runOnUiThread {
                try {
                    pendingFolderRequestId = requestId
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                        addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
                    }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQ_FOLDER_PICKER)
                } catch (e: Exception) {
                    pendingFolderRequestId = null
                    notifyFolderPickError(requestId, e.message ?: "Could not open folder picker.")
                }
            }
            return true
        }

        /** Page → native: read a chunk from a SAF content URI as base64. */
        @JavascriptInterface
        fun readFileChunk(requestId: String, uriString: String, offset: Long, length: Int): String {
            return try {
                synchronized(this@MainActivity) {
                    val uri = Uri.parse(uriString)
                    if (readStreamUri != uriString || readStream == null || offset < readStreamOffset) {
                        try { readStream?.close() } catch (_: Exception) {}
                        readStream = contentResolver.openInputStream(uri)
                            ?: contentResolver.openAssetFileDescriptor(uri, "r")?.createInputStream()
                        readStreamUri = uriString
                        readStreamOffset = 0L
                    }
                    val input = readStream ?: return ""
                    if (offset > readStreamOffset) {
                        skipFully(input, offset - readStreamOffset)
                        readStreamOffset = offset
                    }
                    val buf = ByteArray(length.coerceIn(0, 512 * 1024))
                    var total = 0
                    while (total < buf.size) {
                        val r = input.read(buf, total, buf.size - total)
                        if (r <= 0) break
                        total += r
                        if (total >= length) break
                    }
                    if (total <= 0) {
                        ""
                    } else {
                        readStreamOffset += total.toLong()
                        Base64.encodeToString(buf, 0, total, Base64.NO_WRAP)
                    }
                }
            } catch (_: Exception) {
                synchronized(this@MainActivity) {
                    try { readStream?.close() } catch (_: Exception) {}
                    readStream = null
                    readStreamUri = null
                    readStreamOffset = 0L
                }
                ""
            }
        }

        /** Page → native: release any native state for a folder pick. */
        @JavascriptInterface
        fun releaseFolderPick(requestId: String) {
            synchronized(this@MainActivity) {
                try { readStream?.close() } catch (_: Exception) {}
                readStream = null
                readStreamUri = null
                readStreamOffset = 0L
            }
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
        if (requestCode == REQ_FOLDER_PICKER) {
            val reqId = pendingFolderRequestId
            pendingFolderRequestId = null
            if (reqId == null) return
            if (resultCode != RESULT_OK || data?.data == null) {
                notifyFolderPickCancelled(reqId)
                return
            }
            val treeUri = data.data!!
            try {
                val flags = (data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION))
                try { contentResolver.takePersistableUriPermission(treeUri, flags) } catch (_: Exception) {}
            } catch (_: Exception) {}
            Thread {
                try {
                    val result = collectFolderFiles(treeUri)
                    notifyFolderPicked(reqId, result.first, result.second.toString())
                } catch (e: Exception) {
                    notifyFolderPickError(reqId, e.message ?: "Could not read folder.")
                }
            }.start()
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

    private fun skipFully(input: java.io.InputStream, offset: Long) {
        var remaining = offset
        while (remaining > 0) {
            val skipped = input.skip(remaining)
            if (skipped > 0) {
                remaining -= skipped
                continue
            }
            val b = input.read()
            if (b == -1) break
            remaining -= 1
        }
    }

    private fun notifyFolderPickError(requestId: String, message: String) {
        notifyPage("onFolderPickError(${JSONObject.quote(requestId)}, ${JSONObject.quote(message)})")
    }

    private fun notifyFolderPickCancelled(requestId: String) {
        notifyPage("onFolderPickCancelled(${JSONObject.quote(requestId)})")
    }

    private fun notifyFolderPicked(requestId: String, rootName: String, filesJson: String) {
        notifyPage(
            "onFolderPicked(${JSONObject.quote(requestId)}, ${JSONObject.quote(rootName)}, ${JSONObject.quote(filesJson)})",
        )
    }

    private fun queryDocumentName(uri: Uri): String? {
        val projection = arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
        return contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
            val idx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) cursor.getString(idx) else null
        }
    }

    private fun collectFolderFiles(treeUri: Uri): Pair<String, JSONArray> {
        val rootDocId = DocumentsContract.getTreeDocumentId(treeUri)
        val rootName = queryDocumentName(
            DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocId),
        ) ?: "folder"
        val files = JSONArray()
        var total: Long = 0
        val stack = ArrayDeque<Pair<String, String>>() // (docId, prefix)
        stack.addLast(rootDocId to "")

        while (stack.isNotEmpty()) {
            val (docId, prefix) = stack.removeFirst()
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
            val projection = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE,
            )
            contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
                val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                while (cursor.moveToNext()) {
                    val childId = if (idIdx >= 0) cursor.getString(idIdx) else continue
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "file" else "file"
                    val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx) else null
                    val size = if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) cursor.getLong(sizeIdx) else 0L
                    val relPath = if (prefix.isEmpty()) name else "$prefix/$name"
                    if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        stack.addLast(childId to relPath)
                    } else {
                        if (files.length() >= MAX_FOLDER_FILES) {
                            throw IllegalStateException("Folder has too many files (max $MAX_FOLDER_FILES).")
                        }
                        total += size.coerceAtLeast(0)
                        if (total > MAX_FOLDER_TOTAL_BYTES) {
                            throw IllegalStateException("Folder is too large to send.")
                        }
                        val fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                        val obj = JSONObject()
                        obj.put("name", name)
                        obj.put("size", size.coerceAtLeast(0))
                        obj.put("path", relPath)
                        obj.put("uri", fileUri.toString())
                        files.put(obj)
                    }
                }
            }
        }

        if (files.length() == 0) {
            throw IllegalStateException("No files found in the selected folder.")
        }
        return Pair(rootName, files)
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
        private const val LOG_TAG = "HotMicWebView"
        private const val EXTRA_WEB_URL = "web_url"
        private const val BRIDGE_NAME = "HotMicAndroid"
        private const val REQ_MEDIA = 1000
        private const val REQ_NOTIFICATIONS = 1001
        private const val REQ_SCAN = 1002
        private const val REQ_FILE_CHOOSER = 1003
        private const val REQ_FOLDER_PICKER = 1004
        private const val MAX_FOLDER_FILES = 2000
        private const val MAX_FOLDER_TOTAL_BYTES = 2L * 1024L * 1024L * 1024L
    }
}
