package app.windm

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceResponse
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

/**
 * WinDM's own browser (owner, 2026-12-11): a page where you click through countdowns, captchas or a site's own
 * Download button, and WinDM catches the download with the page's cookies, browser name and address.
 *
 * Android's WebView, so the Chromium engine Chrome uses, in a screen of its own. Pages get no bridge into WinDM: no
 * JavaScript interface, and they aren't the Tauri WebView, so a page can't reach WinDM's commands. A caught download
 * goes into `MainActivity.capture` as one JSON line; the engine picks it up within a second (`android.rs`).
 *
 * Videos (owner, 2026-12-24): while a page plays a video, its stream requests (HLS .m3u8, DASH .mpd, MP4 files) are
 * noted, and a "Download video" button appears. It hands the latest of them, with the page's cookies, to the engine
 * (`sites::caught_doc`), which picks the best quality. This is how Instagram, Facebook and TikTok videos download:
 * their pages need a login or block apps, but what the page plays is the video.
 */
class BrowserActivity : AppCompatActivity() {
  private lateinit var web: WebView
  private lateinit var address: EditText
  private lateinit var progress: ProgressBar
  private lateinit var back: TextView
  private lateinit var forward: TextView
  private lateinit var reload: TextView
  private lateinit var videoButton: TextView

