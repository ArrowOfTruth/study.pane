package study.pane.app

import android.graphics.RectF
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.strokes.Stroke
import androidx.pdf.R as PdfR
import androidx.pdf.annotation.content.StampAnnotation
import java.io.IOException
import kotlin.math.abs

/**
 * What the pen writes is saved, also when the ink library never hands it over.
 *
 * It's still seen then, so nobody would know. What doesn't come in two seconds is put on its page
 * without the library, and if that can't be done, the wksht doesn't close without asking.
 */
internal class Giving(private val on: Inside) {
  private var its = Penned(on)
  private var count = 0

  /** Does all of it. */
  fun run() {
    PENS.forEach(::draws)
    arrives()
    same(shapes())
    leaves()
    asks()
    on.close(its.screen)
  }

  /** A save without leaving: each is on its page once, as the library makes them. */
  private fun same(real: List<RectF>) {
    waits(isOn = true)
    PENS.forEach(::draws)
    on.main { its.desk.saves.save() }
    arrives()
    val made = shapes().drop(real.size)
    for ((i, pen) in PENS.withIndex()) {
      val (one, other) = real[i] to made[i]
      val by = other.centerY() - one.centerY()
      val isSame =
        abs(by - PENS.size * APART) < NEAR &&
          abs(one.left - other.left) < NEAR &&
          abs(one.right - other.right) < NEAR &&
          abs(one.height() - other.height()) < NEAR
      check(isSame) { "$pen: made as $other, and the library's is $one" }
    }
    waits(isOn = false) // now it hands them over after all
    SystemClock.sleep(LATER)
    arrives()
    draws(PENS.first())
    arrives()
  }

  /** You leave: all of it is in the file, and soon. */
  private fun leaves() {
    waits(isOn = true)
    PENS.forEach(::draws)
    on.main(its.screen::leave)
    on.wait("the wksht closed", its.screen::isDestroyed)
    its = Penned(on)
    arrives()
  }

  /** It can't be put on its page: you're asked, and it's all still there to try it again. */
  private fun asks() {
    waits(isOn = true)
    draws(PENS.first())
    val pencil = Its(Its(its.sheet).get<Pencil>("pencil"))
    val theirs = pencil.get<InProgressStrokesFinishedListener>(THEIRS)
    val fails =
      object : InProgressStrokesFinishedListener {
        override fun onStrokesFinished(strokes: Map<InProgressStrokeId, Stroke>): Unit =
          throw IOException("not now")
      }
    pencil.set(THEIRS, fails)
    on.main(its.screen::leave)
    on.wait("it asks") { on.has("Try again") }
    check(!its.screen.isFinishing) { "it closed without the last stroke" }
    pencil.set(THEIRS, theirs)
    on.press("Try again")
    on.wait("the wksht closed after that", its.screen::isDestroyed)
    its = Penned(on)
    arrives()
  }

  /** Has the library wait for good before it hands the next one over, or go on. */
  private fun waits(isOn: Boolean) {
    on.main {
      val live = its.sheet.part<View>(PdfR.id.pdf_wet_strokes_view)
      val shapes = Its(live).get<View>("inProgressShapesView")
      val strokes = Its(Its(shapes).get<Any>("initializedState")).get<Any>(STROKES)
      Its(strokes).call("setPauseStrokeCohortHandoffs", isOn)
    }
  }

  private fun draws(pen: String) {
    on.main { Its(its.desk.pens).call("use", Ink.of(pen)) }
    val y = TOP + count * APART
    count++
    its.pen(150f to y, 200f to y + 4, 250f to y, end = MotionEvent.ACTION_UP)
  }

  private fun arrives() {
    on.wait("all of it on its page") { !its.desk.isOnItsWay() }
    its.rests()
    check(shapes().size == count) { "there are ${shapes()}, and not $count" }
  }

  /** Gives where each stroke is: a pencil's can be in several pieces. */
  private fun shapes(): List<RectF> =
    Pencil.whole(its.all()).map { pieces ->
      RectF().also { all ->
        pieces.forEach { all.union((it.annotation as StampAnnotation).bounds) }
      }
    }

  private companion object {
    val PENS = listOf("PEN 2 #000000", "PENCIL 2 #0000FF", "PEN 6 #FF0000")
    const val STROKES = "inProgressStrokesManager"
    const val THEIRS = "theirs"
    const val TOP = 60f
    const val APART = 30f
    const val NEAR = 0.5f

    /** Longer than the library waits by itself, in ms. */
    const val LATER = 1000L
  }
}
