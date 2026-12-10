package app.windm.desktop

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentLinkedQueue

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    appContext = applicationContext
    current = WeakReference(this)
    DownloadService.ensureChannel(this)
    window.decorView.setBackgroundColor(Color.parseColor("#202020"))
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false
    val root: View = findViewById(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = findWebView(findViewById(android.R.id.content))
        if (webView == null) {
          moveTaskToBack(true)
          return
        }
        webView.evaluateJavascript(
          "(function(){ return typeof window.__windmHandleBack === 'function' && window.__windmHandleBack() === true; })()"
        ) { result ->
          if (result != "true") {
            moveTaskToBack(true)
          }
        }
      }
    })

    // Links shared to WinDM or opened with it (magnet links, .torrent files) that started the app.
    if (savedInstanceState == null) takeIntent(intent)

    // Android 13+: notifications (download finished/failed, and the "Downloading…" notification) need the user's OK.
    // Ask first; the all-files prompt follows once that is answered.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
    } else {
      requestAllFilesAccessOnce()
    }
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == REQUEST_NOTIFICATIONS) requestAllFilesAccessOnce()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    takeIntent(intent)
  }

  override fun onResume() {
    super.onResume()
    inForeground = true
  }

  override fun onPause() {
    inForeground = false
    super.onPause()
  }

  /** Queue a shared link / magnet / .torrent and tell the page (it may not be loaded yet: it also asks on start). */
  private fun takeIntent(intent: Intent?) {
    val item = incomingFrom(intent) ?: return
    incoming.add(item)
    val webView = findWebView(findViewById(android.R.id.content)) ?: return
    webView.post {
      webView.evaluateJavascript("window.__windmIncoming && window.__windmIncoming()", null)
    }
  }

  /** "t\t<uri>" for a torrent (magnet or .torrent file), "l\t<url>" for any other link; null when nothing usable. */
  private fun incomingFrom(intent: Intent?): String? {
    intent ?: return null
    when (intent.action) {
      Intent.ACTION_VIEW -> {
        // A file:// link (older file managers) is a plain path for the engine; content:// stays a link it reads
        // through the content resolver.
        val uri = intent.data ?: return null
        val data = (if (uri.scheme == "file") uri.path else intent.dataString) ?: return null
        val isTorrent = data.startsWith("magnet:", true) ||
          intent.type == "application/x-bittorrent" ||
          data.substringBefore('?').endsWith(".torrent", true)
        return (if (isTorrent) "t\t" else "l\t") + data
      }
      Intent.ACTION_SEND -> {
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)
        if (!text.isNullOrBlank()) {
          // Apps share "Title https://…" or just the link: take the first link in the text.
          val link = LINK.find(text)?.value?.trimEnd('.', ',', ')', ']', '"', '\'') ?: return null
          return (if (link.startsWith("magnet:", true)) "t\t" else "l\t") + link
        }
        @Suppress("DEPRECATION")
        val stream = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return null
        return "t\t$stream"
      }
    }
    return null
  }

  private fun requestAllFilesAccessOnce() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
      val prefs = getSharedPreferences("windm_prefs", MODE_PRIVATE)
      if (!prefs.getBoolean("asked_all_files", false)) {
        prefs.edit().putBoolean("asked_all_files", true).apply()
        try {
          val intent = Intent(
            Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
            Uri.parse("package:$packageName")
          )
          startActivity(intent)
        } catch (_: Exception) {
          try {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
          } catch (_: Exception) {}
        }
      }
    }
  }

  private fun findWebView(view: View?): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        val found = findWebView(view.getChildAt(i))
        if (found != null) return found
      }
    }
    return null
  }

  companion object {
    private const val REQUEST_NOTIFICATIONS = 4702
    private val LINK = Regex("""(magnet:\?[^\s]+|https?://[^\s]+)""", RegexOption.IGNORE_CASE)
    private var appContext: Context? = null
    private var current: WeakReference<MainActivity>? = null
    private val incoming = ConcurrentLinkedQueue<String>()

    @Volatile
    private var inForeground = false

    /** Whether WinDM is on screen (notifications are only for when it isn't). */
    @JvmStatic
    fun isInForeground(): Boolean = inForeground

    /** Links waiting for the page, one per line ("t\t…" torrent, "l\t…" link), and forget them. */
    @JvmStatic
    fun takeIncoming(): String {
      val out = StringBuilder()
      while (true) {
        val item = incoming.poll() ?: break
        if (out.isNotEmpty()) out.append('\n')
        out.append(item)
      }
      return out.toString()
    }

    /**
     * Called by the engine (`android.rs`) about every 2 s while downloads run, and once with 0 when they stop.
     * Returns a notification button pressed since the last call ("pause_all"), or "".
     */
    @JvmStatic
    fun updateDownloads(active: Int, title: String, text: String, progress: Int): String {
      val ctx = appContext ?: return ""
      DownloadService.update(ctx, active, title, text, progress)
      return DownloadService.takeCommand() ?: ""
    }

    private fun launch(intent: Intent): Boolean {
      val activity = current?.get()
      return try {
        if (activity != null && !activity.isFinishing) {
          activity.startActivity(intent)
        } else {
          val ctx = appContext ?: return false
          ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        true
      } catch (_: ActivityNotFoundException) {
        false
      } catch (_: Exception) {
        false
      }
    }

    /** Encrypts a small secret with the Keystore key (`secure.rs`); null when the Keystore refused. */
    @JvmStatic
    fun protect(data: ByteArray): ByteArray? = SecureStore.encrypt(data)

    /** Decrypts what [protect] made; null when it can't (other key, damaged file). */
    @JvmStatic
    fun unprotect(data: ByteArray): ByteArray? = SecureStore.decrypt(data)

    /** The system share sheet for WinDM's own files (one path per line), handed over through the FileProvider. */
    @JvmStatic
    fun shareFiles(paths: String): Boolean {
      val ctx = appContext ?: return false
      return try {
        val uris = ArrayList<Uri>()
        val types = HashSet<String>()
        for (p in paths.split('\n').filter { it.isNotBlank() }) {
          val f = File(p)
          if (!f.isFile) continue
          uris.add(FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", f))
          types.add(MimeTypeMap.getSingleton().getMimeTypeFromExtension(f.extension.lowercase()) ?: "*/*")
        }
        if (uris.isEmpty()) return false
        val type = types.singleOrNull() ?: "*/*"
        val send = if (uris.size == 1) {
          Intent(Intent.ACTION_SEND).apply { putExtra(Intent.EXTRA_STREAM, uris[0]) }
        } else {
          Intent(Intent.ACTION_SEND_MULTIPLE).apply { putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris) }
        }
        send.type = type
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        launch(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
      } catch (_: Exception) {
        false
      }
    }

    /** Opens a web link in the browser. */
    @JvmStatic
    fun openUrl(url: String): Boolean = launch(Intent(Intent.ACTION_VIEW, Uri.parse(url)))

    /**
     * Opens a downloaded file with the app the user picks for its type, or (reveal, or a folder) the folder in the
     * Files app. Files are handed over through the app's FileProvider, never as file:// links.
     */
    @JvmStatic
    fun openFile(path: String, reveal: Boolean): Boolean {
      val ctx = appContext ?: return false
      val file = File(path)
      if (reveal || file.isDirectory) {
        val dir = if (file.isDirectory) file else (file.parentFile ?: return false)
        return openFolder(dir)
      }
      return try {
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", file)
        val ext = file.extension.lowercase()
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "*/*"
        val view = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, mime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        launch(Intent.createChooser(view, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) || openFolder(file.parentFile ?: return false)
      } catch (_: Exception) {
        false
      }
    }

    /**
     * The folder itself in a files app; the Downloads screen only as the last resort. A generic "view this folder"
     * request is taken by apps that ignore the folder and show their own start page, and Samsung My Files' launch
     * action didn't open the folder either (device tests 2026-12-10). The system Files app (DocumentsUI) does open a
     * folder given as a document link, so it goes first, by name; the route taken is logged ("WinDM" tag).
     */
    private fun openFolder(dir: File): Boolean {
      val abs = dir.absolutePath
      @Suppress("DEPRECATION")
      val root = Environment.getExternalStorageDirectory().absolutePath
      if (abs == root || abs.startsWith("$root/")) {
        val rel = abs.removePrefix(root).trimStart('/')
        val uri = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:$rel")
        fun view(pkg: String?) = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, DocumentsContract.Document.MIME_TYPE_DIR)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          if (pkg != null) setPackage(pkg)
        }
        for (pkg in listOf("com.google.android.documentsui", "com.android.documentsui")) {
          if (launch(view(pkg))) return logged("documentsui $pkg", abs)
        }
        val samsung = Intent("samsung.myfiles.intent.action.LAUNCH_MY_FILES").apply {
          putExtra("samsung.myfiles.intent.extra.START_PATH", abs)
        }
        if (launch(samsung)) return logged("samsung my files", abs)
        if (launch(view(null))) return logged("any files app", abs)
      }
      return launch(Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)) && logged("downloads screen", abs)
    }

    private fun logged(route: String, path: String): Boolean {
      android.util.Log.i("WinDM", "open folder via $route: $path")
      return true
    }

    @JvmStatic
    fun readContentUri(uriStr: String): ByteArray? {
      return try {
        appContext?.contentResolver?.openInputStream(Uri.parse(uriStr))?.use { it.readBytes() }
      } catch (_: Exception) {
        null
      }
    }

    /**
     * Joins a video-only and an audio-only MP4/M4A into one MP4 without re-encoding (YouTube's adaptive streams).
     * Samples are written in time order across both tracks (interleaved), so players can start before the end of the
     * file; the buffer is sized from the streams' own largest sample; the video's rotation is kept. A half-written
     * file is deleted on failure. Returns null when done, else the error.
     */
    @JvmStatic
    fun muxMp4(videoPath: String, audioPath: String, outPath: String): String? {
      val video = android.media.MediaExtractor()
      val audio = android.media.MediaExtractor()
      var muxer: android.media.MediaMuxer? = null
      var started = false
      var ok = false
      return try {
        video.setDataSource(videoPath)
        audio.setDataSource(audioPath)
        fun pick(ext: android.media.MediaExtractor, prefix: String): Pair<Int, android.media.MediaFormat>? {
          for (i in 0 until ext.trackCount) {
            val fmt = ext.getTrackFormat(i)
            if (fmt.getString(android.media.MediaFormat.KEY_MIME)?.startsWith(prefix) == true) return i to fmt
          }
          return null
        }
        val (vTrack, vFormat) = pick(video, "video/") ?: return "No video track in the video file"
        val (aTrack, aFormat) = pick(audio, "audio/") ?: return "No sound track in the audio file"
        video.selectTrack(vTrack)
        audio.selectTrack(aTrack)
        fun maxInput(f: android.media.MediaFormat) =
          if (f.containsKey(android.media.MediaFormat.KEY_MAX_INPUT_SIZE)) f.getInteger(android.media.MediaFormat.KEY_MAX_INPUT_SIZE) else 0
        val bufSize = maxOf(maxInput(vFormat), maxInput(aFormat), 4 * 1024 * 1024)
        val buf = java.nio.ByteBuffer.allocateDirect(bufSize)
        muxer = android.media.MediaMuxer(outPath, android.media.MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        if (vFormat.containsKey("rotation-degrees")) muxer.setOrientationHint(vFormat.getInteger("rotation-degrees"))
        val outV = muxer.addTrack(vFormat)
        val outA = muxer.addTrack(aFormat)
        muxer.start()
        started = true
        val info = android.media.MediaCodec.BufferInfo()
        var vDone = false
        var aDone = false
        while (!vDone || !aDone) {
          // The track whose next sample comes first goes next.
          val useVideo = when {
            vDone -> false
            aDone -> true
            else -> video.sampleTime <= audio.sampleTime
          }
          val ext = if (useVideo) video else audio
          buf.clear()
          val size = ext.readSampleData(buf, 0)
          if (size < 0) {
            if (useVideo) vDone = true else aDone = true
            continue
          }
          info.offset = 0
          info.size = size
          info.presentationTimeUs = ext.sampleTime
          info.flags = if (ext.sampleFlags and android.media.MediaExtractor.SAMPLE_FLAG_SYNC != 0) android.media.MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
          muxer.writeSampleData(if (useVideo) outV else outA, buf, info)
          ext.advance()
        }
        // Finishing the file can fail too (it writes the index): part of the result, so inside the try.
        started = false
        muxer.stop()
        ok = true
        null
      } catch (e: Exception) {
        e.message ?: e.toString()
      } finally {
        try { if (started) muxer?.stop() } catch (_: Exception) {}
        try { muxer?.release() } catch (_: Exception) {}
        try { video.release() } catch (_: Exception) {}
        try { audio.release() } catch (_: Exception) {}
        if (!ok) try { File(outPath).delete() } catch (_: Exception) {}
      }
    }
  }
}
