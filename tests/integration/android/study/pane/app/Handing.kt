package study.pane.app

import android.app.UiAutomation
import android.os.ParcelFileDescriptor.AutoCloseInputStream
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.pdf.R as PdfR

/**
 * What the pen writes gets to its page, also when what it's drawn on has just changed size.
 *
 * The ink library waits half a second after each stroke before it hands over the next. When the
 * tablet was turned in that time, it waited for good, and all that was written since was lost.
 */
internal class Handing(private val on: Inside) {
  private lateinit var its: Penned
  private lateinit var live: View
  private var count = 0
  private val wrong = mutableListOf<String>()

  /** When what it's drawn on last got another size. */
  private var sized = 0L

  /** With only that part of the screen changed, so it's always well within the half second. */
  fun parts() {
    changes("another size right after a stroke", waits = true, does = ::size)
    changes("another size as the pen is lifted", waits = false, does = ::size)
    changes("out of sight right after a stroke", waits = true, does = ::hides)
    changes("out of sight as the pen is lifted", waits = false, does = ::hides)
    ends()
  }

  /** With what you'd do yourself: the tablet turned, the book beside it, and a split screen. */
  fun real() {
    try {
      changes("the tablet turned", waits = true, does = ::turns)
      changes("the book beside it", waits = true) { on.main { its.desk.side.toggle() } }
      changes("the screen split", waits = true, does = ::splits)
    } finally {
      on.uiAutomation.setRotation(UiAutomation.ROTATION_FREEZE_0)
    }
    ends()
  }

  /**
   * With the size changed a little later each time after the pen is lifted, and soon back.
   *
   * One of these is in the middle of what the library does, and that closed the app.
   */
  fun races() {
    repeat(RACES) { i ->
      its = Penned(on)
      live = its.sheet.part(PdfR.id.pdf_wet_strokes_view)
      count = its.places().size
      on.main { Its(its.desk.pens).call("use", Ink.of("PEN 2 #000000")) }
      draws()
      SystemClock.sleep(i * LATER)
      size(isOn = true)
      SystemClock.sleep(SHORT)
      size(isOn = false)
      arrives("size $i, the one before it")
      draws()
      arrives("size $i")
      SystemClock.sleep(CLEANS)
      on.close(its.screen)
    }
    ends()
  }

  private fun ends() {
    check(wrong.isEmpty()) { wrong.joinToString("\n") }
  }

  /**
   * Has this happen right after a stroke, or as it ends, and draws once more. Then again with it
   * undone. Each in a wksht that's just been opened: once it waits, it does so for good.
   */
  private fun changes(what: String, waits: Boolean, does: (Boolean) -> Unit) {
    for (isUndone in listOf(false, true)) {
      its = Penned(on) { putExtra(Docked.ID, Docked.BOOK) }
      live = its.sheet.part(PdfR.id.pdf_wet_strokes_view)
      live.addOnLayoutChangeListener { _, left, top, right, bottom, l, t, r, b ->
        val isSame = right - left == r - l && bottom - top == b - t
        if (!isSame) sized = SystemClock.uptimeMillis()
      }
      count = its.places().size
      on.main { Its(its.desk.pens).call("use", Ink.of("PEN 2 #000000")) }
      if (isUndone) settles(isOn = true, does)
      val name = if (isUndone) "$what, and back" else what
      draws()
      if (waits) arrives(name)
      val came = SystemClock.uptimeMillis()
      settles(isOn = !isUndone, does)
      Log.i("pane", "$name: another size ${sized - came} ms after the stroke")
      if (arrives("$name, the one before it")) {
        draws()
        arrives(name)
      }
      if (!isUndone) settles(isOn = false, does)
      on.close(its.screen)
    }
  }

  /** Does it, and waits until the page is still again. */
  private fun settles(isOn: Boolean, does: (Boolean) -> Unit) {
    does(isOn)
    var was = its.page
    var since = SystemClock.uptimeMillis()
    val end = since + LONGEST
    while (SystemClock.uptimeMillis() - since < STILL && SystemClock.uptimeMillis() < end) {
      SystemClock.sleep(20)
      val now = on.main { its.desk.lasso.page(0) } ?: continue
      if (now != was) since = SystemClock.uptimeMillis()
      was = now
    }
  }

  private fun draws() {
    count++
    val y = TOP + count * APART
    its.pen(150f to y, 200f to y, 250f to y, end = MotionEvent.ACTION_UP)
  }

  private fun arrives(what: String): Boolean {
    val end = SystemClock.uptimeMillis() + LONGEST
    val isGoing = { its.desk.isOnItsWay() || its.undo.isBusy } // it's written down after that
    while (on.main(isGoing) && SystemClock.uptimeMillis() < end) SystemClock.sleep(5)
    val there = its.places().size
    if (there != count) wrong += "$what: $there of $count are on the page"
    return there == count
  }

  private fun size(isOn: Boolean) = on.main {
    val params = live.layoutParams as ViewGroup.MarginLayoutParams
    params.bottomMargin = if (isOn) LESS else 0
    live.layoutParams = params
  }

  private fun hides(isOn: Boolean) = on.main {
    live.visibility = if (isOn) View.INVISIBLE else View.VISIBLE
  }

  // these two not on the main thread, which Android's answer needs
  private fun turns(isOn: Boolean) {
    val way = if (isOn) UiAutomation.ROTATION_FREEZE_90 else UiAutomation.ROTATION_FREEZE_0
    on.uiAutomation.setRotation(way)
  }

  /** Puts it on one half of the screen, as from Android's list of apps, or on all of it again. */
  private fun splits(isOn: Boolean) {
    val task = its.screen.taskId
    val does = if (isOn) "moveToSideStage $task 1" else "exitSplitScreen $task"
    val said = on.uiAutomation.executeShellCommand("$SPLIT $does")
    val answer = AutoCloseInputStream(said).use { String(it.readBytes()) }
    Log.i("pane", "split: $answer")
  }

  private companion object {
    const val SPLIT = "dumpsys activity service SystemUIService WMShell splitscreen"
    const val TOP = 60f
    const val APART = 24f

    /** How long one may take to get to its page, in ms. */
    const val LONGEST = 5000L

    /** How long the page has to be where it is, in ms, and well over that half second. */
    const val STILL = 700L

    /** How often it tries that, and how much later each time, in ms. */
    const val RACES = 10
    const val LATER = 4L

    /** How long until the size is as it was, in ms: well within that half second. */
    const val SHORT = 60L

    /** When the library has cleaned up after a stroke, in ms. */
    const val CLEANS = 700L

    /** By how much less it's high, in pixels. */
    const val LESS = 40
  }
}
