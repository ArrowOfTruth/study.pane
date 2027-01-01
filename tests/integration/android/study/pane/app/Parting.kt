package study.pane.app

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File
import org.json.JSONObject

/**
 * Screens that come and go beside each other.
 *
 * A part of the panel that isn't ready, isn't in front, or doesn't answer; a book in a window of
 * its own; and the way from a vid to its wksht.
 */
internal class Parting(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    val host = on.open(MainActivity::class)
    on.wait("its page") { web(host).progress == 100 && host.on() }
    parts(host)
    stays(host)
    apart(host)
    on.close(host)
    host.run("1") // what's still on its way to a closed one does nothing
    Its(host).get<Runnable>("others").run()
    beside()
  }

  private fun web(of: MainActivity) = Its(of).get<WebView>("web")

  /** Has a screen's page be one that answers nothing. */
  private fun silence(of: MainActivity) {
    val page = web(of)
    on.main {
      page.webViewClient = WebViewClient()
      page.loadData("nothing", "text/html", null)
    }
    on.wait("an empty page") { page.url?.startsWith("data:") == true && page.progress == 100 }
  }

  /** Goes to Android's own first screen, so neither of them is in front. */
  private fun home(host: MainActivity, part: PartActivity) {
    on.asks("shell input keyevent KEYCODE_HOME")
    on.wait("none of it in front") { !host.on() && !part.on() }
  }

  private fun begun(part: PartActivity) = Its(part).get<Boolean>(BEGUN)

  /** What a part is asked waits until it can do it, and it closes though its page is silent. */
  private fun parts(host: MainActivity) {
    val part =
      on.opens(PartActivity::class) {
        on.main { PartActivity.show(activity = host, id = CALENDAR, at = """{"at":1}""") }
      }
    on.wait("the part has begun") { begun(part) }
    check("${part.title}" == "Calendar") { "it's called ${part.title}" }
    silence(part)
    val calls = Its(part).get<List<String>>("calls")
    on.main {
      Its(part).set(BEGUN, false)
      PartActivity.call(activity = host, id = CALENDAR, what = "1")
      check(calls == listOf("1")) { "it's lost, since its page wasn't there yet" }
      part.began()
      check(calls.isEmpty() && begun(part)) { "it's asked twice" }
    }
    home(host, part)
    on.main { PartActivity.call(activity = host, id = CALENDAR, what = "2") }
    on.wait("the part in front again", part::on)
    on.main { PartActivity.shut(CALENDAR) }
    on.wait("it closes, though its page never says so", part::isDestroyed)
    check(PartActivity.parts() == "[]") { "there's still ${PartActivity.parts()}" }
    // a second one of the same closes by itself, and the first stays the one there is
    val first =
      on.opens(PartActivity::class) {
        on.main { PartActivity.show(activity = host, id = CARDS, at = "1") }
      }
    on.wait("the first one has begun") { begun(first) && first.on() }
    on.waitForIdleSync()
    val second = again(first)
    check(second !== first) { "it's given the first one, which only came back to the front" }
    on.wait("the second one closes", second::isDestroyed)
    check(PartActivity.parts() == "[\"$CARDS\"]" && !first.isFinishing)
    check("${first.title}" == "Flashcards")
    on.main {
      first.away()
      first.left("3")
    }
    on.wait("it's closed", first::isDestroyed)
  }

  /** Opens a second one of the same, and looks for it only once the first is in front again. */
  private fun again(first: PartActivity): PartActivity {
    val names = on.addMonitor(PartActivity::class.java.name, null, false)
    val second =
      on.opens(PartActivity::class) {
        context.startActivity(
          Intent(context, PartActivity::class.java)
            .setData(Uri.fromParts("pane", CARDS, "again"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        on.wait("the first one in front again") { names.lastActivity === first }
      }
    on.removeMonitor(names)
    return second
  }

  /** Going back on the main screen puts it away when its page has nowhere to go back to. */
  private fun stays(host: MainActivity) {
    val part =
      on.opens(PartActivity::class) {
        on.main { PartActivity.show(activity = host, id = CALENDAR, at = "null") }
      }
    on.wait("the part in front", part::on)
    home(host, part)
    on.main { Its(part).call("tellMain", "1") }
    on.wait("the main one comes in front of it", host::on)
    silence(part)
    @Suppress("DEPRECATION") // it's what Android calls
    on.main(part::onBackPressed)
    on.wait("back closes the part", part::isDestroyed)
  }

  /** A book in a window of its own, so it can stay beside the panel. */
  private fun apart(host: Activity) {
    Inside.pdf(File(Store.here(context), BOOK), Color.RED, Color.BLUE)
    val more = Intent().putExtra("apart", true)
    val book = on.opens(ReadActivity::class) { on.main { Opener.open(host, BOOK, more) } }
    check(book.taskId != host.taskId) { "it's in the panel's own window" }
    on.close(book)
    val same = on.opens(ReadActivity::class) { on.main { Opener.open(host, BOOK) } }
    check(same.taskId == host.taskId) { "it has a window of its own unasked" }
    on.close(same)
  }

  private fun list(vararg of: Pair<String, JSONObject>) {
    val all = JSONObject()
    for ((key, its) in of) all.put(key, its)
    Store.vids(context, "$all")
  }

  /** From a vid to its wksht, which knows that you completed it. Never to what isn't a wksht. */
  private fun beside() {
    File(Store.here(context), MAP).apply { parentFile?.mkdirs() }.writeText("Map")
    val host = on.open(MapActivity::class) { putExtra("path", MAP) }
    for (path in listOf(BOOK, "test.999/product/wkshts/lec/ch.01/none.wksht.pdf", "")) {
      list(Inside.KEY to JSONObject().put("wksht", path))
      check(Opener.wkshtOf(host, Inside.KEY) == null) { "it would open $path to write on" }
      on.main { Opener.beside(host, Inside.KEY, 1) }
      check(!host.isFinishing) { "the vid closes, and there's no wksht" }
    }
    val none =
      Follow.Vid(key = "test.999|vid:none", path = "test.999/none.pdf", page = 1, isDone = false)
    check(!on.main { Opener.follow(host, none) || Opener.follow(host, null) })
    list(Inside.KEY to JSONObject().put("wksht", Inside.WKSHT).put("done", true))
    val wksht = on.opens(WkshtActivity::class) { on.main { Opener.beside(host, Inside.KEY, 1) } }
    val desk = on.until("the wksht") { wksht.desk?.takeIf { it.sheet.isReady } }
    check(Its(desk).get<Completed>("completed").isDone) { "it forgot that you completed it" }
    on.wait("the vid by itself closed", host::isDestroyed)
    on.close(wksht)
  }

  private companion object {
    const val BEGUN = "hasBegun"
    const val BOOK = "test.999/source/reading/test/chapters/apart.book.pdf"
    const val CALENDAR = "calendar"
    const val CARDS = "cards"
    const val MAP = "test.999/a.course.map.html"
  }
}
