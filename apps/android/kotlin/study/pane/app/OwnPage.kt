package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/**
 * A small page of the pane's own, inside one of the app's screens: nothing in it goes anywhere.
 *
 * `address` is its place in the app's own pages. When Android ends what draws it, it starts over,
 * with what was kept.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class OwnPage(
  private val activity: Activity,
  private val device: Yours,
  private val address: String,
) : FrameLayout(activity) {
  private var web: WebView? = null

  init {
    open()
  }

  @SuppressLint("SetJavaScriptEnabled") // the pages are the app's own, and can't reach the network
  private fun open() {
    val page = WebView(activity)
    page.overScrollMode = View.OVER_SCROLL_NEVER
    page.isVerticalScrollBarEnabled = false
    page.settings.javaScriptEnabled = true
    page.settings.blockNetworkLoads = true
    page.settings.setSupportZoom(false) // only a PDF's pages zoom
    page.addJavascriptInterface(device, "device")
    page.webViewClient = Stays()
    page.setBackgroundColor(Color.TRANSPARENT)
    addView(page, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    page.loadUrl("file:///android_asset/page/$address")
    web = page
  }

  /** Has the page run this, and then does something else. */
  fun run(script: String, then: () -> Unit = {}) {
    web?.evaluateJavascript(script) { then() }
  }

  /** Puts it away for good. */
  fun close() {
    val page = web ?: return
    web = null
    removeView(page)
    page.destroy()
  }

  private inner class Stays : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
      true

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      if (view == web) {
        close()
        open()
      }
      return true
    }
  }
}
