package study.pane.app

import android.os.SystemClock
import android.view.MotionEvent
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.runBlocking

/**
 * The library's own program ended, and a stroke that was moved or erased isn't found again.
 *
 * All the rest is saved then (the user, 2026.12.30): the erased one is there again, and the moved
 * one is at both places. It hasn't been seen to happen, so here it's made to.
 */
internal class Lost(private val on: Inside) {
  private val its = Penned(on)
  private val steady = checkNotNull(its.sheet.model.editablePdfDocument) as Steady
  private val held = Held(on, its)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    writes(200f)
    writes(300f)
    saves("two of them")
    has("two of them", 200f, 300f)
    before()
    midway()
    on.close(its.screen)
  }

  /** It ended before the save, and what the new one calls them isn't known. */
  private fun before() {
    erases(200f)
    shifts(300f, to = 400f)
    writes(500f)
    ends()
    runBlocking { steady.wake() }
    Its(steady).set("names", mapOf(0 to emptyMap<String, String>()))
    saves("before the save")
    has("before the save", 200f, 300f, 400f, 500f)
  }

  /** It ended after it took them in, so it's given them once more, and doesn't find them then. */
  private fun midway() {
    erases(500f)
    shifts(400f, to = 600f)
    writes(650f)
    held.hold(Held.Step.WRITE) {
      for (step in Its(steady).get<List<Any>>("steps")) {
        Its(step).set("was", mapOf(0 to emptyList<KeyedPdfAnnotation>()))
      }
      ends()
    }
    saves("in the middle of it")
    has("in the middle of it", 200f, 300f, 400f, 500f, 600f, 650f)
    erases(200f)
    saves("one that came back, erased again")
    has("one that came back, erased again", 300f, 400f, 500f, 600f, 650f)
  }

  private fun ends() {
    on.asks("shell kill -9 \$(pgrep -f app:androidx.pd[f])")
  }

  private fun writes(y: Float) {
    its.write(its.stroke(x = LEFT, y = y))
  }

  private fun erases(y: Float) {
    val places = arrayOf(LEFT + 10 to y - 6, LEFT + 10 to y + 10)
    its.drag(*places, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait("the end of the rub") { !its.desk.rub.isBusy() && !its.undo.isBusy }
  }

  /** Moves what's at this height to another one, with the lasso. */
  private fun shifts(from: Float, to: Float) {
    its.loop(isOn = true)
    val around = arrayOf(80f to from - 15, 230f to from - 15, 230f to from + 15, 80f to from + 15)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = its.desk.lasso::touch)
    on.wait("the loop picks it") { its.desk.lasso.page() == 0 }
    val places = arrayOf(150f to from + 2, 150f to (from + to) / 2, 150f to to + 2)
    its.drag(*places, end = MotionEvent.ACTION_UP, to = its.desk.lasso::touch)
    its.rests()
    its.loop(isOn = false)
  }

  private fun saves(what: String) {
    val end = SystemClock.uptimeMillis() + MOST
    on.main { its.desk.saves.save() }
    while (!on.main { its.desk.saves.isDone() && !its.sheet.isChanged() }) {
      check(SystemClock.uptimeMillis() < end) { "$what: it's never saved" }
      SystemClock.sleep(100)
    }
    its.rests()
  }

  private fun has(what: String, vararg y: Float) {
    its.has(y.size) // the page shows it too
    val there = Held.written(file).map { it.place.top }.sorted()
    val isSo =
      there.size == y.size && there.zip(y.toList()).all { (one, at) -> abs(one - at) < NEAR }
    check(isSo) { "$what: there's something at $there in the file, and not at ${y.toList()}" }
  }

  private companion object {
    const val LEFT = 100f
    const val NEAR = 6f

    /** How long a save can take, in ms. */
    const val MOST = 20_000L
  }
}
