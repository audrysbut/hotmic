package com.hotmic.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.lang.ref.WeakReference

/**
 * Keeps a HotMic call alive while the app is backgrounded.
 *
 * The WebView (and its WebRTC) lives in the Activity, so this service exists
 * to protect the *process*: foreground notification, partial wake lock (CPU
 * survives screen-off), high-perf Wi-Fi lock, and voice-call audio focus.
 * Notification actions reach the page through the attached Activity's JS
 * bridge — mute/hang-up are executed by the web app itself so there is a
 * single source of truth for call state.
 *
 * Lifecycle: started when the page reports callStateChanged(active=true),
 * stopped on hang-up, on callStateChanged(false), or when the Activity is
 * destroyed (which kills the WebView and the call with it).
 */
class CallService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var focusRequest: AudioFocusRequest? = null
    private var muted = false
    private var code = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_MUTE -> activity()?.notifyPage("toggleMute()")
            ACTION_HANGUP -> {
                activity()?.notifyPage("hangUp()")
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_UPDATE -> {
                muted = intent.getBooleanExtra(EXTRA_MUTED, muted)
            }
            else -> {
                // Fresh start from the page's callStateChanged(true, …).
                code = intent?.getStringExtra(EXTRA_CODE) ?: code
                muted = intent?.getBooleanExtra(EXTRA_MUTED, muted) ?: muted
                startForeground(NOTIF_ID, buildNotification())
                acquireLocks()
                requestAudioFocus()
                return START_NOT_STICKY
            }
        }
        notificationManager().notify(NOTIF_ID, buildNotification())
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        wifiLock?.let { if (it.isHeld) it.release() }
        wifiLock = null
        focusRequest?.let {
            audioManager().abandonAudioFocusRequest(it)
        }
        focusRequest = null
        notificationManager().cancel(NOTIF_ID)
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val mute = actionPending(1, ACTION_MUTE)
        val hangup = actionPending(3, ACTION_HANGUP)

        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(if (muted) R.drawable.ic_stat_mic_off else R.drawable.ic_stat_mic)
            .setContentTitle("HotMic")
            .setContentText(
                if (muted) "In channel $code · muted" else "In channel $code · live",
            )
            .setContentIntent(openApp)
            .setOngoing(true)
            .setShowWhen(false)
            .addAction(
                Notification.Action.Builder(
                    if (muted) R.drawable.ic_stat_mic_off else R.drawable.ic_stat_mic,
                    if (muted) "Unmute" else "Mute",
                    mute,
                ).build(),
            )
            .addAction(
                Notification.Action.Builder(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Hang up",
                    hangup,
                ).build(),
            )
            .build()
    }

    private fun actionPending(requestCode: Int, action: String): PendingIntent =
        PendingIntent.getService(
            this,
            requestCode,
            Intent(this, CallService::class.java).setAction(action),
            PendingIntent.FLAG_IMMUTABLE,
        )

    private fun createChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Ongoing call",
            NotificationManager.IMPORTANCE_LOW,
        ).apply { setShowBadge(false) }
        notificationManager().createNotificationChannel(channel)
    }

    private fun acquireLocks() {
        if (wakeLock == null) {
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hotmic:call")
                .apply {
                    setReferenceCounted(false)
                    acquire()
                }
        }
        if (wifiLock == null) {
            val wm = applicationContext.getSystemService(WIFI_SERVICE) as WifiManager
            @Suppress("DEPRECATION") // WIFI_MODE_FULL_HIGH_PERF is gone but still honored
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "hotmic:call")
                .apply {
                    setReferenceCounted(false)
                    acquire()
                }
        }
    }

    private fun requestAudioFocus() {
        if (focusRequest != null) return
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            .build()
        if (audioManager().requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            focusRequest = request
        }
    }

    private fun audioManager(): AudioManager =
        getSystemService(AUDIO_SERVICE) as AudioManager

    private fun notificationManager(): NotificationManager =
        getSystemService(NOTIFICATION_SERVICE) as NotificationManager

    companion object {
        private const val CHANNEL_ID = "hotmic-call"
        private const val NOTIF_ID = 1

        const val ACTION_MUTE = "com.hotmic.app.action.MUTE"
        const val ACTION_HANGUP = "com.hotmic.app.action.HANGUP"
        private const val ACTION_UPDATE = "com.hotmic.app.action.UPDATE"
        private const val EXTRA_CODE = "code"
        private const val EXTRA_MUTED = "muted"

        @Volatile
        var isRunning = false
            private set

        private var activityRef: WeakReference<MainActivity>? = null

        fun attachActivity(activity: MainActivity) {
            activityRef = WeakReference(activity)
        }

        fun detachActivity(activity: MainActivity) {
            if (activityRef?.get() === activity) activityRef = null
        }

        private fun activity(): MainActivity? = activityRef?.get()

        /** Called by the page (via the bridge) when a call starts. */
        fun start(context: Context, code: String, muted: Boolean) {
            val intent = Intent(context, CallService::class.java)
                .putExtra(EXTRA_CODE, code)
                .putExtra(EXTRA_MUTED, muted)
            context.startForegroundService(intent)
        }

        /** Called by the page when the call ends (or hang-up was pressed). */
        fun stop(context: Context) {
            context.stopService(Intent(context, CallService::class.java))
        }

        /** Refresh the ongoing notification after a state change (mute). */
        fun update(context: Context, muted: Boolean) {
            if (!isRunning) return
            val intent = Intent(context, CallService::class.java)
                .setAction(ACTION_UPDATE)
                .putExtra(EXTRA_MUTED, muted)
            context.startService(intent)
        }

        /**
         * Re-post the ongoing notification without changing state — needed
         * when POST_NOTIFICATIONS was granted *after* the service started
         * (Android 13+ drops a notification posted without permission and
         * nothing re-posts it on its own).
         */
        fun refresh(context: Context) {
            if (!isRunning) return
            context.startService(
                Intent(context, CallService::class.java).setAction(ACTION_UPDATE),
            )
        }
    }
}
