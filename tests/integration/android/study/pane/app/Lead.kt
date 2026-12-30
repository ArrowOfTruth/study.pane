package study.pane.app

import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import kotlin.concurrent.thread
import kotlin.math.abs

/**
 * The library's own program ends while it takes in pencil lines.
 *
 * That's the longest step of a save: with many of them on the page it can take 20 seconds.
 */
internal class Lead(private val on: Inside) {
  private val its = Penned(on)
  private val held = Held(on, its)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** How many were drawn. */
  private var at = 0

  /** Does all of it. */
  fun run() {
    on.main { Its(its.desk.pens).call("use", Ink.of("PENCIL 4 #000000")) }
    draws(2)
    amid("ended while it took them in")
    copies(MANY - 2)
    saves("all of them")
    erases()
    draws(1)
    amid("ended while it took them out, and once more after that") {
      // It has taken them all out, and has to do it once more: that may take as long as it does
      held.hold(Held.Step.WRITE) { on.asks("shell kill -9 $WHICH") }
    }
    held.ends()
    on.close(its.screen)
  }

  /** Draws this many, one below the other. */
  private fun draws(many: Int) {
    repeat(many) {
      val y = TOP + at++ * APART
      val places = (0..LONG).map { place -> LEFT + place * NEXT to y + place % 2 * HIGH }
      its.pen(*places.toTypedArray(), end = MotionEvent.ACTION_UP)
    }
  }

  /** Writes this many more like the first, all at once: drawing each of them takes far longer. */
  private fun copies(many: Int) {
    val first =
      its
        .all()
        .map { it.annotation as StampAnnotation }
        .filter { it.bounds.top < TOP + APART / 2 + 2 }
    check(first.isNotEmpty()) { "there's nothing to copy at ${its.places()}" }
    val more = (0 until many).flatMap { first.map { piece -> piece.lower((at + it) * APART) } }
    its.write(*more.toTypedArray())
    at += many
  }

  private fun StampAnnotation.lower(by: Float): StampAnnotation {
    val place = RectF(bounds).apply { offset(0f, by) }
    return StampAnnotation(pageNum, place, pdfObjects.map { (it as PathPdfObject).lower(by) })
  }

  private fun PathPdfObject.lower(by: Float) =
    PathPdfObject(
      brushColor,
      brushWidth,
      inputs.map { PathInput(x = it.x, y = it.y + by, command = it.command) },
    )

  /** The program stands still in the middle of taking in what was written, and then it's gone. */
  private fun amid(what: String, then: () -> Unit = { held.hold(null) }) {
    SystemClock.sleep(STILL) // so the save goes on beside the screen
    held.hold(Held.Step.APPLY) {
      on.asks("shell kill -STOP $WHICH")
      thread {
        SystemClock.sleep(AMID)
        then()
        on.asks("shell kill -9 $WHICH")
      }
    }
    saves(what)
    held.hold(null)
  }

  private fun saves(what: String) {
    its.rests()
    val all = its.places() // a line is several pieces
    val began = SystemClock.uptimeMillis()
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.APPLY)
    while (
      !on.main { its.desk.saves.isDone() && !its.sheet.isChanged() && !its.desk.isOnItsWay() }
    ) {
      check(SystemClock.uptimeMillis() - began < MOST) { "$what: it's never saved" }
      // It can say that it isn't saved, and then it's tried again
      on.main { if (!its.desk.saves.isWriting) its.desk.saves.save() }
      SystemClock.sleep(100)
    }
    Log.i("pane", "$what: ${SystemClock.uptimeMillis() - began} ms")
    its.rests()
    val there = Held.written(file).map { it.place }
    val isSo = there.size == all.size && there.zip(all).all { (one, was) -> one.isNear(was) }
    check(all.isNotEmpty() && isSo) { "$what: there's $there in the file, and not $all" }
  }

  private fun RectF.isNear(was: RectF) =
    abs(left - was.left) < 1 &&
      abs(top - was.top) < 1 &&
      abs(right - was.right) < 1 &&
      abs(bottom - was.bottom) < 1

  /** Rubs all of them out, with one stroke down the page. */
  private fun erases() {
    val places = (0..at * 2).map { LEFT + LONG * NEXT / 2 to TOP - APART / 2 + it * APART / 2 }
    its.drag(*places.toTypedArray(), end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait("the end of the rub") { !its.desk.rub.isBusy() && !its.undo.isBusy }
    its.has(0)
  }

  private companion object {
    /** How many are on the page before they're rubbed out: then taking them out needs a while. */
    const val MANY = 28

    /** Where they are on the page, in points, how high they are, and how many places they have. */
    const val LEFT = 150f
    const val TOP = 60f
    const val APART = 20f
    const val HIGH = 10f
    const val NEXT = 12f
    const val LONG = 40

    /** How long it stands still, in ms. */
    const val AMID = 400L

    /** How long the pen has to be away for a save beside the screen, in ms (Sheet). */
    const val STILL = 2100L

    /** How long a save can take, in ms. */
    const val MOST = 90_000L
    const val WHICH = "\$(pgrep -f app:androidx.pd[f])"
  }
}
