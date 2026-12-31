package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import java.io.File
import java.io.IOException

/**
 * A concept map or course map, as a page of its own. Its links to other synced files open those.
 */
internal class MapActivity : Activity() {
  private var web: WebView? = null

  /** Says so in the page when its file is damaged (apps/shared/page/unread.ts). */
  private val unread by lazy {
    assets.open("page/unread.js").bufferedReader().use { it.readText() }
  }

  @SuppressLint(
    "SetJavaScriptEnabled",
  ) // the maps are the course's own, and can't reach the network
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val file = Store.file(this, intent.getStringExtra("path"))
    if (file == null) {
      finish()
      return
    }
    val page = WebView(this)
    web = page
    page.overScrollMode = View.OVER_SCROLL_NEVER
    page.settings.javaScriptEnabled = true
    page.settings.allowFileAccess = true
    page.settings.blockNetworkLoads = true // the maps need nothing from the web
    page.settings.setSupportZoom(false) // only a PDF's pages zoom
    page.webViewClient = Links()
    val all = FrameLayout(this)
    all.addView(page)
    // Over the page's own upper right corner
    val leave = Look.button(this, "\u2715", main = false) { finish() }
    leave.contentDescription = "Close"
    leave.setPadding(0, 0, 0, 0)
    val size = Look.px(this, Look.HIGH.toFloat())
    val place = FrameLayout.LayoutParams(size, size, Gravity.TOP or Gravity.END)
    val gap = Look.px(this, 10f)
    place.setMargins(0, gap, gap, 0)
    all.addView(leave, place)
    setContentView(all)
    page.loadUrl(Uri.fromFile(file).toString())
  }

  private inner class Links : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      if (request.url.scheme == "file" || isPressed(view, request)) follow(request.url)
      return true
    }

    /** Says whether it's the link you just pressed: a page opens the browser no other way. */
    private fun isPressed(view: WebView, request: WebResourceRequest): Boolean {
      val hit = view.hitTestResult
      return request.hasGesture() &&
        (hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE ||
          hit.extra == request.url.toString())
    }

    // Android ended what draws it: the map is opened again, and the app stays
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      recreate()
      return true
    }

    override fun onPageFinished(view: WebView, url: String) {
      view.evaluateJavascript(ARRANGE, null)
      view.evaluateJavascript(unread, null)
    }
  }

  private fun follow(to: Uri) {
    if (to.scheme != "file") {
      Opener.web(this, to.toString())
      return
    }
    try {
      val root = checkNotNull(Store.root(this)).canonicalPath + File.separator
      val path = File(to.path.orEmpty()).canonicalPath
      if (path.endsWith(".md")) {
        Opener.say(this, "Readmes open on the computer only.")
      } else if (path.startsWith(root)) {
        Opener.open(this, path.removePrefix(root))
      }
    } catch (_: IOException) {
      Opener.say(this, "That file isn't on this device.")
    }
  }

  override fun finish() {
    super.finish()
    Opener.still(this)
  }

  override fun onDestroy() {
    web?.destroy()
    super.onDestroy()
  }

  private companion object {
    /** Makes room for the X, and starts at the top: now and then one opened partway down. */
    const val ARRANGE =
      "(()=>{document.documentElement.style.touchAction='pan-x pan-y';" +
        "const h=document.querySelector('header');if(h)h.style.paddingRight='68px';scrollTo(0,0)})()"
  }
}
