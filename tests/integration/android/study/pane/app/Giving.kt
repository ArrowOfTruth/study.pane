package study.pane.app

import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.authoring.InProgressStrokesView
import androidx.ink.strokes.Stroke
import androidx.pdf.R as PdfR
import androidx.pdf.annotation.content.StampAnnotation
import java.io.IOException
import java.lang.reflect.Proxy
import java.util.concurrent.CompletableFuture
import kotlin.math.abs

/**
 * What the pen writes is saved, also when the ink library never hands it over.
 *
 * It's still seen then, so nobody would know. What doesn't come in half a second is put on its page
 * without the library, and if that can't be done, the wksht doesn't close without asking.
 */
internal class Giving(private val on: Inside) {
  private var its = Penned(on)
  private var count = 0

  /** Hands over what the library was to hand over, once it did. */
  private var kept: (() -> Any?)? = null

  /** Does all of it. */
  fun run() {
    for (pen in PENS) {
      draws(pen)
      arrives() // one by one, so they're in the order they were drawn
    }
    same()
    leaves()
    home()
    asks()
    marks()
    on.close(its.screen)
  }

  /**
   * Without any save: what the library keeps is put on its page half a second after the pen lifts.
   *
   * How fast the tablet is doesn't count. The screen's own thread is asked at that time, after all
   * that was due before. So what the app puts off for too long isn't done by then, and all it does
   * on time is, however long the tablet takes to draw. Meanwhile the app may not have the screen's
   * thread wait or work for long (Standing).
   */
  fun soon() {
    val standing = Standing(WORKS)
    for (pen in PENS) {
      waits(isOn = true)
      draws(pen)
      val made = CompletableFuture<Boolean>()
      val at = SystemClock.uptimeMillis() + SOON
      val wet = Its(its.sheet).lazy<Wet>("wet")
      Handler(Looper.getMainLooper()).postAtTime({ made.complete(!wet.isLeft()) }, at)
      standing.looks("$pen: the screen's thread is asked", made::isDone)
      check(made.get()) { "$pen: nothing was put on its page in $SOON ms. $standing" }
      val so = standing.looks("$pen: it's on its page") { !its.desk.isOnItsWay() }
      check(so < SHORT) { "$pen: only $so ms later. $standing" }
      isMade()
      arrives(pen)
      waits(isOn = false) // now it hands it over after all
      SystemClock.sleep(LATER)
      arrives("$pen, handed over after that")
    }
    on.tells("$standing")
    on.close(its.screen)
  }

