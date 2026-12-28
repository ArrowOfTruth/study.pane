package study.pane.app

import android.content.BroadcastReceiver
import android.content.Intent
import android.view.KeyEvent
import android.webkit.WebView
import org.json.JSONObject

/** A vid by itself: what Android and a headset do to it, and what its page is told. */
internal class Alone(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    val none = on.open(VidActivity::class)
    on.wait("no vid, no screen", none::isDestroyed)
    val screen = on.open(VidActivity::class) { putExtra("key", Inside.KEY).putExtra("look", 12.5) }
    val web = Its(screen).get<WebView>("web")
    on.wait("its page") { web.progress == 100 }
    hears(screen)
    tells(screen)
    ends(screen, web)
  }

  /** A headset's buttons, and its plug. */
  private fun hears(screen: VidActivity) {
    val codes =
      listOf(
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        KeyEvent.KEYCODE_HEADSETHOOK,
        KeyEvent.KEYCODE_MEDIA_PLAY,
        KeyEvent.KEYCODE_MEDIA_PAUSE,
      )
    for (code in codes) {
      check(on.main { screen.dispatchKeyEvent(Inside.key(code)) })
      check(on.main { screen.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code)) })
    }
    on.main { screen.dispatchKeyEvent(Inside.key(KeyEvent.KEYCODE_F1)) } // the page's own to take
    val plug = Its(screen).get<BroadcastReceiver>("unplugged")
    on.main { plug.onReceive(context, Intent()) }
  }

  /** What the page hears about the vid, also when its captions or its wksht are odd. */
  private fun tells(screen: VidActivity) {
    val kind = Class.forName("study.pane.app.VidActivity\$Bridge")
    val bridge = kind.declaredConstructors.first().apply { isAccessible = true }.newInstance(screen)
    val vid = { JSONObject(Its(bridge).ask<String>("vid")) }
    check(vid().getBoolean("wksht") && vid().getString("answers").endsWith(".answers.pdf"))
    Store.mark(context, Inside.KEY, done = true)
    check(vid().getBoolean("done"))
    val all = JSONObject().put(Inside.KEY, JSONObject().put("captions", "none"))
    Store.vids(context, "$all")
    check(vid().getJSONArray("said").length() == 0 && !vid().getBoolean("wksht"))
    Store.vids(context, "{}")
    check(Its(bridge).call("vid") == "")
    val open =
      arrayOf<Any>(
        Inside.WKSHT.replace(oldValue = "wkshts", newValue = "none"),
        2,
        "",
        "Title",
        false,
      )
    Its(bridge).call("open", *open)
    Its(bridge).call("open", open[0], 2, Inside.KEY, "Title", true)
    Its(bridge).call("far")
    on.waitForIdleSync()
  }

  /** Android ends what draws the page: the screen starts over. Closed, nothing asks it anymore. */
  private fun ends(screen: VidActivity, web: WebView) {
    val client = on.main { web.webViewClient }
    Inside.gone(on, web)
    on.wait("the screen starts over", screen::isDestroyed)
    Inside.gone(on, web, client)
    on.main {
      Its(screen).call("run", "1")
      Its(screen).call("onBackPressed")
    }
  }
}
