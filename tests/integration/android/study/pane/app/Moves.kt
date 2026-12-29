package study.pane.app

import android.content.Intent
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import kotlin.math.abs

/**
 * What the lasso moves while a save goes on: it counts from when the pen is lifted.
 *
 * Whatever comes next waits for it, or leaves it alone: leaving, Home, Undo, the eraser, the pen,
 * and another loop. The save is a real one, held right before it puts the file in its place.
 */
internal class Moves(private val on: Inside) {
  private var its = Penned(on)
  private val desk
    get() = its.desk

  private val sheet
    get() = its.sheet

  /** Does all of it. */
  fun run() {
    leaves()
    closes()
    home()
    steps()
    writes()
    turns()
    erases()
    after()
    both()
    twice()
    names()
    never()
    found()
    on.close(its.screen)
  }

  /** Does this while a save of what was just written can't finish, and then lets it. */
  private fun saving(does: () -> Unit) {
    synchronized(Store.lock) {
      on.main { desk.saves.save() }
      on.wait("a save") { desk.saves.isWriting && desk.saves.isHeld() }
      does()
      SystemClock.sleep(MOMENT)
    }
  }

  /** Says whether the save has come to the lock, with all that's done on the screen behind it. */
  private fun Saves.isHeld() =
    isWriting &&
      !sheet.isApplyEditsInProgress &&
      !its.undo.isBusy &&
      Thread.getAllStackTraces().any { (thread, at) ->
        thread.state == Thread.State.BLOCKED &&
          at.firstOrNull()?.className == Paper::class.java.name
      }

  /** Puts a stroke at each of these heights, and nothing else is there. */
  private fun strokes(vararg y: Float) {
    if (its.all().isNotEmpty()) {
      rubs(150f to 200f, 150f to 700f)
      its.has(0)
    }
    for (at in y) its.write(its.stroke(x = LEFT, y = at))
  }

  /** Does so, and saves: that closes their outlines, which the pens' own already are. */
  private fun saved(vararg y: Float) {
    strokes(*y)
    on.main { desk.saves.save() }
    on.wait(SAVED) { desk.saves.isDone() && !sheet.isChanged() }
    its.rests()
  }

  private fun rubs(vararg places: Pair<Float, Float>) {
    its.drag(*places, end = MotionEvent.ACTION_UP, to = desk.rub::touch)
  }

