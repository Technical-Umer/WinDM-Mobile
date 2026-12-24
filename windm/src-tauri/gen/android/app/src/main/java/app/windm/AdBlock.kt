package app.windm

/**
 * The browser's questions to WinDM's ad blocker (Rust, `adblock.rs`: Brave's blocker with EasyList, EasyPrivacy,
 * uBlock's and AdGuard's filters). WinDM's library is loaded here too: the browser can open before WinDM's own page
 * has loaded it (Android brings back only the browser after closing WinDM in the background). If it can't be loaded,
 * nothing is blocked instead of the browser closing.
 */
object AdBlock {
  @Volatile private var linked = try {
    System.loadLibrary("windm_lib")
    true
  } catch (_: Throwable) {
    false
  }

  @JvmStatic private external fun load(dir: String)

  @JvmStatic private external fun shouldBlock(url: String, page: String, kind: String): Boolean
  @JvmStatic private external fun cosmeticCss(url: String, classes: String, ids: String): String?
  @JvmStatic private external fun isReady(): Boolean

  /** Whether `url`, asked for by `page` as a `kind` ("document", "script", "image" …), is an ad or a tracker. */
  fun block(url: String, page: String, kind: String): Boolean = call(false) { shouldBlock(url, page, kind) }

  /** The style that hides the page's ads and banners; `classes` and `ids` are the page's own, space-separated. */
  fun css(url: String, classes: String = "", ids: String = ""): String = call("") { cosmeticCss(url, classes, ids) ?: "" }

  /** Loads the saved lists from `dir` when WinDM's engine hasn't yet (in the background). */
  fun start(dir: String) = call(Unit) { load(dir) }

  /** Whether the lists are loaded (the first time, they're downloaded first). */
  fun ready(): Boolean = call(false) { isReady() }

  private inline fun <T> call(fallback: T, f: () -> T): T {
    if (!linked) return fallback
    return try {
      f()
    } catch (_: UnsatisfiedLinkError) {
      fallback
    } catch (_: Exception) {
      fallback
    }
  }
}
