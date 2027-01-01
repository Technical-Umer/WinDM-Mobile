package app.windm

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
import android.os.SystemClock
import android.provider.DocumentsContract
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
import androidx.lifecycle.Lifecycle
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentLinkedQueue

open class MainActivity : TauriActivity() {
  /** Android ended the web page engine: the page is dead until this screen is built again (see pageGone). */
  private var pageLost = false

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

    // Notifications (Android 13+) and storage (Android 10 and older only: newer ones let WinDM
    // write into Download without asking). No "All files access" any more.
    askPermissions()
  }

  private fun askPermissions() {
    val wanted = buildList {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q) add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
    }.filter { ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED }
    if (wanted.isNotEmpty()) requestPermissions(wanted.toTypedArray(), REQUEST_PERMISSIONS)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    takeIntent(intent)
  }

  /**
   * Android ended the web page engine, to free memory or because it crashed. Left alone, it then closes the whole app,
   * and the downloads with it. Only the page is lost: this screen is built again with a new page, the engine keeps
   * going. Behind another app or the browser, that waits until WinDM's screen is in front: the memory stays free, and
   * the browser, which builds its own page again at that moment, doesn't have to share the phone's attention.
   * Called by the generated RustWebViewClient (.cargo/config.toml).
   *
   * @return false for a page that keeps ending the engine (4 times in a minute): Android closes the app.
   */
  fun pageGone(webView: WebView): Boolean {
    val now = SystemClock.elapsedRealtime()
    pagesLost.removeAll { now - it > 60_000 }
    if (pagesLost.size >= 3) return false
    pagesLost.add(now)
    pageLost = true
    // Destroyed but not removed: the engine's progress messages to a removed view would be kept until it shows again.
    webView.destroy()
    if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) recreate()
    return true
  }

  override fun onResume() {
    super.onResume()
    inForeground = true
    if (pageLost) {
      recreate()
      return
    }
    redraw()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) redraw()
  }

  /**
   * Makes WinDM's page draw again when its screen comes back. When the browser had a task of its own, WinDM's screen
   * sometimes came back blank (3 of 24 returns, device test 2026-12-27): the page was there (taps worked) but not
   * drawn. Hiding and showing the WebView in the same frame makes it draw, without a flash.
   */
  private fun redraw() {
    val webView = findWebView(findViewById(android.R.id.content)) ?: return
    // The page's viewport tag counts (Settings › Appearance › Size lays the page out narrower and shows it bigger,
    // theme.ts viewportZoom); WinDM's page asks for width=device-width, so nothing else changes.
    if (!webView.settings.useWideViewPort) webView.settings.useWideViewPort = true
    webView.post {
      webView.visibility = View.INVISIBLE
      webView.visibility = View.VISIBLE
      webView.invalidate()
    }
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

  private fun findWebView(view: View?): WebView? {
    if (pageLost) return null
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
    private const val REQUEST_PERMISSIONS = 4702
    private val LINK = Regex("""(magnet:\?[^\s]+|https?://[^\s]+)""", RegexOption.IGNORE_CASE)
    private var appContext: Context? = null
    private var current: WeakReference<MainActivity>? = null
    /** When the page was lost, within the last minute (see pageGone); outlives the screen that is built again. */
    private val pagesLost = mutableListOf<Long>()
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

    /**
     * A short message over whatever is on screen (the engine, `android::toast`): what became of a video caught in
     * WinDM's browser, which covers WinDM's own page.
     */
    @JvmStatic
    fun toast(text: String) {
      val ctx = appContext ?: return
      android.os.Handler(android.os.Looper.getMainLooper()).post {
        android.widget.Toast.makeText(ctx, text, android.widget.Toast.LENGTH_LONG).show()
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

    /** Adds finished files (one path per line) to Android's media index, so the Files and Gallery apps show them. */
    @JvmStatic
    fun scanFiles(paths: String) {
      val ctx = appContext ?: return
      val list = paths.split('\n').filter { it.isNotBlank() }.toTypedArray()
      if (list.isNotEmpty()) android.media.MediaScannerConnection.scanFile(ctx, list, null, null)
    }

    /** Opens a web link in the browser. */
    @JvmStatic
    fun openUrl(url: String): Boolean = launch(Intent(Intent.ACTION_VIEW, Uri.parse(url)))

    /** Downloads the in-app browser caught, one JSON object per line, waiting for the engine (`android.rs`). */
    private val captured = ConcurrentLinkedQueue<String>()

    /** The in-app browser caught a download (`BrowserActivity`). */
    @JvmStatic
    fun capture(json: String) {
      captured.add(json)
    }

    /** Caught downloads since the last call, one JSON object per line, and forget them. Called by the engine. */
    @JvmStatic
    fun takeCaptured(): String {
      val out = StringBuilder()
      while (true) {
        val item = captured.poll() ?: break
        if (out.isNotEmpty()) out.append('\n')
        out.append(item)
      }
      return out.toString()
    }

    /**
     * Clears what WinDM's browser keeps: cookies, the page cache, site storage and saved HTTP logins. WinDM's own page
     * (tauri.localhost) keeps its storage: some of WinDM's own choices live there. No list of visited pages is ever
     * kept, so there's no history to clear. Runs on the main thread; returns at once.
     */
    @JvmStatic
    fun clearBrowserData(): Boolean {
      val ctx = appContext ?: return false
      android.os.Handler(android.os.Looper.getMainLooper()).post {
        android.webkit.CookieManager.getInstance().removeAllCookies(null)
        android.webkit.CookieManager.getInstance().flush()
        android.webkit.WebStorage.getInstance().getOrigins { origins ->
          for (origin in (origins ?: emptyMap<String, Any>()).keys) {
            if (!origin.toString().contains("tauri.localhost")) android.webkit.WebStorage.getInstance().deleteOrigin(origin.toString())
          }
        }
        @Suppress("DEPRECATION")
        android.webkit.WebViewDatabase.getInstance(ctx).clearHttpAuthUsernamePassword()
        try {
          val w = WebView(ctx)
          w.clearCache(true)
          w.destroy()
        } catch (_: Exception) {}
      }
      return true
    }

    /** Opens WinDM's own browser (`BrowserActivity`), at `url` when it isn't empty. */
    @JvmStatic
    fun openBrowser(url: String): Boolean {
      val ctx = current?.get() ?: appContext ?: return false
      return launch(Intent(ctx, BrowserActivity::class.java).putExtra(BrowserActivity.EXTRA_URL, url))
    }

    /**
     * A magnet or .torrent link from the in-app browser: queued like a shared one, and WinDM comes back to the front
     * with Add torrent (the browser closes, but remembers its page).
     */
    @JvmStatic
    fun offerTorrent(from: android.app.Activity, url: String) {
      incoming.add("t\t$url")
      from.startActivity(Intent(from, HomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
      val main = current?.get() ?: return
      val webView = main.findWebView(main.findViewById(android.R.id.content)) ?: return
      webView.postDelayed({ webView.evaluateJavascript("window.__windmIncoming && window.__windmIncoming()", null) }, 300)
    }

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
        // One file as both (a stream with its sound, repackaged as MP4: HLS gives TS or fMP4): its sound is optional,
        // since some clips (Reddit) have none.
        val aPick = pick(audio, "audio/")
        if (aPick == null && audioPath != videoPath) return "No sound track in the audio file"
        video.selectTrack(vTrack)
        aPick?.let { audio.selectTrack(it.first) }
        fun maxInput(f: android.media.MediaFormat) =
          if (f.containsKey(android.media.MediaFormat.KEY_MAX_INPUT_SIZE)) f.getInteger(android.media.MediaFormat.KEY_MAX_INPUT_SIZE) else 0
        val bufSize = maxOf(maxInput(vFormat), aPick?.let { maxInput(it.second) } ?: 0, 4 * 1024 * 1024)
        val buf = java.nio.ByteBuffer.allocateDirect(bufSize)
        muxer = android.media.MediaMuxer(outPath, android.media.MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        if (vFormat.containsKey("rotation-degrees")) muxer.setOrientationHint(vFormat.getInteger("rotation-degrees"))
        val outV = muxer.addTrack(vFormat)
        val outA = aPick?.let { muxer.addTrack(it.second) } ?: -1
        muxer.start()
        started = true
        val info = android.media.MediaCodec.BufferInfo()
        var vDone = false
        var aDone = aPick == null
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