  /** Draws a loop around everything from one height to another. */
  private fun picks(from: Float, to: Float) {
    on.main { desk.lasso.on(now = true) }
    val top = from - 15
    val bottom = to + 15
    val around = arrayOf(80f to top, 230f to top, 230f to bottom, 80f to bottom)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = desk.lasso::touch)
    on.wait("the loop picks it") { desk.lasso.page() == 0 }
  }

  private fun drags(from: Float, to: Float) {
    val places = arrayOf(150f to from + 2, 150f to (from + to) / 2, 150f to to + 2)
    its.drag(*places, end = MotionEvent.ACTION_UP, to = desk.lasso::touch)
  }

  /** Moves what's at this height to another one. */
  private fun shifts(from: Float, to: Float) {
    picks(from, from)
    drags(from, to)
  }

  /** Checks at which heights there's something. */
  private fun has(what: String, vararg y: Float) {
    its.has(y.size)
    val there = its.all().map { (it.annotation as StampAnnotation).bounds.centerY() }.sorted()
    val isSame = there.zip(y.sorted()).all { (one, other) -> abs(one - other) < NEAR }
    check(isSame) { "$what: there's something at $there, and not at ${y.toList()}" }
  }

  private fun step(forward: Boolean) {
    on.main { sheet.step(forward) }
    on.wait("nothing waiting") { !sheet.isWaiting() }
  }

  /** You move something, and leave right away. */
  private fun leaves() {
    strokes(300f)
    saving {
      shifts(300f, to = 400f)
      on.main(its.screen::leave)
    }
    on.wait("the wksht closed", its.screen::isDestroyed)
    its = Penned(on)
    has("left", 400f)
  }

  /**
   * What's in the file in the moment the wksht may close has the move too.
   *
   * Closing takes a moment itself, and a move that isn't waited for can still get in then, or not.
   */
  private fun closes() {
    val file = File(Store.here(on.targetContext), Inside.WKSHT)
    val left = File(on.targetContext.cacheDir, "left.pdf")
    left.delete()
    strokes(300f)
    var isLeft = false
    saving {
      shifts(300f, to = 400f)
      on.main {
        desk.saves.save {
          file.copyTo(left)
          isLeft = true
        }
      }
    }
    on.wait("it may close") { isLeft }
    on.close(its.screen)
    left.copyTo(file, overwrite = true)
    its = Penned(on)
    has("as it closed", 400f)
  }

  /** You move something, and press Home. Android can end the app then, so it's saved right away. */
  private fun home() {
    strokes(300f)
    saving {
      shifts(300f, to = 400f)
      val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      on.targetContext.startActivity(home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      on.wait("Home") { !its.screen.isFront }
    }
    on.wait("it's saved in the back") { desk.saves.isDone() && !sheet.isChanged() }
    check(!its.screen.isFront) { "it came back" }
    on.close(its.screen)
    its = Penned(on)
    has("Home", 400f)
  }

  /** Undo right after it takes back that, and not what was written before it. */
  private fun steps() {
    strokes(300f)
    saving {
      shifts(300f, to = 400f)
      on.main { sheet.step(forward = false) }
    }
    on.wait("Undo") { !sheet.isWaiting() }
    has("Undo", 300f)
    step(forward = true)
    has("Redo", 400f)
  }

  /** The pen right after it: what it writes is a step after that. */
  private fun writes() {
    strokes(300f)
    saving {
      shifts(300f, to = 400f)
      on.main { desk.lasso.on(now = false) }
      on.main { Its(desk.pens).call("use", Ink.of("PEN 3 #DD0000")) }
      its.pen(100f to 500f, 150f to 500f, 200f to 500f, end = MotionEvent.ACTION_UP)
    }
    has("written", 400f, 500f)
    step(forward = false)
    has("the stroke undone", 400f)
    step(forward = false)
    has("the move undone", 300f)
    repeat(2) { step(forward = true) }
    has("both again", 400f, 500f)
  }

  /**
   * The eraser and a move keep their order, whichever of them looks first once a save is over.
   *
   * That's chance otherwise: each looks every 40 ms.
   */
  private fun turns() {
    for (first in listOf(desk.rub, desk.lasso)) {
      val who = first.javaClass.simpleName
      strokes(300f)
      waiting(first) {
        shifts(300f, to = 400f)
        on.main { desk.lasso.clear() }
        rubs(150f to 280f, 150f to 320f)
      }
      has("moved away before the eraser, $who first", 400f)
      strokes(300f)
      waiting(first) {
        rubs(150f to 380f, 150f to 420f)
        shifts(300f, to = 400f)
      }
      has("moved there after the eraser, $who first", 400f)
    }
  }

  /** Does this as if a save were under way, and has one of the two look right as it's over. */
  private fun waiting(first: View, does: () -> Unit) {
    val writing = Its(desk.saves)
    on.main { writing.set(WRITING, true) }
    does()
    on.main {
      writing.set(WRITING, false)
      Its(first).call("work")
    }
  }

  /** The eraser after it takes what's in the new place, and nothing in the old one. */
  private fun erases() {
    strokes(300f, 350f)
    saving {
      shifts(300f, to = 400f)
      shifts(350f, to = 450f)
      on.main { desk.lasso.clear() }
      rubs(150f to 280f, 150f to 370f)
      rubs(150f to 440f, 150f to 470f)
    }
    has("erased", 400f)
    step(forward = false)
    has("the eraser undone", 400f, 450f)
    step(forward = false) // the first rub took nothing, so it's no step
    has("the second move undone", 350f, 400f)
  }

  /** The eraser before it takes nothing that's moved there only then. */
  private fun after() {
    strokes(300f)
    saving {
      rubs(150f to 380f, 150f to 420f)
      shifts(300f, to = 400f)
    }
    has("moved there after the eraser", 400f)
  }

  /** What was picked is erased by a rub that was before it: the rest is moved. */
  private fun both() {
    strokes(300f, 330f)
    saving {
      rubs(150f to 290f, 150f to 310f)
      picks(300f, to = 330f)
      drags(330f, to = 430f)
    }
    has("the rest", 430f)
    step(forward = false)
    has("the rest, undone", 330f)
    step(forward = false)
    has("the eraser before it, undone", 300f, 330f)
  }

  /** Two moves of the same, and another loop: each is a step. */
  private fun twice() {
    strokes(300f, 500f)
    saving {
      shifts(300f, to = 400f)
      drags(400f, to = 450f)
      shifts(500f, to = 550f)
      shifts(450f, to = 350f)
    }
    has("four moves", 350f, 550f)
    step(forward = false)
    has("three", 450f, 550f)
    step(forward = false)
    has("two", 450f, 500f)
    step(forward = false)
    has("one", 400f, 500f)
    repeat(3) { step(forward = true) }
    has("four again", 350f, 550f)
  }

  /** A save that's only beginning still gives each stroke another name. */
  private fun names() {
    strokes(300f)
    picks(300f, to = 300f)
    on.main { Its(desk.saves).set(WRITING, true) }
    drags(300f, to = 400f)
    val was = its.all().single().key
    on.main { its.undo.before(sheet::apply) }
    on.wait(SAVED) { !desk.saves.isWriting }
    has("under its new name", 400f)
    check(its.all().single().key != was) { "it kept its name" }
    step(forward = false)
    has("undone under its new name", 300f)
  }

  /**
   * A save after which its new name isn't known: it's found by what it looks like.
   *
   * That's so on a page nothing was written on since the wksht was opened, when it's picked and
   * moved while the library is still at it. And it would be if the library gave no names at all.
   */
  private fun found() {
    saved(300f, 500f)
    on.close(its.screen)
    its = Penned(on)
    val other = its.stroke(x = LEFT, y = 300f) as StampAnnotation
    its.write(StampAnnotation(1, other.bounds, other.pdfObjects))
    unknown(isLost = false) {
      shifts(300f, to = 400f)
      drags(400f, to = 450f)
    }
    has("on a page without a step", 450f, 500f)
    step(forward = false)
    has("the second undone", 400f, 500f)
    step(forward = false)
    has("both undone", 300f, 500f)
    unknown(isLost = true) {
      shifts(300f, to = 400f)
      on.main { desk.lasso.clear() }
    }
    has("without any names", 400f, 500f)
    pencil()
    stays()
    partly()
  }

  /** What's only picked, and not moved yet, is found again too: you can still drag it. */
  private fun stays() {
    saved(300f, 500f)
    on.main {
      desk.lasso.on(now = false)
      Its(desk).call("pick") // or a pen is still in use, and the lasso is put away
    }
    unknown(isLost = true) { picks(300f, to = 300f) }
    check(on.main(desk.lasso::page) == 0) { "it isn't picked anymore" }
    drags(300f, to = 400f)
    has("picked before the save", 400f, 500f)
  }

  /**
   * Of two strokes that were moved together, one isn't found: neither is moved.
   *
   * The other one was moved once more by itself, and is found. But it isn't where that move began.
   */
  private fun partly() {
    saved(300f, 330f)
    unknown(isLost = true) {
      picks(300f, to = 330f)
      drags(300f, to = 400f)
      shifts(430f, to = 500f)
      on.main {
        val (both, one) = Its(desk.lasso).get<List<Moving>>("moves")
        check(both.from.size == 2 && one.from.size == 1) { "that's not what was to be moved" }
        val gone = both.from.first { stroke -> !one.has(listOf(stroke)) }.key
        val other = KeyedPdfAnnotation(gone, its.stroke(x = LEFT, y = 600f))
        Its(both).set("from", both.from.map { if (it.key == gone) other else it })
      }
    }
    check(on.main { !desk.lasso.isBusy() && desk.lasso.page() == -1 }) { "it's still picked" }
    has("when one of them isn't found", 300f, 330f)
  }

  /** A large pencil stroke is in pieces, and a save rounds each: all of it is moved. */
  private fun pencil() {
    strokes()
    on.main { desk.lasso.on(now = false) }
    on.main { Its(desk.pens).call("use", Ink.of("PENCIL 12 #0000DD")) }
    val back = arrayOf(100f to 300f, 210f to 310f, 100f to 325f, 210f to 335f, 100f to 350f)
    its.pen(*back, end = MotionEvent.ACTION_UP)
    SystemClock.sleep(MOMENT)
    on.wait("the ink on its page") { !sheet.isDrawing() }
    its.rests()
    val was = its.places().map { it.centerY() }.sorted()
    check(was.size > 1) { "it's in ${was.size} pieces" }
    unknown(isLost = true) {
      picks(280f, to = 360f)
      its.drag(150f to 310f, 150f to 410f, end = MotionEvent.ACTION_UP, to = desk.lasso::touch)
    }
    has("a pencil stroke", *was.map { it + 100 }.toFloatArray())
  }

  /** Does this while the library is about to save, and has it know the names afterward, or not. */
  private fun unknown(isLost: Boolean, does: () -> Unit) {
    var isNoted = false
    on.main {
      Its(desk.saves).set(WRITING, true)
      its.undo.before { isNoted = true }
    }
    on.wait("what's there is noted") { isNoted }
    if (isLost) on.main { Its(its.undo).set("noted", null) }
    does()
    on.main { sheet.apply() }
    on.wait(SAVED) { !desk.saves.isWriting }
  }

  /** A stroke that never gets onto its page holds it back: nothing waits for good. */
  private fun never() {
    strokes(300f)
    val ink = Its(sheet).get<Any>("strokes")
    on.main { Its(ink).call("increment") }
    shifts(300f, to = 400f)
    check(on.main(desk.lasso::isBusy)) { "it isn't waited for" }
    on.wait("nothing waits for it anymore") { !desk.lasso.isBusy() }
    on.main { desk.saves.save() }
    on.wait("a save without it") { desk.saves.isDone() && !sheet.isChanged() }
    on.main { Its(ink).call("decrement") }
    repeat(40) { // it isn't waited for anymore, and may be saved as soon as it's moved
      if (its.places().single().centerY() < 350f) SystemClock.sleep(50)
    }
    has("moved once it can be", 400f)
  }

  private companion object {
    /** Where each stroke begins, in points, and how far off a height can be. */
    const val LEFT = 100f
    const val NEAR = 6f

    /** Long enough for whatever doesn't wait to be done. */
    const val MOMENT = 500L

    /** What says that a save is under way (Saves). */
    const val WRITING = "isWriting"

    /** What a save is waited for as. */
    const val SAVED = "it's saved"
  }
}
