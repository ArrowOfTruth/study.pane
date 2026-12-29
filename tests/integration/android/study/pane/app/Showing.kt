package study.pane.app

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.RectF
import android.os.Handler
import android.util.SparseArray
import android.view.PixelCopy
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.graphics.createBitmap
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit

/**
 * What's on the screen when something behind it gives up.
 *
 * The answers over the page, a main page that shows nothing, and what you type when Android ends
 * what draws it.
 */
internal class Showing(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    val host = on.open(MainActivity::class)
    answers(host)
    blank(host)
    on.close(host)
    typed()
  }

  private fun pages(wide: Float, vararg all: Int) =
    SparseArray<RectF>().apply { for (n in all) put(n, RectF(0f, 0f, wide, wide)) }

  /** The answers are drawn as sharp as they're large, and only for the pages that show. */
  private fun answers(host: MainActivity) {
    val file = File(context.cacheDir, "answers.pdf")
    Inside.pdf(file, Color.RED, Color.BLUE)
    val over = on.main {
      Over(host, file).also { host.addContentView(it, ViewGroup.LayoutParams(900, 900)) }
    }
    val drawn = Its(over).get<Map<Int, Bitmap>>("drawn")
    val shows = { wide: Float, first: Int, count: Int ->
      on.main { over.place(pages = pages(wide, 0, 1, 2), first = first, count = count) }
    }
    shows(100f, 0, 1)
    on.waitForIdleSync()
    check(drawn.isEmpty()) { "it draws them though they're put away" }
    on.main { over.show(on = true) }
    on.wait("the first one") { drawn.keys == setOf(0) && drawn[0]?.width == 100 }
    shows(105f, 0, 1)
    shows(400f, 0, 1)
    on.wait("it's sharper") { drawn[0]?.width == 400 }
    shows(0f, 0, 1)
    shows(150f, 0, 1)
    on.wait("not as large") { drawn[0]?.width == 150 }
    shows(100f, 1, 2) // the wksht has a page more than its answers
    on.wait("the next one, and not the first") { drawn.keys == setOf(1) }
    on.draw(over)
    on.main {
      over.place(pages = pages(100f, 0), first = 0, count = 1)
      over.show(on = false) // before it's drawn
    }
    Its(over).get<ExecutorService>("work").submit {}.get()
    on.waitForIdleSync()
    check(drawn.isEmpty()) { "it keeps a picture of what's put away" }
    on.main {
      (over.parent as ViewGroup).removeView(over)
      over.close()
    }
    check(file.delete())
  }

  /** Nothing of the main page is on the screen: it starts over, twice at most. */
  private fun blank(host: MainActivity) {
    val web = { Its(host).get<WebView>("web") }
    val empties = {
      on.wait("its page") { web().progress == 100 && host.hasWindowFocus() }
      val page = web()
      on.main {
        page.webViewClient = WebViewClient()
        page.loadData("<body style='background: white'>", "text/html", null)
      }
      on.wait("an empty page") { page.url?.startsWith("data:") == true && page.progress == 100 }
      page
    }
    for (tries in 0..1) {
      val page = empties()
      on.wait("it starts over") {
        if (web() === page) {
          Its(host).set(TRIES, tries)
          Its(host).call(LOOK)
        }
        web() !== page
      }
    }
    val last = empties()
    val sees = {
      val seen = CountDownLatch(1)
      on.main {
        Its(host).set(TRIES, 2)
        Its(host).call(LOOK)
        // One that's asked for after it is answered after it
        val picture = createBitmap(width = 1, height = 1)
        PixelCopy.request(host.window, picture, { seen.countDown() }, Handler(host.mainLooper))
      }
      check(seen.await(5, TimeUnit.SECONDS)) { "it never looked" }
      on.waitForIdleSync()
      on.main { Its(host).get<Int>(TRIES) } == 0 // it saw something
    }
    var more = 50
    while (sees()) check(more-- > 0) { "it never saw that the page is empty" }
    check(web() === last) { "it starts over again and again" }
    on.main { Its(host).call("again", "the test is over") }
  }

  /** Android ends what draws your typed notes: they come back, and can be typed on. */
  private fun typed() {
    val screen =
      on.opens(WkshtActivity::class) {
        val host = on.open(MainActivity::class)
        on.main { Note.open(host, path = NOTE, head = "Notes") }
      }
    val desk = on.until("the notes") { screen.desk?.takeIf { it.sheet.isReady } }
    on.main { if (desk.side.film == null) desk.side.toggle() }
    val typed = on.until("what's typed") { desk.side.film as? Typed }
    val page = Its(typed).get<OwnPage>("page")
    val web = { Its(page).find("web") as? WebView }
    on.wait("its page") { web()?.progress == 100 }
    val first = checkNotNull(web())
    val client = on.main { first.webViewClient }
    val at = on.main { first.url }
    Inside.gone(on, first)
    val next = checkNotNull(web()) { "there's no page anymore" }
    check(next !== first && next.parent === page && page.childCount == 1)
    on.wait("its page again") { next.progress == 100 && next.url == at }
    Inside.gone(on, first, client) // the one that isn't there anymore means nothing
    check(web() === next)
    on.main { desk.side.toggle() }
    on.wait("it's put away") { web() == null }
    on.main {
      page.run("1")
      page.close()
    }
    on.close(screen)
  }

  private companion object {
    const val LOOK = "look"
    const val NOTE = "test.999/product/notes/lec/2026.12.25/test.999.2026.12.25.notes.pdf"
    const val TRIES = "tries"
  }
}
