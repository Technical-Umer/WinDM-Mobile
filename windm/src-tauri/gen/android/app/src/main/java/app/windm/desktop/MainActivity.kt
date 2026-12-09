package app.windm.desktop

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    appContext = applicationContext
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

    requestAllFilesAccessOnce()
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
    private var appContext: Context? = null

    @JvmStatic
    fun readContentUri(uriStr: String): ByteArray? {
      return try {
        appContext?.contentResolver?.openInputStream(Uri.parse(uriStr))?.use { it.readBytes() }
      } catch (_: Exception) {
        null
      }
    }

    @JvmStatic
    fun muxMp4(videoPath: String, audioPath: String, outPath: String): String? {
      val videoExtractor = android.media.MediaExtractor()
      val audioExtractor = android.media.MediaExtractor()
      var muxer: android.media.MediaMuxer? = null
      return try {
        videoExtractor.setDataSource(videoPath)
        audioExtractor.setDataSource(audioPath)
        var vTrack = -1
        var vFormat: android.media.MediaFormat? = null
        for (i in 0 until videoExtractor.trackCount) {
          val fmt = videoExtractor.getTrackFormat(i)
          if (fmt.getString(android.media.MediaFormat.KEY_MIME)?.startsWith("video/") == true) {
            vTrack = i
            vFormat = fmt
            break
          }
        }
        var aTrack = -1
        var aFormat: android.media.MediaFormat? = null
        for (i in 0 until audioExtractor.trackCount) {
          val fmt = audioExtractor.getTrackFormat(i)
          if (fmt.getString(android.media.MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
            aTrack = i
            aFormat = fmt
            break
          }
        }
        if (vTrack < 0 || vFormat == null || aTrack < 0 || aFormat == null) {
          return "Missing video or audio track"
        }
        muxer = android.media.MediaMuxer(outPath, android.media.MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        val outV = muxer.addTrack(vFormat)
        val outA = muxer.addTrack(aFormat)
        muxer.start()
        val buf = java.nio.ByteBuffer.allocate(1024 * 1024)
        val info = android.media.MediaCodec.BufferInfo()
        fun copyTrack(ext: android.media.MediaExtractor, srcIdx: Int, dstIdx: Int) {
          ext.selectTrack(srcIdx)
          while (true) {
            val size = ext.readSampleData(buf, 0)
            if (size < 0) break
            info.offset = 0
            info.size = size
            info.presentationTimeUs = ext.sampleTime
            info.flags = ext.sampleFlags
            muxer.writeSampleData(dstIdx, buf, info)
            ext.advance()
          }
        }
        copyTrack(videoExtractor, vTrack, outV)
        copyTrack(audioExtractor, aTrack, outA)
        null
      } catch (e: Exception) {
        e.message ?: e.toString()
      } finally {
        try { muxer?.stop() } catch (_: Exception) {}
        try { muxer?.release() } catch (_: Exception) {}
        try { videoExtractor.release() } catch (_: Exception) {}
        try { audioExtractor.release() } catch (_: Exception) {}
      }
    }
  }
}
