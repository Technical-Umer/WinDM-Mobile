package app.windm

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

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
 * (`sites::caught_doc`), which picks the best quality.
 *
 * Ad block and design (owner, 2026-12-25): file hosts' redirect pages are full of pop-ups and ads.
 * - Requests on the ad lists are refused (`AdBlock`, Brave's blocker in Rust), and the page's ad boxes and cookie
 *   banners hidden with a style.
 * - Pop-ups (new windows) are blocked, with "Open" in a bar for one you wanted; a link to the same site opens here.
 *   Pages on the lists are stopped the same way. Links to other apps (Threads, Instagram …) never open by themselves.
 * - The shield shows how many were blocked; it turns ad block off everywhere or for one site.
 * - Bookmarks (☆ in the address bar) show as tiles on the start page. No history and no tabs (owner).
 */
class BrowserActivity : AppCompatActivity() {
  private lateinit var web: WebView
  private lateinit var address: EditText
  private lateinit var siteIcon: ImageView
  private lateinit var star: ImageView
  private lateinit var progress: ProgressBar
  private lateinit var back: ImageView
  private lateinit var forward: ImageView
  private lateinit var reload: ImageView
  private lateinit var close: ImageView
  /** After ✕: the blank page's history is cleared once it has loaded, so Back doesn't return to the closed page. */
  private var clearAfterBlank = false
  /** Starting again after the page's process ended: the dead page's state isn't kept. */
  private var skipSaveState = false
  private var isFinishingByUser = false
  private lateinit var shield: ImageView
  private lateinit var badge: TextView
  private lateinit var startPage: ScrollView
  private lateinit var tiles: LinearLayout
  private lateinit var emptyBookmarks: View
  private lateinit var videoButton: TextView
  private lateinit var notice: LinearLayout
  private lateinit var noticeText: TextView
  private lateinit var noticeAction: TextView
  private lateinit var prefs: SharedPreferences

  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private var loading = false

  /** Stream requests the page made, by link (without byte ranges), with when each was last asked for. */
  private val media = LinkedHashMap<String, Long>()

  /** Ad block: on everywhere, and the sites it's off for. Read on WebView's own thread too. */
  @Volatile private var adOn = true
  @Volatile private var allowed: Set<String> = emptySet()
  /** The page the requests come from (WebView's thread). */
  @Volatile private var pageUrl = ""
  /** A blocked page the user chose to open anyway. */
  @Volatile private var allowOnce: String? = null
  /** The last web page an app link sent the browser to (so a page that keeps jumping doesn't loop). */
  private var lastFallback: String? = null
  private val blocked = AtomicInteger(0)
  private val createdAt = System.currentTimeMillis()

  private data class Bookmark(val url: String, val title: String)

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    prefs = getSharedPreferences("browser", MODE_PRIVATE)
    adOn = prefs.getBoolean(KEY_AD_ON, true)
    // The ad block lists WinDM's engine saved (adblock.rs keeps them in WinDM's data folder).
    AdBlock.start(java.io.File(applicationInfo.dataDir, "adblock").path)
    allowed = prefs.getStringSet(KEY_ALLOWED, emptySet())?.toSet() ?: emptySet()
    window.decorView.setBackgroundColor(BG)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(BG)
    }

    // ✕ [ 🔒 site.com  ☆ ] ⋮
    val top = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(4), dp(6), dp(4), dp(6))
      setBackgroundColor(BAR)
    }
    // ✕ closes the page and shows the start page; on the start page it closes the browser (owner, 2026-12-27).
    close = iconButton(R.drawable.ic_b_close, "Close the page") { if (startShown()) closeBrowser() else closePage() }
    val pill = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      background = round(FIELD, 22)
      setPadding(dp(12), 0, dp(2), 0)
      minimumHeight = dp(44)
    }
    siteIcon = ImageView(this).apply {
      setImageResource(R.drawable.ic_b_search)
      imageTintList = ColorStateList.valueOf(TEXT2)
    }
    address = EditText(this).apply {
      setSingleLine()
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
      imeOptions = EditorInfo.IME_ACTION_GO
      hint = "Search or type a link"
      setHintTextColor(TEXT2)
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      setSelectAllOnFocus(true)
      background = null
      highlightColor = SELECTION
      setPadding(dp(8), dp(8), dp(4), dp(8))
      setOnEditorActionListener { _, action, event ->
        // The keyboard's Go; a hardware Enter key (a Bluetooth keyboard) sends no action, only the key.
        val enter = event?.keyCode == android.view.KeyEvent.KEYCODE_ENTER
        if (action == EditorInfo.IME_ACTION_GO || action == EditorInfo.IME_ACTION_DONE || enter) {
          if (!enter || event?.action == android.view.KeyEvent.ACTION_DOWN) go(text.toString())
          true
        } else false
      }
      setOnFocusChangeListener { _, focused ->
        if (focused) {
          val u = web.url
          if (!startShown() && u != null && u.startsWith("http")) {
            setText(u)
            selectAll()
          }
          siteIcon.setImageResource(R.drawable.ic_b_search)
          star.visibility = View.GONE
        } else showUrl()
      }
    }
    star = iconButton(R.drawable.ic_b_star_border, "Bookmark this page", 40) { toggleBookmark() }
    pill.addView(siteIcon, LinearLayout.LayoutParams(dp(18), dp(18)))
    pill.addView(address, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    pill.addView(star, LinearLayout.LayoutParams(dp(40), dp(40)))
    val more = iconButton(R.drawable.ic_b_more, "Menu") { menuSheet() }
    top.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))
    top.addView(pill, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(dp(2), 0, dp(2), 0) })
    top.addView(more, LinearLayout.LayoutParams(dp(44), dp(44)))

    progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
      max = 100
      progressTintList = ColorStateList.valueOf(ACCENT)
      progressBackgroundTintList = ColorStateList.valueOf(BAR)
      visibility = View.INVISIBLE
    }

    web = WebView(this)
    web.setBackgroundColor(Color.WHITE)
    web.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      loadWithOverviewMode = true
      useWideViewPort = true
      builtInZoomControls = true
      displayZoomControls = false
      // New windows (target=_blank, window.open) come to onCreateWindow, which blocks pop-ups.
      setSupportMultipleWindows(true)
      javaScriptCanOpenWindowsAutomatically = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      // Chrome's own browser name: some sites refuse pages they see in a WebView ("; wv").
      userAgentString = userAgentString.replace("; wv)", ")")
    }
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val uri = request.url
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") {
          appLink(uri, request.isForMainFrame)
          return true
        }
        val url = uri.toString()
        if (request.isForMainFrame && url != allowOnce && blocking(web.url) && AdBlock.block(url, web.url ?: "", "document")) {
          countBlocked()
          showNotice("Blocked an ad page: ${hostOf(url)}", "Open") { openAnyway(url) }
          return true
        }
        return false
      }

      // On WebView's own thread, for every request the page makes: video streams are noted, ads refused.
      override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        mediaLink(request.url)?.let { noteMedia(it) }
        val url = request.url.toString()
        if (!url.startsWith("http")) return null
        if (request.isForMainFrame) pageUrl = url
        if (url == allowOnce || !blocking(pageUrl)) return null
        val page = if (request.isForMainFrame) "" else pageUrl
        if (!AdBlock.block(url, page, kindOf(request))) return null
        countBlocked()
        if (request.isForMainFrame) {
          main.post { showNotice("Blocked an ad page: ${hostOf(url)}", "Open") { openAnyway(url) } }
          return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(blockedPage(url).toByteArray()))
        }
        return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
      }

      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        // A new page clears the bar, unless the bar is about this very load (a blocked page, shown a moment ago).
        if (System.currentTimeMillis() - noticeAt > 2000) hideNotice()
        synchronized(media) { media.clear() }
        videoButton.visibility = View.GONE
        blocked.set(0)
        updateShield()
        loading = true
        showUrl()
        progress.visibility = View.VISIBLE
        reload.setImageResource(R.drawable.ic_b_close)
        reload.contentDescription = "Stop"
      }

      override fun onPageCommitVisible(view: WebView, url: String) {
        hideAds(url, collect = false)
      }

      override fun onPageFinished(view: WebView, url: String) {
        if (clearAfterBlank && url == "about:blank") {
          clearAfterBlank = false
          view.clearHistory()
        }
        loading = false
        showUrl()
        progress.visibility = View.INVISIBLE
        reload.setImageResource(R.drawable.ic_b_refresh)
        reload.contentDescription = "Reload"
        updateArrows()
        CookieManager.getInstance().flush()
        hideAds(url, collect = true)
        // Ads a page adds a moment later.
        main.postDelayed({ if (web.url == url) hideAds(url, collect = true) }, 3000)
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
        // The blank page a closed page left behind is the start page, never a white screen (device test 2026-12-27).
        if (url == "about:blank" && !startShown()) showStart() else showUrl()
      }

      // The page's process ended (Android needed the memory, or the page crashed it). Not handled, Chromium ends all
      // of WinDM; instead the browser starts again on the same page.
      override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
        val last = view.url
        // Once more on the same page; a page that ends it again within a minute gets the start page instead.
        val retry = last != null && last.startsWith("http") && !(intent.getBooleanExtra(EXTRA_RECOVERED, false) && System.currentTimeMillis() - createdAt < 60_000)
        toast(
          when {
            !retry -> "The page stopped working, so it was closed."
            detail.didCrash() -> "The page crashed. Opening it again."
            else -> "Android closed the page to free memory. Opening it again."
          },
        )
        // The browser starts again in place, without the dead page's
        // state.
        val again = Intent(this@BrowserActivity, BrowserActivity::class.java).putExtra(EXTRA_RECOVERED, true)
        if (retry) again.putExtra(EXTRA_URL, last)
        intent = again
        skipSaveState = true
        recreate()
        return true
      }
    }
    web.webChromeClient = object : WebChromeClient() {
      override fun onProgressChanged(view: WebView, newProgress: Int) {
        progress.progress = newProgress
      }

      override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean = newWindow(isUserGesture, resultMsg)
    }
    web.setDownloadListener { url, userAgent, contentDisposition, mimeType, contentLength -> catchDownload(url, userAgent, contentDisposition, mimeType, contentLength) }

    // The page: the web page, the start page over it, the Download video button and the notice bar.
    val page = FrameLayout(this)
    page.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    startPage = buildStartPage()
    page.addView(startPage, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    videoButton = TextView(this).apply {
      text = "Download video"
      contentDescription = "Download the video this page is playing"
      setTextColor(ON_ACCENT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      compoundDrawablePadding = dp(8)
      setCompoundDrawablesRelativeWithIntrinsicBounds(tinted(R.drawable.ic_b_download, ON_ACCENT, 20), null, null, null)
      setPadding(dp(18), dp(12), dp(20), dp(12))
      background = round(ACCENT, 24)
      elevation = dp(6).toFloat()
      visibility = View.GONE
      isClickable = true
      isFocusable = true
      setOnClickListener { sendVideo() }
    }
    page.addView(videoButton, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { setMargins(dp(16), dp(16), dp(16), dp(16)) })
    notice = buildNotice()
    page.addView(notice, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP).apply { setMargins(dp(8), dp(8), dp(8), 0) })

    // ← → ⌂ 🛡 ⟳
    val bottom = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(8), dp(4), dp(8), dp(4))
      setBackgroundColor(BAR)
    }
    back = iconButton(R.drawable.ic_b_back, "Back") { goBack() }
    forward = iconButton(R.drawable.ic_b_forward, "Forward") { if (web.canGoForward()) web.goForward() }
    val home = iconButton(R.drawable.ic_b_home, "Bookmarks") { if (startShown() && hasPage()) hideStart() else showStart() }
    shield = iconButton(R.drawable.ic_b_shield, "Ad block") { shieldSheet() }
    badge = TextView(this).apply {
      setTextColor(ON_ACCENT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      minWidth = dp(18)
      setPadding(dp(4), 0, dp(4), 0)
      background = round(ACCENT, 9)
      visibility = View.GONE
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    val shieldBox = FrameLayout(this)
    shieldBox.addView(shield, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.CENTER))
    shieldBox.addView(badge, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, dp(18), Gravity.CENTER).apply { setMargins(dp(22), 0, 0, dp(18)) })
    reload = iconButton(R.drawable.ic_b_refresh, "Reload") { if (loading) web.stopLoading() else if (hasPage()) web.reload() }
    for (v in listOf(back, forward, home, shieldBox, reload)) bottom.addView(v, LinearLayout.LayoutParams(0, dp(48), 1f))

    root.addView(top, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    root.addView(progress, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(2)))
    root.addView(page, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
    root.addView(bottom, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    setContentView(root)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        when {
          address.hasFocus() -> {
            address.clearFocus()
            hideKeyboard()
          }
          startShown() && hasPage() -> hideStart()
          web.canGoBack() && !backIsBlank() -> web.goBack()
          // The first page: back to the browser's start page, not out of the browser (owner, 2026-12-27). Anything
          // but the start page counts (an error page has no web address).
          !startShown() -> closePage()
          else -> closeBrowser()
        }
      }
    })

    updateShield()
    val start = intent.getStringExtra(EXTRA_URL).orEmpty()
    // After turning or a restart by Android: its own state. Opened anew without a link: the page it was closed over.
    val state = savedInstanceState ?: left.takeIf { start.isBlank() && !intent.getBooleanExtra(EXTRA_RECOVERED, false) }
    left = null
    if (state != null && web.restoreState(state) != null) {
      hideStart()
    } else {
      if (start.isNotBlank()) go(start) else showStart()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    if (!skipSaveState) web.saveState(outState)
  }

  /**
   * The page is remembered whenever the browser leaves the screen: a shared link, a magnet or the download
   * notification opens WinDM's main screen, which closes the browser over it. Browser then opens that page again. Not
   * after the user closed the page or the browser. In onPause: onStop can come seconds later, after Browser was tapped.
   */
  private fun rememberPage() {
    left = if (hasPage() && !isFinishingByUser && !skipSaveState) Bundle().also { web.saveState(it) } else null
  }

  /** ✕ on the start page, Back there, or ⋮ › Close the browser. */
  private fun closeBrowser() {
    isFinishingByUser = true
    finish()
  }

  /** The browser is on screen and WinDM opens it again with a link: it opens here. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    intent.getStringExtra(EXTRA_URL)?.takeIf { it.isNotBlank() }?.let { go(it) }
  }

  override fun onPause() {
    CookieManager.getInstance().flush()
    rememberPage()
    super.onPause()
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    worker.shutdownNow()
    web.stopLoading()
    web.destroy()
    super.onDestroy()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    fillTiles() // more columns when wide
  }

  // ------------------------------------------------------------------ navigation

  /** A link, or words to search for. */
  private fun go(text: String) {
    val t = text.trim()
    if (t.isEmpty()) return
    val url = when {
      t.startsWith("http://", true) || t.startsWith("https://", true) -> t
      t.startsWith("magnet:", true) -> {
        MainActivity.offerTorrent(this, t)
        return
      }
      !t.contains(' ') && t.contains('.') -> "https://$t"
      else -> "https://www.google.com/search?q=" + Uri.encode(t)
    }
    hideKeyboard()
    address.clearFocus()
    hideStart()
    web.loadUrl(url)
  }

  private fun goBack() {
    when {
      startShown() && hasPage() -> hideStart()
      web.canGoBack() && !backIsBlank() -> web.goBack()
      !startShown() -> closePage()
    }
  }

  /** Whether Back would land on the blank page a closed page left: the start page is shown instead. */
  private fun backIsBlank(): Boolean {
    val list = web.copyBackForwardList()
    val i = list.currentIndex
    return i > 0 && list.getItemAtIndex(i - 1)?.url == "about:blank"
  }

  /** Closes the page: a blank page with no history behind the start page, so Back there leaves the browser. */
  private fun closePage() {
    web.stopLoading()
    clearAfterBlank = true
    web.loadUrl("about:blank")
    synchronized(media) { media.clear() }
    blocked.set(0)
    hideNotice()
    showStart()
  }

  private fun hasPage() = web.url?.startsWith("http") == true

  /** A page the ad block stopped, opened because the user asked. */
  private fun openAnyway(url: String) {
    allowOnce = url
    hideStart()
    web.loadUrl(url)
  }

  /**
   * A page asked for a link that isn't a web page. Magnets go to WinDM's Add torrent. Any other app link (Threads,
   * Instagram, YouTube, the Play Store, intent: …) is never opened by itself (owner, 2026-12-27: a shared Threads link
   * jumped from WinDM's browser to the Threads app): a bar offers "Open app". A link that jumps to an app before any
   * page has shown (a short link) opens the web page it names instead, when it names one.
   */
  private fun appLink(uri: Uri, mainFrame: Boolean) {
    val scheme = uri.scheme?.lowercase() ?: return
    if (scheme == "magnet") {
      MainActivity.offerTorrent(this, uri.toString())
      return
    }
    if (scheme in INERT) return
    val intent = try {
      if (scheme == "intent") Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, uri)
    } catch (_: Exception) {
      null
    }
    val fallback = intent?.getStringExtra("browser_fallback_url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
    if (mainFrame && !hasPage() && fallback != null && fallback != lastFallback) {
      lastFallback = fallback
      web.loadUrl(fallback)
      return
    }
    val app = appName(intent, scheme) ?: SITE_APPS.entries.firstOrNull { (site, _) -> web.url?.let { hostOf(it) }?.let { it == site || it.endsWith(".$site") } == true }?.value
    main.post { showNotice(if (app != null) "Didn't open the $app app" else "Didn't open another app", "Open app") { openApp(uri) } }
  }

  /** The app a link is for, by its package or scheme: Android's own name for it when WinDM may see the app. */
  private fun appName(intent: Intent?, scheme: String): String? {
    val pkg = intent?.`package`
    if (pkg != null) {
      try {
        return packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
      } catch (_: Exception) {}
      APP_PACKAGES[pkg]?.let { return it }
    }
    return APP_SCHEMES[(intent?.scheme ?: scheme).lowercase()]
  }

  /** "Open app" in the bar: the app that takes the link (an intent: link's web page when no app does). */
  private fun openApp(uri: Uri) {
    val scheme = uri.scheme?.lowercase() ?: return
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
  }

  // ------------------------------------------------------------------ ad block

  /** Whether ad block works on the page at `url` (on, and not turned off for its site). */
  private fun blocking(url: String?): Boolean {
    if (!adOn) return false
    val host = url?.let { hostOf(it) } ?: return true
    return host !in allowed
  }

  private fun countBlocked() {
    blocked.incrementAndGet()
    main.post { updateShield() }
  }

  /**
   * A new window (window.open, target=_blank). A tiny WebView, never shown, learns its address; then:
   * ad block off → it opens here, as before; a link to the same site → here; otherwise it's a pop-up: blocked, with
   * "Open" in the notice bar (silently when it's on the ad lists).
   */
  private fun newWindow(gesture: Boolean, resultMsg: Message): Boolean {
    val probe = WebView(this)
    var done = false
    fun take(view: WebView, url: String) {
      if (done || url == "about:blank") return
      done = true
      view.stopLoading()
      main.post { view.destroy() }
      popup(url, gesture)
    }
    probe.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        take(view, request.url.toString())
        return true
      }

      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) = take(view, url)

      // Every web view must answer, or Android closes the whole app.
      override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
        if (!done) {
          done = true
          view.destroy()
        }
        return true
      }
    }
    (resultMsg.obj as WebView.WebViewTransport).webView = probe
    resultMsg.sendToTarget()
    // A window that never loads an address (written by the page itself): dropped.
    main.postDelayed({ if (!done) { done = true; probe.destroy() } }, 10_000)
    return true
  }

  private fun popup(url: String, gesture: Boolean) {
    val page = web.url ?: ""
    if (!url.startsWith("http")) {
      appLink(Uri.parse(url), mainFrame = false)
      return
    }
    if (!blocking(page) || (gesture && sameSite(url, page))) {
      web.loadUrl(url)
      return
    }
    countBlocked()
    if (AdBlock.block(url, page, "popup") || AdBlock.block(url, page, "document")) return // a known ad: quietly
    showNotice("Pop-up blocked: ${hostOf(url)}", "Open") { openAnyway(url) }
  }

  /** The request's type as the ad lists name it, guessed from its address and what it accepts. */
  private fun kindOf(request: WebResourceRequest): String {
    if (request.isForMainFrame) return "document"
    val path = request.url.path?.lowercase() ?: ""
    val accept = request.requestHeaders["Accept"] ?: request.requestHeaders["accept"] ?: ""
    return when {
      path.endsWith(".js") || path.endsWith(".mjs") -> "script"
      path.endsWith(".css") || accept.startsWith("text/css") -> "stylesheet"
      accept.startsWith("image/") || IMAGE.any { path.endsWith(it) } -> "image"
      path.endsWith(".woff") || path.endsWith(".woff2") || path.endsWith(".ttf") || path.endsWith(".otf") -> "font"
      accept.startsWith("text/html") -> "subdocument"
      MEDIA.any { path.endsWith(it) } -> "media"
      // Scripts and data requests both accept anything: most ad rules name a site, not a type.
      else -> "script"
    }
  }

  /** Hides the page's ads and banners: its own rules at once, the general ones for its classes and ids after. */
  private fun hideAds(url: String, collect: Boolean) {
    if (!url.startsWith("http") || !blocking(url) || !AdBlock.ready()) return
    if (!collect) {
      worker.execute { inject(url, AdBlock.css(url)) }
      return
    }
    web.evaluateJavascript(COLLECT_JS) { result ->
      val text = try { JSONTokener(result).nextValue() as? String } catch (_: Exception) { null } ?: return@evaluateJavascript
      val classes = text.substringBefore('\n')
      val ids = text.substringAfter('\n', "")
      worker.execute { inject(url, AdBlock.css(url, classes, ids)) }
    }
  }

  private fun inject(url: String, css: String) {
    if (css.isEmpty()) return
    main.post {
      if (web.url != url) return@post
      web.evaluateJavascript(
        "(function(c){var s=document.getElementById('windm-ab');if(!s){s=document.createElement('style');s.id='windm-ab';(document.head||document.documentElement).appendChild(s);}s.textContent=c;})(" + JSONObject.quote(css) + ")",
        null,
      )
    }
  }

  private fun blockedPage(url: String) = """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#202020;color:#fff;font:16px sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;margin:0;text-align:center"><div style="padding:24px"><div style="font-size:40px">🛡</div><p style="font-weight:bold;margin:12px 0 4px">WinDM's ad block stopped this page</p><p style="color:#9a9a9a;margin:0">${TextUtils.htmlEncode(hostOf(url))} is on the ad block lists.<br>Tap Open in the bar above to see it anyway.</p></div></body>"""

  private fun updateShield() {
    val n = blocked.get()
    val active = blocking(web.url)
    shield.setImageResource(if (active) R.drawable.ic_b_shield else R.drawable.ic_b_shield_off)
    shield.imageTintList = ColorStateList.valueOf(if (active) ACCENT else TEXT2)
    badge.visibility = if (active && n > 0 && !startShown()) View.VISIBLE else View.GONE
    badge.text = if (n > 99) "99+" else n.toString()
    shield.contentDescription = if (active) "Ad block: $n blocked on this page" else "Ad block is off"
  }

  private fun setAdOn(on: Boolean) {
    adOn = on
    prefs.edit().putBoolean(KEY_AD_ON, on).apply()
    afterAdChange()
  }

  private fun setSiteAllowed(host: String, allow: Boolean) {
    allowed = if (allow) allowed + host else allowed - host
    prefs.edit().putStringSet(KEY_ALLOWED, allowed).apply()
    afterAdChange()
  }

  private fun afterAdChange() {
    updateShield()
    if (hasPage() && !startShown()) web.reload()
  }

  // ------------------------------------------------------------------ bookmarks and the start page

  private fun bookmarks(): MutableList<Bookmark> {
    val out = mutableListOf<Bookmark>()
    try {
      val a = JSONArray(prefs.getString(KEY_BOOKMARKS, "[]"))
      for (i in 0 until a.length()) {
        val o = a.getJSONObject(i)
        out.add(Bookmark(o.getString("url"), o.optString("title")))
      }
    } catch (_: Exception) {}
    return out
  }

  private fun saveBookmarks(list: List<Bookmark>) {
    val a = JSONArray()
    for (b in list) a.put(JSONObject().put("url", b.url).put("title", b.title))
    prefs.edit().putString(KEY_BOOKMARKS, a.toString()).apply()
    fillTiles()
    showUrl()
  }

  private fun isBookmarked(url: String?) = url != null && bookmarks().any { it.url == url }

  private fun toggleBookmark() {
    val url = web.url?.takeIf { it.startsWith("http") } ?: return
    val list = bookmarks()
    if (list.removeAll { it.url == url }) {
      saveBookmarks(list)
      toast("Removed from bookmarks")
    } else {
      list.add(Bookmark(url, web.title?.takeIf { it.isNotBlank() } ?: hostOf(url)))
      saveBookmarks(list)
      toast("Added to bookmarks")
    }
  }

  private fun buildStartPage(): ScrollView {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(24), dp(20), dp(24))
    }
    column.addView(TextView(this).apply {
      text = "Bookmarks"
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      typeface = Typeface.DEFAULT_BOLD
    })
    tiles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    column.addView(tiles, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16) })
    emptyBookmarks = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(16), dp(28), dp(16), dp(28))
      background = round(CARD, 16)
      addView(ImageView(context).apply {
        setImageResource(R.drawable.ic_b_star_border)
        imageTintList = ColorStateList.valueOf(TEXT2)
      }, LinearLayout.LayoutParams(dp(36), dp(36)))
      addView(TextView(context).apply {
        text = "No bookmarks yet"
        setTextColor(TEXT)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        setPadding(0, dp(10), 0, dp(4))
      })
      addView(TextView(context).apply {
        text = "Open a site, then tap ☆ in the address bar to keep it here."
        setTextColor(TEXT2)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        gravity = Gravity.CENTER
      })
    }
    column.addView(emptyBookmarks, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16) })
    // What ad block does, and the way to its switch.
    val adCard = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(16), dp(14), dp(16), dp(14))
      background = round(CARD, 16)
      isClickable = true
      isFocusable = true
      foreground = ripple()
      setOnClickListener { shieldSheet() }
      addView(ImageView(context).apply {
        setImageResource(R.drawable.ic_b_shield)
        imageTintList = ColorStateList.valueOf(ACCENT)
      }, LinearLayout.LayoutParams(dp(24), dp(24)))
      addView(TextView(context).apply {
        text = "Ad block stops pop-ups, ads, trackers and cookie banners. Tap the shield to turn it off for a site."
        setTextColor(TEXT2)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(14) })
    }
    column.addView(adCard, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) })
    return ScrollView(this).apply {
      setBackgroundColor(BG)
      isFillViewport = true
      addView(column)
    }
  }

  /** The bookmark tiles, in rows: 4 on a phone, more when wide. */
  private fun fillTiles() {
    if (!::tiles.isInitialized) return
    tiles.removeAllViews()
    val list = bookmarks()
    emptyBookmarks.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
    val widthDp = resources.configuration.screenWidthDp
    val columns = (widthDp / 88).coerceIn(4, 8)
    var row: LinearLayout? = null
    list.forEachIndexed { i, b ->
      if (i % columns == 0) {
        row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        tiles.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) })
      }
      row?.addView(tile(b), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    }
    // Fill the last row so tiles keep their width.
    val rest = if (list.isEmpty()) 0 else (columns - list.size % columns) % columns
    repeat(rest) { row?.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f)) }
  }

  private fun tile(b: Bookmark): View {
    val host = hostOf(b.url)
    val letter = (host.firstOrNull { it.isLetterOrDigit() } ?: '?').uppercaseChar().toString()
    return LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(4), dp(8), dp(4), dp(8))
      isClickable = true
      isFocusable = true
      background = ripple()
      contentDescription = b.title
      setOnClickListener { go(b.url) }
      setOnLongClickListener {
        tileSheet(b)
        true
      }
      addView(TextView(context).apply {
        text = letter
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        background = GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(TILE_COLORS[Math.floorMod(host.hashCode(), TILE_COLORS.size)])
        }
      }, LinearLayout.LayoutParams(dp(52), dp(52)))
      addView(TextView(context).apply {
        text = b.title.ifBlank { host }
        setTextColor(TEXT)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        gravity = Gravity.CENTER
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        setPadding(0, dp(6), 0, 0)
      }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
  }

  private fun startShown() = ::startPage.isInitialized && startPage.visibility == View.VISIBLE

  private fun showStart() {
    fillTiles()
    startPage.visibility = View.VISIBLE
    videoButton.visibility = View.GONE
    address.setText("")
    showUrl()
    updateShield()
    updateArrows()
    if (bookmarks().isEmpty() && !hasPage()) {
      address.requestFocus()
      (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(address, 0)
    }
  }

  private fun hideStart() {
    startPage.visibility = View.GONE
    if (synchronized(media) { media.isNotEmpty() }) videoButton.visibility = View.VISIBLE
    showUrl()
    updateShield()
    updateArrows()
  }

  // ------------------------------------------------------------------ sheets

  private fun menuSheet() {
    val sheet = BottomSheetDialog(this)
    val box = sheetBox()
    val url = web.url?.takeIf { hasPage() && !startShown() }
    if (url != null) {
      box.addView(sheetHeader(web.title?.takeIf { it.isNotBlank() } ?: hostOf(url), hostOf(url)))
      val marked = isBookmarked(url)
      box.addView(sheetRow(if (marked) R.drawable.ic_b_star else R.drawable.ic_b_star_border, if (marked) "Remove from bookmarks" else "Add to bookmarks") {
        sheet.dismiss()
        toggleBookmark()
      })
    }
    box.addView(sheetRow(R.drawable.ic_b_bookmark, "Bookmarks") {
      sheet.dismiss()
      showStart()
    })
    box.addView(sheetRow(R.drawable.ic_b_shield, "Ad block", sub = if (adOn) "On" else "Off") {
      sheet.dismiss()
      shieldSheet()
    })
    if (url != null) {
      box.addView(sheetRow(R.drawable.ic_b_copy, "Copy link") {
        sheet.dismiss()
        (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Link", url))
        toast("Link copied")
      })
      box.addView(sheetRow(R.drawable.ic_b_share, "Share link") {
        sheet.dismiss()
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url), null))
      })
    }
    box.addView(sheetRow(R.drawable.ic_b_close, "Close the browser") {
      sheet.dismiss()
      closeBrowser()
    })
    sheet.setContentView(box)
    sheet.show()
  }

  private fun shieldSheet() {
    val sheet = BottomSheetDialog(this)
    val box = sheetBox()
    val url = web.url?.takeIf { hasPage() && !startShown() }
    val host = url?.let { hostOf(it) }
    val n = blocked.get()
    val status = when {
      !adOn -> "Off: pages show their ads and pop-ups."
      host != null && host in allowed -> "Off for $host."
      !AdBlock.ready() -> "Getting the ad block lists (the first time only)…"
      url != null -> if (n == 1) "1 ad or pop-up blocked on this page." else "$n ads and pop-ups blocked on this page."
      else -> "Stops pop-ups, ads, trackers and cookie banners."
    }
    box.addView(sheetHeader("Ad block", status))
    box.addView(sheetSwitch(R.drawable.ic_b_shield, "Block ads and pop-ups", "On every site", adOn, enabled = true) { on ->
      setAdOn(on)
      sheet.dismiss()
    })
    if (host != null) {
      box.addView(sheetSwitch(R.drawable.ic_b_info, "Block on $host", "Turn off if this site doesn't work", host !in allowed, enabled = adOn) { on ->
        setSiteAllowed(host, !on)
        sheet.dismiss()
      })
    }
    sheet.setContentView(box)
    sheet.show()
  }

  private fun tileSheet(b: Bookmark) {
    val sheet = BottomSheetDialog(this)
    val box = sheetBox()
    box.addView(sheetHeader(b.title.ifBlank { hostOf(b.url) }, hostOf(b.url)))
    box.addView(sheetRow(R.drawable.ic_b_open, "Open") {
      sheet.dismiss()
      go(b.url)
    })
    box.addView(sheetRow(R.drawable.ic_b_edit, "Rename") {
      sheet.dismiss()
      rename(b)
    })
    box.addView(sheetRow(R.drawable.ic_b_delete, "Remove") {
      sheet.dismiss()
      saveBookmarks(bookmarks().filter { it.url != b.url })
      toast("Removed from bookmarks")
    })
    sheet.setContentView(box)
    sheet.show()
  }

  private fun rename(b: Bookmark) {
    val field = EditText(this).apply {
      setText(b.title)
      setSingleLine()
      setSelectAllOnFocus(true)
      highlightColor = SELECTION
      backgroundTintList = ColorStateList.valueOf(ACCENT)
    }
    val frame = FrameLayout(this).apply {
      setPadding(dp(20), dp(8), dp(20), 0)
      addView(field)
    }
    MaterialAlertDialogBuilder(this)
      .setTitle("Rename bookmark")
      .setView(frame)
      .setNegativeButton("Cancel", null)
      .setPositiveButton("Save") { _, _ ->
        val name = field.text.toString().trim().ifEmpty { hostOf(b.url) }
        saveBookmarks(bookmarks().map { if (it.url == b.url) it.copy(title = name) else it })
      }
      .show()
    field.requestFocus()
  }

  private fun sheetBox() = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(0, dp(16), 0, dp(16))
  }

  private fun sheetHeader(title: String, sub: String) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(dp(24), 0, dp(24), dp(12))
    addView(TextView(context).apply {
      text = title
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
      typeface = Typeface.DEFAULT_BOLD
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
    })
    addView(TextView(context).apply {
      text = sub
      setTextColor(TEXT2)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      maxLines = 2
      ellipsize = TextUtils.TruncateAt.END
      setPadding(0, dp(2), 0, 0)
    })
  }

  private fun sheetRow(icon: Int, label: String, sub: String? = null, onClick: () -> Unit): View = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    minimumHeight = dp(52)
    setPadding(dp(24), dp(6), dp(24), dp(6))
    isClickable = true
    isFocusable = true
    background = ripple()
    setOnClickListener { onClick() }
    addView(ImageView(context).apply {
      setImageResource(icon)
      imageTintList = ColorStateList.valueOf(TEXT2)
    }, LinearLayout.LayoutParams(dp(22), dp(22)))
    addView(TextView(context).apply {
      text = label
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
    }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(20) })
    if (sub != null) addView(TextView(context).apply {
      text = sub
      setTextColor(TEXT2)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
    })
  }

  private fun sheetSwitch(icon: Int, label: String, sub: String, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit): View {
    val toggle = MaterialSwitch(this).apply {
      isChecked = on
      isEnabled = enabled
      isClickable = false // the row takes the tap
      isFocusable = false
    }
    return LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(60)
      setPadding(dp(24), dp(6), dp(16), dp(6))
      isClickable = enabled
      isFocusable = enabled
      alpha = if (enabled) 1f else 0.45f
      background = ripple()
      contentDescription = "$label, ${if (on) "on" else "off"}"
      setOnClickListener {
        toggle.isChecked = !toggle.isChecked
        onChange(toggle.isChecked)
      }
      addView(ImageView(context).apply {
        setImageResource(icon)
        imageTintList = ColorStateList.valueOf(TEXT2)
      }, LinearLayout.LayoutParams(dp(22), dp(22)))
      addView(LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        addView(TextView(context).apply {
          text = label
          setTextColor(TEXT)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
          maxLines = 1
          ellipsize = TextUtils.TruncateAt.END
        })
        addView(TextView(context).apply {
          text = sub
          setTextColor(TEXT2)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        })
      }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(20) })
      addView(toggle)
    }
  }

  // ------------------------------------------------------------------ notice bar

  private fun buildNotice(): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    setPadding(dp(14), dp(4), dp(4), dp(4))
    background = round(NOTICE, 14)
    elevation = dp(4).toFloat()
    visibility = View.GONE
    addView(ImageView(context).apply {
      setImageResource(R.drawable.ic_b_shield)
      imageTintList = ColorStateList.valueOf(ACCENT)
    }, LinearLayout.LayoutParams(dp(18), dp(18)))
    noticeText = TextView(context).apply {
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
    }
    addView(noticeText, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(10) })
    noticeAction = TextView(context).apply {
      setTextColor(ACCENT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      minWidth = dp(56)
      minHeight = dp(40)
      setPadding(dp(12), 0, dp(12), 0)
      background = ripple()
    }
    addView(noticeAction, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40)))
    addView(iconButton(R.drawable.ic_b_close, "Dismiss", 40) { hideNotice() }, LinearLayout.LayoutParams(dp(40), dp(40)))
  }

  private var noticeAt = 0L

  /**
   * The bar at the top. It stays until ✕ or the next page (owner, 2026-12-27: after 8 s it vanished just as it was
   * tapped, and the tap went to the page under it).
   */
  private fun showNotice(text: String, action: String, onAction: () -> Unit) {
    noticeText.text = text
    noticeAction.text = action
    noticeAction.setOnClickListener {
      hideNotice()
      onAction()
    }
    noticeAt = System.currentTimeMillis()
    notice.visibility = View.VISIBLE
  }

  private fun hideNotice() {
    notice.visibility = View.GONE
  }

  // ------------------------------------------------------------------ downloads and videos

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
    if (first) runOnUiThread { if (!startShown()) videoButton.visibility = View.VISIBLE }
  }

  /** "Download video": the page's latest stream requests (newest first) go to the engine, which picks one. */
  private fun sendVideo() {
    val page = web.url?.takeIf { it.startsWith("http") } ?: return
    val links = synchronized(media) { media.entries.sortedByDescending { it.value }.take(24).map { it.key } }
    if (links.isEmpty()) return
    val cookies = CookieManager.getInstance()
    val items = JSONArray()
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

  // ------------------------------------------------------------------ address bar and small parts

  /** The address bar: the site's name with a lock (https) or an info sign (http); the search sign on the start page. */
  private fun showUrl() {
    val url = web.url
    if (!address.hasFocus()) {
      if (startShown() || url == null || !url.startsWith("http")) {
        address.setText("")
        siteIcon.setImageResource(R.drawable.ic_b_search)
        star.visibility = View.GONE
      } else {
        address.setText(hostOf(url))
        siteIcon.setImageResource(if (url.startsWith("https://")) R.drawable.ic_b_lock else R.drawable.ic_b_info)
        star.visibility = View.VISIBLE
        val marked = isBookmarked(url)
        star.setImageResource(if (marked) R.drawable.ic_b_star else R.drawable.ic_b_star_border)
        star.imageTintList = ColorStateList.valueOf(if (marked) ACCENT else TEXT2)
        star.contentDescription = if (marked) "Remove from bookmarks" else "Bookmark this page"
      }
    }
    updateArrows()
  }

  private fun updateArrows() {
    if (!::back.isInitialized) return
    back.alpha = if (web.canGoBack() || hasPage()) 1f else 0.35f
    close.contentDescription = if (startShown()) "Close the browser" else "Close the page"
    forward.alpha = if (web.canGoForward() && !startShown()) 1f else 0.35f
    reload.alpha = if (hasPage() && !startShown()) 1f else 0.35f
  }

  private fun hideKeyboard() {
    (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(address.windowToken, 0)
  }

  private fun iconButton(icon: Int, label: String, sizeDp: Int = 48, onClick: () -> Unit) = ImageView(this).apply {
    setImageResource(icon)
    imageTintList = ColorStateList.valueOf(TEXT)
    contentDescription = label
    scaleType = ImageView.ScaleType.CENTER
    minimumWidth = dp(sizeDp)
    minimumHeight = dp(sizeDp)
    isClickable = true
    isFocusable = true
    background = ripple(borderless = true)
    setOnClickListener { onClick() }
  }

  private fun tinted(icon: Int, color: Int, sizeDp: Int) = getDrawable(icon)?.mutate()?.apply {
    setTint(color)
    setBounds(0, 0, dp(sizeDp), dp(sizeDp))
  }

  private fun round(color: Int, radiusDp: Int) = GradientDrawable().apply {
    cornerRadius = dp(radiusDp).toFloat()
    setColor(color)
  }

  private fun ripple(borderless: Boolean = false): android.graphics.drawable.Drawable? {
    val v = TypedValue()
    theme.resolveAttribute(if (borderless) android.R.attr.selectableItemBackgroundBorderless else android.R.attr.selectableItemBackground, v, true)
    return getDrawable(v.resourceId)
  }

  private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

  companion object {
    const val EXTRA_URL = "url"
    private const val EXTRA_RECOVERED = "recovered"
    /** The page of a browser that WinDM's main screen closed (see rememberPage). */
    private var left: Bundle? = null
    private const val KEY_BOOKMARKS = "bookmarks"
    private const val KEY_AD_ON = "adblock"
    private const val KEY_ALLOWED = "adblock_allowed"
    private val BG = Color.parseColor("#202020")
    private val BAR = Color.parseColor("#2b2b2b")
    private val FIELD = Color.parseColor("#3a3a3a")
    private val CARD = Color.parseColor("#2b2b2b")
    private val NOTICE = Color.parseColor("#353535")
    private val TEXT = Color.parseColor("#ffffff")
    private val TEXT2 = Color.parseColor("#9a9a9a")
    private val ACCENT = Color.parseColor("#78b8f0")
    private val ON_ACCENT = Color.parseColor("#0b1a2a")
    private val SELECTION = Color.parseColor("#5578b8f0")
    private val TILE_COLORS = intArrayOf(
      Color.parseColor("#4F7FD9"), Color.parseColor("#D9604F"), Color.parseColor("#3FA374"), Color.parseColor("#B067C8"),
      Color.parseColor("#D9912E"), Color.parseColor("#2F9FB3"), Color.parseColor("#C95A82"), Color.parseColor("#7A8A4B"),
    )
    /** Links that open nothing. */
    private val INERT = setOf("about", "data", "blob", "javascript", "file", "content")
    private val APP_PACKAGES = mapOf(
      "com.instagram.barcelona" to "Threads", "com.instagram.android" to "Instagram", "com.facebook.katana" to "Facebook",
      "com.facebook.orca" to "Messenger", "com.zhiliaoapp.musically" to "TikTok", "com.ss.android.ugc.trill" to "TikTok",
      "com.twitter.android" to "X", "com.reddit.frontpage" to "Reddit", "com.google.android.youtube" to "YouTube",
      "com.android.vending" to "Play Store", "com.pinterest" to "Pinterest", "com.whatsapp" to "WhatsApp",
      "org.telegram.messenger" to "Telegram", "com.snapchat.android" to "Snapchat", "com.linkedin.android" to "LinkedIn",
    )
    private val APP_SCHEMES = mapOf(
      "barcelona" to "Threads", "instagram" to "Instagram", "fb" to "Facebook", "fb-messenger" to "Messenger",
      "snssdk1233" to "TikTok", "snssdk1128" to "TikTok", "tiktok" to "TikTok", "twitter" to "X", "reddit" to "Reddit",
      "youtube" to "YouTube", "vnd.youtube" to "YouTube", "market" to "Play Store", "pinterest" to "Pinterest",
      "whatsapp" to "WhatsApp", "tg" to "Telegram", "snapchat" to "Snapchat", "linkedin" to "LinkedIn",
    )
    /** The app a site's own "Open app" button is for, when its link doesn't say (Instagram's). */
    private val SITE_APPS = mapOf(
      "threads.net" to "Threads", "threads.com" to "Threads", "instagram.com" to "Instagram", "facebook.com" to "Facebook",
      "tiktok.com" to "TikTok", "x.com" to "X", "twitter.com" to "X", "reddit.com" to "Reddit", "youtube.com" to "YouTube",
      "pinterest.com" to "Pinterest", "linkedin.com" to "LinkedIn", "snapchat.com" to "Snapchat",
    )
    private val IMAGE = listOf(".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".ico")
    private val MEDIA = listOf(".mp4", ".webm", ".m3u8", ".mpd", ".mp3", ".m4a", ".ts", ".m4s")

    /** The page's class names and ids (for the general hiding rules), at most a few thousand. */
    private const val COLLECT_JS =
      "(function(){var c=new Set(),i=new Set(),e=document.querySelectorAll('[class],[id]');" +
        "for(var k=0;k<e.length&&k<5000;k++){var x=e[k];if(x.id)i.add(x.id);var l=x.classList;if(l)for(var j=0;j<l.length;j++)c.add(l[j]);}" +
        "return Array.from(c).slice(0,4000).join(' ')+'\\n'+Array.from(i).slice(0,1500).join(' ');})()"

    /** A site's name: its host without "www.". */
    fun hostOf(url: String): String = (try { Uri.parse(url).host } catch (_: Exception) { null } ?: url).removePrefix("www.").lowercase()

    /** Whether two links are on the same site (the last two parts of the host; three for "co.uk"-like ones). */
    fun sameSite(a: String, b: String): Boolean {
      fun site(u: String): String {
        val parts = hostOf(u).split('.')
        val n = if (parts.size >= 3 && parts[parts.size - 2].length <= 3 && parts.last().length == 2) 3 else 2
        return parts.takeLast(n).joinToString(".")
      }
      return site(a).isNotEmpty() && site(a) == site(b)
    }
  }
}
