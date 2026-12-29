package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import java.io.IOException
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * A vid by itself: the pane's own page for it (apps/shared/page/vid.html).
 *
 * So it looks and works as on the computer (the user's rule, 2026.12.26).
 * apps/android/page/in.vid.ts stands between them.
 */
internal class VidActivity : Activity() {
  private var key = ""
  private var web: WebView? = null
  private var costs: ConnectivityManager.NetworkCallback? = null

  // The headphones
  private val unplugged =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        run("pauseAndReport()")
      }
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    key = intent.getStringExtra("key").orEmpty()
    if (key.isEmpty()) {
      finish()
      return
    }
    val page = page()
    web = page
    setContentView(page)
    costs = Playing.costs(this) { run("window.halt && halt(${JSONObject.quote(Playing.COSTS)})") }
    registerReceiver(unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    val look = intent.getDoubleExtra("look", -1.0)
    val at = if (look > 0) "&look=$look" else ""
    page.loadUrl("file:///android_asset/page/vid.html?key=${Uri.encode(key)}$at")
    page.requestFocus()
  }

  @SuppressLint("SetJavaScriptEnabled") // the page is the app's own, and can't reach the network
  private fun page(): WebView {
    val page = WebView(this)
    page.overScrollMode = View.OVER_SCROLL_NEVER
    page.settings.javaScriptEnabled = true
    page.settings.domStorageEnabled = true
    // The vid's own file. The page can ask for nothing else (its Content-Security-Policy)
    page.settings.allowFileAccess = true
    page.settings.mediaPlaybackRequiresUserGesture = false // a headset's button starts it too
    page.settings.setSupportZoom(false) // only a PDF's pages zoom
    page.addJavascriptInterface(Bridge(), "device")
    page.webChromeClient =
      object : WebChromeClient() {
        // Not Android's own large arrow
        override fun getDefaultVideoPoster(): Bitmap = createBitmap(1, 1)
      }
    page.webViewClient =
      object : WebViewClient() {
        // Only ever this page
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

        // Android ended what draws it: it starts over, where you were
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
          if (!isFinishing) recreate()
          return true
        }
      }
    page.setBackgroundColor(Color.TRANSPARENT)
    page.keepScreenOn = true
    return page
  }

  private fun run(script: String) {
    web?.evaluateJavascript(script, null)
  }

  override fun onResume() {
    super.onResume()
    Look.whole(this)
    run("window.again && again()")
  }

  override fun onPause() {
    run("window.leaving && leaving()")
    super.onPause()
  }

  override fun onDestroy() {
    costs?.let(getSystemService(ConnectivityManager::class.java)::unregisterNetworkCallback)
    web?.let { page ->
      unregisterReceiver(unplugged)
      (page.parent as ViewGroup).removeView(page)
      page.destroy()
    }
    web = null
    super.onDestroy()
  }

  // Out of full screen, and then to where you came from. How far you got is kept first
  @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION") // the new way shows how it would go, moving
  @SuppressLint("GestureBackNavigation", "MissingSuperCall") // finish() is all that would do
  override fun onBackPressed() {
    web?.evaluateJavascript("!!(window.goBack && goBack())") { did -> if (did != "true") finish() }
  }

  override fun finish() {
    super.finish()
    Opener.still(this)
  }

  // A headset's button
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val does =
      when (event.keyCode) {
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        KeyEvent.KEYCODE_HEADSETHOOK -> "act('play')"
        KeyEvent.KEYCODE_MEDIA_PLAY -> "v.paused && act('play')"
        KeyEvent.KEYCODE_MEDIA_PAUSE -> "v.pause()"
        else -> return super.dispatchKeyEvent(event)
      }
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) run(does)
    return true
  }

  /** What the page can ask for (apps/android/page/in.vid.ts). */
  private inner class Bridge {
    private val screen = this@VidActivity

    private fun captions(): SharedPreferences = getSharedPreferences(CAPTIONS, MODE_PRIVATE)

    private fun window(): SharedPreferences = getSharedPreferences("vid.window", MODE_PRIVATE)

    /** Gives what the main screen's page said about it, and what only this device knows. */
    @JavascriptInterface
    fun vid(): String {
      val its = Store.vid(screen, key) ?: return ""
      try {
        val here = Playing.here(screen, key)
        val wksht = Opener.wkshtOf(screen, key)
        val mark = JSONObject(Store.waiting(screen)).optString(key)
        its.put("src", here?.let { Uri.fromFile(it).toString() }.orEmpty())
        its.put("spot", Store.spot(screen, key))
        its.put("wksht", wksht != null)
        its.put("answers", wksht?.let(::answers).orEmpty())
        // Marked here, and not written down yet
        if (mark.isNotEmpty()) its.put("done", mark.startsWith("1"))
        its.put("said", said(its.optString(CAPTIONS)))
      } catch (_: IOException) {
        return its.toString() // it plays without them
      } catch (_: JSONException) {
        return its.toString()
      }
      return its.toString()
    }

    /** Gives where a wksht's answers are, if they can be had. */
    private fun answers(wksht: String): String? =
      Store.answersOf(wksht).takeIf {
        Store.file(screen, it) != null || Lent.seen(screen, it) != null
      }

    private fun said(path: String): JSONArray? {
      val file = Store.file(screen, path) ?: return JSONArray()
      return JSONObject(Store.text(file)).optJSONArray(CAPTIONS)
    }

    private fun quoted(words: String?): String = words?.let(JSONObject::quote) ?: "null"

    /** Finds its address in OneDrive, or what's wrong: far(address, wrong) in the page gets it. */
    @JavascriptInterface
    fun far() {
      runOnUiThread {
        Playing.far(screen, key) { address, wrong ->
          run("far(${quoted(address)}, ${quoted(wrong)})")
        }
      }
    }

    /** Hears how far you got. */
    @JavascriptInterface
    fun told(at: Double, length: Double, pieces: String) {
      Playing.told(
        activity = screen,
        key = key,
        at = at,
        length = length,
        pieces = JSONArray(pieces),
      )
    }

    /** Marks it completed, or not. */
    @JavascriptInterface
    fun mark(done: Boolean) {
      Store.mark(screen, key, done)
      MainActivity.poke()
    }

    /**
     * Gives how large the captions are, how fast it plays, and whether the transcript is open.
     *
     * They're the same as in the small window with a wksht (Vid, Said).
     */
    @JavascriptInterface
    fun kept(): String =
      JSONObject()
        .put(SIZE, captions().getInt(SIZE, 2))
        .put(ON, captions().getInt(ON, 2))
        .put(SPEED, window().getFloat(SPEED, 1f).toDouble())
        .put(WORDS, window().getBoolean(WORDS, false))
        .toString()

    /** Keeps them. */
    @JavascriptInterface
    fun keep(size: Int, on: Int, speed: Float, words: Boolean) {
      captions().edit {
        putInt(SIZE, size)
        putInt(ON, on)
      }
      window().edit {
        putFloat(SPEED, speed)
        putBoolean(WORDS, words)
      }
    }

    /** Opens its wksht, with the vid beside it. */
    @JavascriptInterface
    fun wksht() {
      runOnUiThread { Opener.beside(screen, key, 0) }
    }

    /** Opens another file that goes with it, over this. */
    @JavascriptInterface
    fun open(path: String, page: Int, of: String, title: String, done: Boolean) {
      val more =
        Intent()
          .putExtra("page", page)
          .putExtra("key", of.ifEmpty { null })
          .putExtra("title", title)
          .putExtra("done", done)
          .putExtra("marks", "")
      runOnUiThread { Opener.open(screen, path, more) }
    }

    /** Goes away. */
    @JavascriptInterface
    fun leave() {
      runOnUiThread(screen::finish)
    }
  }

  private companion object {
    const val CAPTIONS = "captions"
    const val SIZE = "size"
    const val ON = "on"
    const val SPEED = "speed"
    const val WORDS = "words"
  }
}
