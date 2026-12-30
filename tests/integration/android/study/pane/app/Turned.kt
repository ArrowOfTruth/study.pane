package study.pane.app

import android.app.ActivityManager
import android.app.UiAutomation
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
import android.content.res.Configuration.ORIENTATION_PORTRAIT
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.component.StampAnnotation
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.View
import androidx.pdf.R as PdfR
import java.io.File
import kotlin.math.abs

/**
 * What you write after the tablet was turned right after a stroke.
 *
 * Google's ink library hands over no more strokes for 500 ms after each one. When its layer changes
 * size in that time, nothing ever ends that: what's written then stays on the screen, but never
 * gets to its page.
 */
internal class Turned(private val on: Inside) {
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private var count = 0

  /** Where a stroke begins, in points. */
  private data class Spot(val x: Float, val y: Float)

  /** Turns it later, and at once: what's written after that has to be in the file. */
  fun run() {
    for (wait in listOf(LATER, 0L)) {
      begins(wait)
      val drawn = writes()
      SystemClock.sleep(WHILE)
      val isStuck = on.main { its.desk.isOnItsWay() }
      leaves()
      val there = written(drawn)
      its = Penned(on)
      check(there == drawn.size) {
        "turned after $wait ms: $there of ${drawn.size} are in the file, and that they were still " +
          "on their way is $isStuck"
      }
    }
    on.close(its.screen)
  }

  /** Turning it again. */
  fun turns() {
    tries("turned back") { wide(true) }
    tries("one more stroke, and turned back 2.5 seconds later") { drawn ->
      drawn += draws()
      SystemClock.sleep(LATER)
      wide(true)
    }
    on.close(its.screen)
  }

  /** Taking up something else. */
  fun tools() {
    tries("another pen") { on.main { takes(RED) } }
    tries("the eraser") { on.main { Its(its.desk.pens).call("erase") } }
    on.close(its.screen)
  }

  /** Undo, and another page. */
  fun steps() {
    tries("Undo and Redo") {
      on.main { its.sheet.step(forward = false) }
      SystemClock.sleep(MOMENT)
      on.main { its.sheet.step(forward = true) }
    }
    tries("another page and back") {
      on.main { its.sheet.go(1) }
      SystemClock.sleep(MOMENT)
      on.main { its.sheet.go(0) }
    }
    on.close(its.screen)
  }

  /** Going Home and coming back. */
  fun home() {
    tries("Home and back") {
      on.asks("shell input keyevent KEYCODE_HOME")
      on.wait("Home") { !its.screen.isFront }
      SystemClock.sleep(MOMENT)
      val all = on.targetContext.getSystemService(ActivityManager::class.java).appTasks
      on.main { all.first().moveToFront() }
      on.wait("the wksht in front again") { its.screen.isFront }
    }
    on.close(its.screen)
  }

  /** Has strokes that can't get to their page, does this, and says how many are in the file. */
  private fun tries(what: String, does: (MutableList<Spot>) -> Unit) {
    begins(0)
    val drawn = writes().toMutableList()
    SystemClock.sleep(LATER)
    val isLost = on.main { its.desk.isOnItsWay() }
    does(drawn)
    SystemClock.sleep(WHILE)
    val isStuck = on.main { its.desk.isOnItsWay() }
    leaves()
    val there = written(drawn)
    Log.i(
      TAG,
      "$what: $there of ${drawn.size} saved. On their way before: $isLost, after: $isStuck",
    )
    its = Penned(on)
  }

  private fun takes(pen: String) {
    Its(its.desk.pens).call("use", Ink.of(pen))
  }

  private fun draws(): Spot {
    val spot = Spot(x = LEFT + count / DOWN * WIDTH, y = TOP + count % DOWN * APART)
    count++
    val (x, y) = spot
    its.pen(x to y, x + 40 to y, x + 80 to y, end = MotionEvent.ACTION_UP)
    return spot
  }

  private fun writes(): List<Spot> = List(3) { draws().also { SystemClock.sleep(BETWEEN) } }

  /** Draws one, and turns the tablet so long after it's on its page. */
  private fun begins(wait: Long) {
    wide(true)
    SystemClock.sleep(MOMENT)
    on.main { takes(BLACK) }
    draws()
    while (on.main { its.desk.isOnItsWay() }) SystemClock.sleep(5)
    val since = SystemClock.uptimeMillis()
    SystemClock.sleep(wait)
    var changed = 0L
    on.main {
      its.sheet.part<View>(PdfR.id.pdf_wet_strokes_view).addOnLayoutChangeListener {
        _,
        left,
        _,
        right,
        _,
        wasLeft,
        _,
        wasRight,
        _ ->
        val isOther = right - left != wasRight - wasLeft
        if (changed == 0L && isOther) changed = SystemClock.uptimeMillis() - since
      }
    }
    wide(false)
    Log.i(TAG, "the layer had another size $changed ms after the stroke was on its page")
    SystemClock.sleep(MOMENT)
  }

  /** Turns the tablet, from inside: quicker than by adb. */
  private fun wide(isWide: Boolean) {
    val way = if (isWide) ORIENTATION_LANDSCAPE else ORIENTATION_PORTRAIT
    on.uiAutomation.setRotation(
      if (isWide) UiAutomation.ROTATION_FREEZE_0 else UiAutomation.ROTATION_FREEZE_90,
    )
    on.wait("the tablet turned") { its.screen.resources.configuration.orientation == way }
    on.wait("the page in its place") { its.sheet.isSized() }
  }

  private fun leaves() {
    on.main(its.screen::leave)
    val end = SystemClock.uptimeMillis() + LONGEST
    while (!its.screen.isDestroyed) {
      check(SystemClock.uptimeMillis() < end) { "the wksht never closed" }
      SystemClock.sleep(50)
    }
  }

  /** Says how many of these are in the file. */
  private fun written(drawn: List<Spot>): Int {
    val part = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val places =
      PdfRenderer(part).use { pdf ->
        pdf.openPage(0).use { page ->
          page.pageAnnotations.mapNotNull { (it.second as? StampAnnotation)?.bounds }
        }
      }
    return drawn.count { (x, y) ->
      places.any { abs(it.centerY() - y) < NEAR && abs(it.left - x) < NEAR }
    }
  }

  private companion object {
    const val TAG = "turned"
    const val BLACK = "PEN 2 #000000"
    const val RED = "PEN 6 #FF0000"

    /** After the library's own 500 ms, and by far. */
    const val LATER = 2500L
    const val MOMENT = 800L
    const val BETWEEN = 150L

    /** Long enough for strokes to get to their page, if they do at all. */
    const val WHILE = 4000L

    /** Leaving takes up to 20 seconds when strokes can't get to their page. */
    const val LONGEST = 40_000L

    /** Where they are on the page, in points, and how many there are in a column. */
    const val LEFT = 150f
    const val WIDTH = 220f
    const val TOP = 60f
    const val APART = 16f
    const val DOWN = 30
    const val NEAR = 7f
  }
}