  /**
   * A save without leaving: each is on its page once, as the library makes them, and in that order.
   *
   * Both are looked at after that save, since it rounds them.
   */
  private fun same() {
    waits(isOn = true)
    PENS.forEach(::draws)
    on.main { its.desk.saves.save() }
    arrives()
    isMade()
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    val (real, made) = shapes().chunked(PENS.size)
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

  /** You go Home, where the library draws nothing any more: all of it is in the file. */
  private fun home() {
    waits(isOn = true)
    PENS.forEach(::draws)
    its.home()
    on.wait("it's saved in the back", its::isSaved)
    on.close(its.screen)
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
    on.wait("it asks") { Its(its.desk.saves).get("isAsking") }
    check(!its.screen.isFinishing) { "it closed without the last stroke" }
    pencil.set(THEIRS, theirs)
    on.press("Try again")
    on.wait("the wksht closed after that", its.screen::isDestroyed)
    its = Penned(on)
    arrives()
  }

  /** A mark along words, after a stroke that never comes: it's only that, and no ink over it. */
  private fun marks() {
    waits(isOn = true)
    draws(PENS.first())
    takes("HIGHLIGHTER 24 #FFFF00")
    its.pen(20f to WORDS, 60f to WORDS, 140f to WORDS, 200f to WORDS, end = MotionEvent.ACTION_UP)
    count++
    on.main { its.desk.saves.save() }
    arrives()
    isMade()
    val mark = shapes().single { abs(it.centerY() - WORDS) < APART / 2 && it.height() > THIN }
    check(mark.left > WORD) { "it isn't along the words: $mark" }
    on.close(its.screen)
    its = Penned(on)
    arrives()
  }

  /**
   * Android makes the screen again right after a stroke, as when the language is changed.
   *
   * What was still on its way is in the file, and on the new one.
   */
  fun anew() {
    for (pen in PENS) for (time in TIMES) {
      draws(pen)
      SystemClock.sleep(time)
      val old = its
      its = Penned(on, on.opens(WkshtActivity::class) { on.main(old.screen::recreate) })
      on.wait("$pen, made again after $time ms: it's saved") { !old.desk.saves.isUnderWay() }
      arrives("$pen, made again after $time ms")
    }
    for (pen in PENS) {
      waits(isOn = true)
      draws(pen)
      val old = its
      its = Penned(on, on.opens(WkshtActivity::class) { on.main(old.screen::recreate) })
      arrives("$pen, made again before it's handed over")
    }
    on.close(its.screen)
  }

  /**
   * Has the library hand nothing over from now on, or go on with it.
   *
   * It goes as with a fault it had (Guard): what it hands over is lost on the way, so it goes on
   * showing it, and all that comes after that waits. Only having it pause isn't enough: it goes on
   * by itself half a second after a stroke, and once it has something new to draw on.
   */
  private fun waits(isOn: Boolean) {
    on.main {
      val gives = kept
      kept = null
      if (isOn) keeps() else gives?.invoke()
    }
  }

  private fun keeps() {
    val live = its.sheet.part<InProgressStrokesView>(PdfR.id.pdf_wet_strokes_view)
    live.eagerInit() // a wksht that has just opened has nothing to draw with yet
    val shapes = Its(live).get<View>("inProgressShapesView")
    val strokes = Its(Its(Its(shapes).get<Any>("initializedState")).get<Any>(STROKES))
    val real = strokes.get<Any>(HANDS)
    val kind = Class.forName("androidx.ink.authoring.internal.InProgressStrokesRenderHelper")
    val stands =
      Proxy.newProxyInstance(kind.classLoader, arrayOf(kind)) { _, asked, given ->
        val goes = { asked.invoke(real, *given.orEmpty()) }
        if (asked.name == "requestStrokeCohortHandoffToHwui") {
          kept = {
            strokes.set(HANDS, to = real)
            goes()
          }
          null
        } else {
          goes()
        }
      }
    strokes.set(HANDS, to = stands)
  }

  /** Checks that it's the app that put them there, and not the library after all. */
  private fun isMade() {
    check(on.main { Its(its.sheet).get("isGiven") }) { "the library handed them over" }
  }

  private fun takes(pen: String) {
    on.main { Its(its.desk.pens).call("use", Ink.of(pen)) }
  }

  private fun draws(pen: String) {
    takes(pen)
    val y = TOP + count * APART
    count++
    its.pen(150f to y, 200f to y + 4, 250f to y, end = MotionEvent.ACTION_UP)
  }

  private fun arrives(what: String = "") {
    on.wait("$what: all of it on its page") { !its.desk.isOnItsWay() }
    its.rests()
    check(shapes().size == count) { "$what: there are ${shapes()}, and not $count" }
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
    const val HANDS = "inProgressStrokesRenderHelper"
    const val THEIRS = "theirs"
    val TIMES = listOf(0L, 20L, 300L)
    const val TOP = 60f
    const val APART = 24f

    /** Where the words are on the page, in points. */
    const val WORDS = 76f

    /** What's higher isn't from a pen, and ink begins further left than the words do, in points. */
    const val THIN = 12f
    const val WORD = 20f

    /** A save rounds each side to a whole point. */
    const val NEAR = 1.5f

    /** By when it has to be put there, in ms: half a second, and some. */
    const val SOON = 950L

    /** How long the screen's thread may run on the processor at once, in ms: 47 at most so far. */
    const val WORKS = 500L

    /** How long that can take, in ms: a pencil's stroke is cut into shapes first. */
    const val SHORT = 500L

    /** Longer than the library waits by itself, in ms. */
    const val LATER = 1000L
  }
}
