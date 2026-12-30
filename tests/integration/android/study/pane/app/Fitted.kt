package study.pane.app

import android.graphics.RectF
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import androidx.pdf.PdfDocument
import androidx.pdf.view.PdfView
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import java.util.concurrent.CountDownLatch
import kotlin.math.abs

/**
 * A page fills its room, also when the room changes before the library knows how large the page is.
 *
 * As a wksht opens with a window beside it, that's a matter of moments. Here the library waits for
 * the size, until the test gives it.
 */
internal class Fitted(private val on: Inside) {
  private val its = Penned(on)
  private val sheet = its.sheet
  private val side = its.desk.side
  private val pdf = Its(sheet).get<PdfView>("pdf")

  /** All of its pages, whatever the view is given meanwhile. */
  private val real: Any = checkNotNull(on.main { pdf.pdfDocument })

  /** Does all of it. */
  fun run() {
    late("a window at its right") { narrows() }
    late("as wide as before") { side.room(left = 0, top = 0, right = 0, settled = true) }
    late("a page further on") {
      Its(side).set("held", FURTHER)
      narrows()
    }
    check(on.main(sheet::page) == FURTHER) { "it's at page ${on.main(sheet::page)}" }
    late("asked for by height", isHigh = true) { sheet.fit(high = true) }
    on.main { beside() }
    fills("no window anymore", isHigh = true)
    on.main { sheet.go(FURTHER) }
    stays("page 3 of them", page = FURTHER)
    alone()
    stays("the only page")
    byHand()
    on.close(its.screen)
  }

  /** It's sent to a page while it's still on its way to another one. */
  fun sent() {
    newest()
    works()
    on.close(its.screen)
  }

  /**
   * A PDF of one page, made smaller and larger while all of it stays in sight: it still fits.
   *
   * What it's reckoned from, the place that was told last, has to be of the zoom it has now.
   */
  private fun alone() {
    on.main {
      side.room(left = 0, top = 0, right = 0, settled = true)
      opens(CountDownLatch(0), count = 1)
    }
    fills("one page", isHigh = false)
    for (isHigh in listOf(true, false)) {
      on.main {
        for (zoom in listOf(0.6f, 0.9f, 0.7f)) {
          pdf.zoom = zoom
          check(its.desk.lasso.zoom() == zoom) { "it wasn't told: ${says(isMain = true)}" }
        }
        sheet.fit(isHigh)
      }
      fills("one page, fitted again", isHigh)
    }
  }

  /**
   * The page stays as high as its room, or as wide, and is the same one, whatever the window does.
   *
   * It opens, goes to another side, gets larger and smaller, is dragged, and closes.
   */
  private fun stays(which: String, page: Int = 0) {
    val wide = on.main { pdf.width }
    val tall = on.main { pdf.height }
    for (isHigh in listOf(true, false)) {
      val rooms = { what: String, does: () -> Unit ->
        on.main(does)
        val how = "$which, by ${if (isHigh) "height" else "width"}, $what"
        fills(how, isHigh)
        // One higher than its room stays at the part you were at, which can be of another page
        val isWhole = isHigh || on.main { pdf.height * WIDE > pdf.width * TALL }
        check(!isWhole || on.main(sheet::page) == page) { "$how: ${says()}" }
        if (!isWhole) on.main { sheet.go(page) }
      }
      rooms("fitted") { sheet.fit(isHigh) }
      rooms("a window at the right") { beside(right = wide * 2 / 5) }
      rooms("a larger one") { beside(right = wide * 3 / 5) }
      rooms("a smaller one") { beside(right = wide * 3 / 10) }
      rooms("at the left") { beside(left = wide * 2 / 5) }
      rooms("on top") { beside(top = tall * 2 / 5) }
      for (part in 3..5) {
        on.main { beside(right = wide * part / 10, isSettled = false) }
        on.waitForIdleSync()
      }
      rooms("dragged") { beside(right = wide / 2) }
      rooms("two at once") {
        beside(left = wide / 2)
        beside(right = wide / 3)
      }
      rooms("closed") { beside() }
    }
  }

