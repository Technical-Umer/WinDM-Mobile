package app.windm.desktop

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

/**
 * Keeps WinDM's process alive while something downloads: Android stops background apps after a short while, which
 * cut downloads off as soon as the user switched apps. Runs as a foreground service with an ongoing "Downloading…"
 * notification and holds a partial wake lock and a Wi-Fi lock until the Rust engine says nothing is downloading.
 *
 * The engine drives it through [MainActivity.updateDownloads] (JNI, `android.rs`).
 */
class DownloadService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // "Pause all" on the notification: the engine picks it up with its next update (MainActivity.updateDownloads).
    if (intent?.action == ACTION_PAUSE_ALL) {
      pendingCommand = "pause_all"
      // Started only to take the tap (the download job keeps things alive on Android 14+): don't linger.
      if (!running) stopSelf(startId)
      return START_NOT_STICKY
    }
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Downloading"
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: ""
    val progress = intent?.getIntExtra(EXTRA_PROGRESS, -1) ?: -1
    val notification = build(this, title, text, progress)
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification,
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
      )
    } catch (_: Exception) {
      // Not allowed right now (e.g. started while the app was in the background on Android 12+): downloads still
      // run while the process lives, just without the guarantee.
      stopSelf()
      return START_NOT_STICKY
    }
    running = true
    acquireLocks()
    return START_NOT_STICKY
  }

  /** Android 15+: a dataSync service gets about 6 hours a day. Stop cleanly instead of crashing the app. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    releaseLocks()
    super.onDestroy()
  }

  @SuppressLint("WakelockTimeout")
  private fun acquireLocks() {
    if (wakeLock == null) {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WinDM:downloads").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
    if (wifiLock == null) {
      val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      @Suppress("DEPRECATION")
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
      wifiLock = wm.createWifiLock(mode, "WinDM:downloads").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
  }

  private fun releaseLocks() {
    try { wakeLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) {}
    try { wifiLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) {}
    wakeLock = null
    wifiLock = null
  }

  companion object {
    const val CHANNEL_ID = "windm_downloads"
    const val NOTIFICATION_ID = 4701
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_PROGRESS = "progress"
    const val ACTION_PAUSE_ALL = "app.windm.desktop.PAUSE_ALL"

    @Volatile
    var running = false

    /** A notification button pressed since the engine last asked ("pause_all"), or null. */
    @Volatile
    private var pendingCommand: String? = null

    fun takeCommand(): String? {
      val c = pendingCommand
      pendingCommand = null
      return c
    }

    fun ensureChannel(ctx: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
          val ch = NotificationChannel(CHANNEL_ID, "Active downloads", NotificationManager.IMPORTANCE_LOW)
          ch.description = "Shows while WinDM is downloading, so Android keeps the downloads running"
          ch.setShowBadge(false)
          nm.createNotificationChannel(ch)
        }
      }
    }

    fun build(ctx: Context, title: String, text: String, progress: Int): Notification {
      ensureChannel(ctx)
      val open = Intent(ctx, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      val pending = PendingIntent.getActivity(
        ctx, 0, open,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val b = NotificationCompat.Builder(ctx, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(title)
        .setContentText(text)
        .setContentIntent(pending)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      if (progress in 0..100) b.setProgress(100, progress, false) else b.setProgress(0, 0, true)
      val pause = PendingIntent.getService(
        ctx, 1, Intent(ctx, DownloadService::class.java).setAction(ACTION_PAUSE_ALL),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      b.addAction(android.R.drawable.ic_media_pause, "Pause all", pause)
      return b.build()
    }

    /**
     * Start, update or stop what keeps downloads alive. `active` = number of running downloads. Android 14+ with
     * WinDM on screen: a user-initiated data transfer job ([DownloadJobService], no daily limit); otherwise this
     * foreground service.
     */
    @SuppressLint("MissingPermission")
    fun update(ctx: Context, active: Int, title: String, text: String, progress: Int) {
      val jobs = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
      if (active <= 0) {
        if (jobs && DownloadJobService.active) DownloadJobService.finish(ctx)
        if (running) {
          try { ctx.stopService(Intent(ctx, DownloadService::class.java)) } catch (_: Exception) {}
        }
        return
      }
      if (jobs) DownloadJobService.remember(title, text, progress)
      if (running || (jobs && DownloadJobService.running)) {
        // Already kept alive: just refresh the notification (the job and the service share its id).
        try {
          if (NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
            NotificationManagerCompat.from(ctx).notify(NOTIFICATION_ID, build(ctx, title, text, progress))
          }
        } catch (_: Exception) {}
        return
      }
      if (jobs && DownloadJobService.active) return // asked for, starting
      if (jobs && MainActivity.isInForeground() && DownloadJobService.start(ctx, title, text, progress)) return
      val intent = Intent(ctx, DownloadService::class.java).apply {
        putExtra(EXTRA_TITLE, title)
        putExtra(EXTRA_TEXT, text)
        putExtra(EXTRA_PROGRESS, progress)
      }
      try {
        androidx.core.content.ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
        // ForegroundServiceStartNotAllowedException (app in the background on Android 12+): try again next tick.
      }
    }
  }
}