  /** Stream requests the page made, by link (without byte ranges), with when each was last asked for. */
  private val media = LinkedHashMap<String, Long>()

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(BG)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(BG)
    }

    // ← → ⟳ [ address ] ✕
    val bar = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(4), dp(6), dp(4), dp(6))
      setBackgroundColor(BAR)
    }
    back = glyph("←", "Back") { if (web.canGoBack()) web.goBack() }
    forward = glyph("→", "Forward") { if (web.canGoForward()) web.goForward() }
    reload = glyph("⟳", "Reload") { if (progress.visibility == View.VISIBLE) web.stopLoading() else web.reload() }
    address = EditText(this).apply {
      setSingleLine()
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
      imeOptions = EditorInfo.IME_ACTION_GO
      hint = "Search or type a link"
      setHintTextColor(TEXT2)
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      setSelectAllOnFocus(true)
      background = GradientDrawable().apply {
        cornerRadius = dp(20).toFloat()
        setColor(FIELD)
      }
      setPadding(dp(14), dp(8), dp(14), dp(8))
      setOnEditorActionListener { _, action, _ ->
        if (action == EditorInfo.IME_ACTION_GO || action == EditorInfo.IME_ACTION_DONE) {
          go(text.toString())
          true
        } else false
      }
    }
    val close = glyph("✕", "Close the browser") { finish() }
    bar.addView(back)
    bar.addView(forward)
    bar.addView(reload)
    bar.addView(address, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(dp(4), 0, dp(4), 0) })
    bar.addView(close)

    progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
      max = 100
      progressTintList = android.content.res.ColorStateList.valueOf(ACCENT)
      progressBackgroundTintList = android.content.res.ColorStateList.valueOf(BAR)
      visibility = View.GONE
    }

    web = WebView(this)
    web.setBackgroundColor(Color.WHITE)
    web.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      databaseEnabled = true
      loadWithOverviewMode = true
      useWideViewPort = true
      builtInZoomControls = true
      displayZoomControls = false
      setSupportMultipleWindows(false) // target="_blank" opens here
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      // Chrome's own browser name: some sites refuse pages they see in a WebView ("; wv").
      userAgentString = userAgentString.replace("; wv)", ")")
    }
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = leave(request.url)

      // On WebView's own thread, for every request the page makes: only looked at, never changed or answered.
      override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        mediaLink(request.url)?.let { noteMedia(it) }
        return null
      }

      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        synchronized(media) { media.clear() }
        videoButton.visibility = View.GONE
        showUrl(url)
        progress.visibility = View.VISIBLE
        reload.text = "✕"
        reload.contentDescription = "Stop"
      }

      override fun onPageFinished(view: WebView, url: String) {
        showUrl(url)
        progress.visibility = View.GONE
        reload.text = "⟳"
        reload.contentDescription = "Reload"
        updateArrows()
        CookieManager.getInstance().flush()
      }
    }
    web.webChromeClient = object : WebChromeClient() {
      override fun onProgressChanged(view: WebView, newProgress: Int) {
        progress.progress = newProgress
      }
    }
    web.setDownloadListener { url, userAgent, contentDisposition, mimeType, contentLength -> catchDownload(url, userAgent, contentDisposition, mimeType, contentLength) }

    root.addView(bar, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    root.addView(progress, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(2)))
    videoButton = TextView(this).apply {
      text = "⬇  Download video"
      contentDescription = "Download the video this page is playing"
      setTextColor(Color.parseColor("#0b1a2a"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      typeface = android.graphics.Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      setPadding(dp(18), dp(12), dp(18), dp(12))
      background = GradientDrawable().apply {
        cornerRadius = dp(24).toFloat()
        setColor(ACCENT)
      }
      elevation = dp(6).toFloat()
      visibility = View.GONE
      isClickable = true
      isFocusable = true
      setOnClickListener { sendVideo() }
    }
    val page = FrameLayout(this)
    page.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    page.addView(videoButton, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { setMargins(dp(16), dp(16), dp(16), dp(20)) })
    root.addView(page, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
    setContentView(root)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (web.canGoBack()) web.goBack() else finish()
      }
    })

    if (savedInstanceState != null) {
      web.restoreState(savedInstanceState)
    } else {
      val start = intent.getStringExtra(EXTRA_URL).orEmpty()
      if (start.isNotBlank()) go(start) else address.requestFocus()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    web.saveState(outState)
  }

  override fun onPause() {
    CookieManager.getInstance().flush()
    super.onPause()
  }

  override fun onDestroy() {
    web.stopLoading()
    web.destroy()
    super.onDestroy()
  }

  /** A link, or words to search for. */
  private fun go(text: String) {
    val t = text.trim()
    if (t.isEmpty()) return
    val url = when {
      t.startsWith("http://", true) || t.startsWith("https://", true) -> t
      t.startsWith("magnet:", true) -> {
        leave(Uri.parse(t))
        return
      }
      !t.contains(' ') && t.contains('.') -> "https://$t"
      else -> "https://www.google.com/search?q=" + Uri.encode(t)
    }
    (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(address.windowToken, 0)
    address.clearFocus()
    web.loadUrl(url)
  }

  /**
   * Whether a link leaves the page: magnets go to WinDM's Add torrent; app links (intent:, market:, mailto: …) to the
   * app that takes them; http(s) stays here.
   */
  private fun leave(uri: Uri): Boolean {
    val scheme = uri.scheme?.lowercase() ?: return true
    if (scheme == "http" || scheme == "https") return false
    if (scheme == "magnet") {
      MainActivity.offerTorrent(this, uri.toString())
      return true
    }
    try {
      val intent = if (scheme == "intent") Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, uri)
      intent.addCategory(Intent.CATEGORY_BROWSABLE)
      intent.component = null
      intent.selector = null
      startActivity(intent)
    } catch (_: Exception) {
      // No app for it: an intent: link may name a web page to use instead.
      if (scheme == "intent") {
        val fallback = try {
          Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url")
        } catch (_: Exception) {
          null
        }
        if (fallback != null && (fallback.startsWith("https://") || fallback.startsWith("http://"))) web.loadUrl(fallback)
      }
    }
    return true
  }

  /** The page started a download: WinDM takes it with the page's session (cookies, browser name, address). */
  private fun catchDownload(url: String, userAgent: String?, contentDisposition: String?, mimeType: String?, contentLength: Long) {
    if (!url.startsWith("http://", true) && !url.startsWith("https://", true)) {
      // blob: / data: files are made inside the page: there's no link to download again.
      toast("This site makes the file inside the page, so WinDM can't download it.")
      return
    }
    val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
    val isTorrent = mimeType == "application/x-bittorrent" || name.endsWith(".torrent", true)
    if (isTorrent) {
      MainActivity.offerTorrent(this, url)
      return
    }
    val item = JSONObject().apply {
      put("url", url)
      put("name", name)
      CookieManager.getInstance().getCookie(url)?.let { put("cookie", it) }
      web.url?.takeIf { it.startsWith("http") }?.let { put("referrer", it) }
      (userAgent ?: web.settings.userAgentString)?.let { put("userAgent", it) }
      if (contentLength > 0) put("size", contentLength)
      mimeType?.takeIf { it.isNotBlank() }?.let { put("mime", it) }
    }
    MainActivity.capture(item.toString())
    toast("WinDM: downloading ${shortName(name)}")
  }

  /**
   * A request that is a video stream or file: HLS / DASH playlists, and MP4 / WebM files (also TikTok's, which name
   * their type in the query). Byte-range parameters (Instagram, Facebook) are removed: the link without them is the
   * whole track. Pieces of a stream (.ts, .m4s) aren't: their playlist is.
   */
  private fun mediaLink(uri: Uri): String? {
    val scheme = uri.scheme?.lowercase()
    if (scheme != "https" && scheme != "http") return null
    val path = uri.path?.lowercase() ?: return null
    val video = path.endsWith(".m3u8") || path.endsWith(".mpd") || path.endsWith(".mp4") || path.endsWith(".m4v") || path.endsWith(".webm") || path.endsWith(".mov") || path.endsWith(".m4a") ||
      uri.getQueryParameter("mime_type")?.startsWith("video_") == true
    if (!video) return null
    val names = try { uri.queryParameterNames } catch (_: Exception) { return uri.toString() }
    if ("bytestart" !in names && "byteend" !in names) return uri.toString()
    val b = uri.buildUpon().clearQuery()
    for (n in names) if (n != "bytestart" && n != "byteend") for (v in uri.getQueryParameters(n)) b.appendQueryParameter(n, v)
    return b.build().toString()
  }

  private fun noteMedia(link: String) {
    val first = synchronized(media) {
      media.remove(link)
      media[link] = System.currentTimeMillis()
      while (media.size > 40) media.remove(media.keys.first())
      media.size == 1
    }
    if (first) runOnUiThread { videoButton.visibility = View.VISIBLE }
  }

  /** "Download video": the page's latest stream requests (newest first) go to the engine, which picks one. */
  private fun sendVideo() {
    val page = web.url?.takeIf { it.startsWith("http") } ?: return
    val links = synchronized(media) { media.entries.sortedByDescending { it.value }.take(12).map { it.key } }
    if (links.isEmpty()) return
    val cookies = CookieManager.getInstance()
    val items = org.json.JSONArray()
    for (l in links) items.put(JSONObject().apply {
      put("url", l)
      cookies.getCookie(l)?.let { put("cookie", it) }
    })
    val item = JSONObject().apply {
      put("url", page)
      web.title?.takeIf { it.isNotBlank() }?.let { put("name", it) }
      cookies.getCookie(page)?.let { put("cookie", it) }
      put("referrer", page)
      put("userAgent", web.settings.userAgentString)
      put("media", items)
    }
    MainActivity.capture(item.toString())
    toast("WinDM: getting the video…")
  }

  /** The first 3 words of a file name, with its extension (owner, 2026-12-25: names stay short everywhere). */
  private fun shortName(name: String): String {
    val dot = name.lastIndexOf('.')
    val ext = if (dot > 0 && name.length - dot <= 6 && !name.substring(dot).contains(' ')) name.substring(dot) else ""
    val words = (if (ext.isEmpty()) name else name.substring(0, dot)).split(Regex("[\\s_]+")).filter { it.isNotEmpty() }
    return if (words.size <= 3) name else words.take(3).joinToString(" ") + "…" + ext
  }

  private fun showUrl(url: String?) {
    if (url != null && !address.hasFocus()) address.setText(url)
    updateArrows()
  }

  private fun updateArrows() {
    back.alpha = if (web.canGoBack()) 1f else 0.35f
    forward.alpha = if (web.canGoForward()) 1f else 0.35f
  }

  private fun glyph(text: String, label: String, onClick: () -> Unit) = TextView(this).apply {
    this.text = text
    contentDescription = label
    setTextColor(TEXT)
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
    gravity = Gravity.CENTER
    minWidth = dp(40)
    minHeight = dp(40)
    isClickable = true
    isFocusable = true
    val ripple = TypedValue()
    context.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true)
    setBackgroundResource(ripple.resourceId)
    setOnClickListener { onClick() }
  }

  private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

  companion object {
    const val EXTRA_URL = "url"
    private val BG = Color.parseColor("#202020")
    private val BAR = Color.parseColor("#2b2b2b")
    private val FIELD = Color.parseColor("#3a3a3a")
    private val TEXT = Color.parseColor("#ffffff")
    private val TEXT2 = Color.parseColor("#9a9a9a")
    private val ACCENT = Color.parseColor("#78b8f0")
  }
}