  /** Makes room for a window, or for none. */
  private fun beside(left: Int = 0, top: Int = 0, right: Int = 0, isSettled: Boolean = true) {
    side.room(left = left, top = top, right = right, settled = isSettled)
  }

  /** A zoom made by hand isn't kept, and the page is as wide as its new room, as it always was. */
  private fun byHand() {
    on.main {
      sheet.fit(high = true)
      pdf.zoom *= 1.5f
      narrows()
    }
    fills("larger by hand", isHigh = false)
    on.main {
      beside()
      sheet.fit(high = true) // the page still waits for its new room
    }
    fills("by height meanwhile", isHigh = true)
    on.main { sheet.fit(high = false) }
  }

  /**
   * It's at the page that was asked for last, whatever was still to be done for the one before.
   *
   * As when a wksht opens where you were, and its book sends it to the start of a section.
   */
  private fun newest() {
    val known = CountDownLatch(1)
    opensPartly(known)
    on.main {
      sheet.go(FURTHER)
      sheet.go(1)
    }
    known.countDown()
    isAt(1, "the other page had no size yet")
    on.main {
      beside(right = pdf.width / 3, isSettled = false)
      sheet.go(FURTHER)
      beside(right = pdf.width / 3)
    }
    isAt(FURTHER, "while the window was dragged")
    val again = CountDownLatch(1)
    on.main {
      opens(again)
      sheet.fit(high = false, to = FURTHER)
      sheet.go(1)
    }
    again.countDown()
    isAt(1, "it was still to be fitted")
    on.main { beside() }
  }

  /**
   * The wksht opens where you were, but not once the pen or a finger is at work on another page.
   *
   * What the pen writes is on the page it began on.
   */
  private fun works() {
    opening("nothing else", FURTHER) {}
    opening("a finger that rests", FURTHER) {
      slide(MotionEvent.TOOL_TYPE_FINGER, from = 300f, to = 300f)
    }
    opening("a finger that moves the page", null) {
      slide(MotionEvent.TOOL_TYPE_FINGER, from = 500f, to = 300f)
    }
    val before = its.all().size
    opening("the pen", 0, isLifted = false) {
      slide(MotionEvent.TOOL_TYPE_STYLUS, from = 300f, to = 400f)
    }
    on.main { its.send(its.touch(MotionEvent.ACTION_UP, x = 300f, y = 400f)) }
    its.has(before + 1)
    isAt(0, "after the pen")
  }

