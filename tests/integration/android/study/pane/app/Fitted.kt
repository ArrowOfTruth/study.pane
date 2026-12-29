package study.pane.app

import android.os.Looper
import android.os.SystemClock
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

  /** Opens it anew, or its first pages, and nothing is known of them yet, as on a new screen. */
  private fun opens(known: CountDownLatch, count: Int? = null) {
    pdf.pdfDocument = PdfDocument::class.java.cast(slow(known, count))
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
  private fun slow(known: CountDownLatch, count: Int?): Any {
    val real: Any = checkNotNull(pdf.pdfDocument)
    val kinds = generateSequence<Class<*>>(real.javaClass) { it.superclass }
    val all = kinds.flatMap { it.interfaces.asSequence() }.distinct().toList().toTypedArray()
    return Proxy.newProxyInstance(PdfDocument::class.java.classLoader, all) { _, asked, given ->
      if (asked.name.startsWith("getPageInfo")) {
        check(!Looper.getMainLooper().isCurrentThread) { "the screen would wait" }
        known.await()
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

    /** How large a page is, in points. */
    const val WIDE = 1224f
    const val TALL = 720f

    /** Longer than it takes to fit a page (Side), in ms. */
    const val MOMENT = 700L
  }
}