  /** Has it open on its way to a page with no size yet, does this, and says where it is then. */
  private fun opening(what: String, page: Int?, isLifted: Boolean = true, does: () -> Unit) {
    val known = CountDownLatch(1)
    opensPartly(known)
    on.main { sheet.go(0) }
    on.wait("the first page again") { its.desk.lasso.page(0)?.isEmpty == false }
    on.main { sheet.go(FURTHER) }
    does()
    val was = on.main { pdf.scrollY }
    if (isLifted) on.main { its.screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_CANCEL)) }
    known.countDown()
    if (page != null) isAt(page, what)
    if (page != FURTHER) check(on.main { pdf.scrollY } == was) { "$what: the page moved" }
  }

  /** Puts a finger or the pen down on the page, and moves it up or down, without lifting it. */
  private fun slide(tool: Int, from: Float, to: Float) {
    val page = on.main { RectF(its.page) } // where it was at first: it moves along with a finger
    for (step in 0..STEPS) {
      val action = if (step == 0) MotionEvent.ACTION_DOWN else MotionEvent.ACTION_MOVE
      val y = from + (to - from) * step / STEPS
      on.main { its.send(its.touch(action = action, x = 300f, y = y, tool = tool, on = page)) }
      SystemClock.sleep(10) // as a hand does
    }
  }

  /**
   * Opens it, and goes to page 2, as soon as the library knows it. It doesn't know those after it.
   */
  private fun opensPartly(known: CountDownLatch) {
    on.main { opens(known, from = FURTHER) }
    on.wait("page 2 has a size") {
      val isThere = its.desk.lasso.page(1)?.isEmpty == false
      if (!isThere) sheet.go(1)
      isThere
    }
  }

  private fun isAt(page: Int, what: String) {
    SystemClock.sleep(MOMENT * 2)
    val at = on.main { pdf.firstVisiblePage to sheet.page() }
    check(at.second == page) { "$what: it's at page $at, and not $page" }
  }

  /** Says how large the page is, by what the library told and by what it draws with. */
  private fun says(isMain: Boolean = false): String {
    if (!isMain) return on.main { says(isMain = true) }
    val page = sheet.page()
    val told = its.desk.lasso.page(page)?.run { "${width()} by ${height()}" } ?: "nowhere"
    val at = "at ${its.desk.lasso.zoom()} told, and ${pdf.zoom} now"
    return "page $page is $told, in ${pdf.width} by ${pdf.height}, $at"
  }

  private fun narrows() {
    side.room(left = 0, top = 0, right = pdf.width * 2 / 5, settled = true)
  }

  /**
   * Opens it anew, or its first pages, and nothing is known of them yet, as on a new screen.
   *
   * Or only of those from this one on.
   */
  private fun opens(known: CountDownLatch, count: Int? = null, from: Int = 0) {
    pdf.pdfDocument = PdfDocument::class.java.cast(slow(known, count, from))
    its.desk.lasso.at.clear()
  }

  /** Has the PDF open anew, does this before its pages have a size, and checks the page after. */
  private fun late(what: String, isHigh: Boolean = false, does: () -> Unit) {
    val known = CountDownLatch(1)
    on.main {
      opens(known)
      does()
    }
    SystemClock.sleep(MOMENT)
    check(on.main { its.desk.lasso.page(sheet.page())?.isEmpty != false }) { "$what: not held" }
    known.countDown()
    fills(what, isHigh)
  }

  /** Checks that the page comes to fill its room, and stays so. */
  private fun fills(what: String, isHigh: Boolean) {
    SystemClock.sleep(MOMENT * 2)
    check(on.main { isFilled(isHigh) }) { "$what: ${says()}" }
  }

  private fun isFilled(isHigh: Boolean): Boolean {
    val place = its.desk.lasso.page(sheet.page()) ?: return false
    val by = pdf.zoom / its.desk.lasso.zoom() // what was told may be of another zoom
    val off = if (isHigh) place.height() * by - pdf.height else place.width() * by - pdf.width
    return !place.isEmpty && sheet.isSized() && abs(off) < 2
  }

  /** Gives the same document, or its first pages, and says how large one is only once it may. */
  private fun slow(known: CountDownLatch, count: Int?, from: Int): Any {
    val kinds = generateSequence<Class<*>>(real.javaClass) { it.superclass }
    val all = kinds.flatMap { it.interfaces.asSequence() }.distinct().toList().toTypedArray()
    return Proxy.newProxyInstance(PdfDocument::class.java.classLoader, all) { _, asked, given ->
      if (asked.name.startsWith("getPageInfo")) {
        check(!Looper.getMainLooper().isCurrentThread) { "the screen would wait" }
        if (given.orEmpty().first() as Int >= from) known.await()
      }
      try {
        val its = asked.invoke(real, *given.orEmpty())
        if (count != null && asked.name == "getPageCount") count else its
      } catch (e: InvocationTargetException) {
        throw e.targetException
      }
    }
  }

  private companion object {
    /** A page that isn't the first, from 0. */
    const val FURTHER = 2
    const val STEPS = 10

    /** How large a page is, in points. */
    const val WIDE = 1224f
    const val TALL = 720f

    /** Longer than it takes to fit a page (Side), in ms. */
    const val MOMENT = 700L
  }
}
