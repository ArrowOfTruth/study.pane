package study.pane.app

import android.view.MotionEvent
import androidx.pdf.annotation.content.StampAnnotation

/**
 * The eraser while a save goes on: it looks at the page only once that's done.
 *
 * What it passed over goes then, and what's written meanwhile stays, also right there. Each is a
 * step of its own for Undo and Redo, in the order they were done.
 */
internal class Rubs(private val on: Inside) {
  private val its = Penned(on)
  private val desk = its.desk
  private val sheet = its.sheet

  /** Does all of it. */
  fun run() {
    for ((pen, y) in listOf(PEN to 450f, LEAD to 450f, LIGHT to 450f, LIGHT to WORDS)) {
      stays("$pen at $y", pen, y)
    }
    saves()
    turns()
    on.close(its.screen)
  }

  private fun use(pen: String) {
    on.main { Its(desk.pens).call("use", Ink.of(pen)) }
  }

  /** Has the wksht think that a save goes on, or that it's done. */
  private fun save(on: Boolean) {
    this.on.main { Its(desk.saves).set("isWriting", on) }
  }

  /** Puts a stroke there that was written before all of it. */
  private fun old(y: Float) {
    its.write(its.stroke(x = OLD, y = y))
  }

  /** Writes over that place, starting at another one. */
  private fun writes(x: Float, y: Float) {
    its.pen(x to y, x + 40 to y, x + 120 to y, 240f to y, end = MotionEvent.ACTION_UP)
  }

  /** Erases across that place, with the pen's button. */
  private fun erases(y: Float) {
    its.pen(150f to y - 20, 150f to y + 20, end = MotionEvent.ACTION_UP, from = 0)
  }

  /** Checks which strokes there are, by where each begins. */
  private fun has(what: String, vararg left: Float) {
    its.has(left.size)
    val there = its.all().map { (it.annotation as StampAnnotation).bounds }
    check(left.all { x -> there.any { it.left in x - NEAR..x + NEAR } }) { "$what: $there" }
  }

  private fun step(forward: Boolean) {
    on.main { sheet.step(forward) }
    on.wait("nothing waiting") { !sheet.isWaiting() }
  }

  private fun stays(what: String, pen: String, y: Float) {
    old(y)
    use(pen)
    save(on = true)
    erases(y)
    writes(x = NEW, y = y)
    save(on = false)
    has("$what, the eraser before it", NEW)
    step(forward = false)
    has("$what, Undo")
    step(forward = false)
    has("$what, Undo again", OLD)
    step(forward = true)
    has("$what, Redo")
    step(forward = true)
    has("$what, Redo again", NEW)
    erases(y)
    has("$what, the eraser after it")
  }

  /** The same with a real save, which gives every stroke another name. */
  private fun saves() {
    use(PEN)
    old(500f)
    save(on = true)
    erases(500f)
    writes(x = NEW, y = 500f)
    on.wait("the ink on its page") { !sheet.isDrawing() }
    on.main { checkNotNull(sheet.undo).before(sheet::apply) }
    on.wait("it's saved") { !desk.saves.isWriting }
    has("after the save", NEW)
    step(forward = false)
    step(forward = false)
    has("Undo twice after the save", OLD)
    step(forward = true)
    step(forward = true)
    has("Redo twice after the save", NEW)
    erases(500f)
    has("the eraser after the save")
  }

  /** Several rubs, with something written between them: each takes what was there before it. */
  private fun turns() {
    old(550f)
    old(600f)
    save(on = true)
    erases(550f)
    writes(x = NEW, y = 550f)
    erases(600f)
    save(on = false)
    has("two rubs", NEW)
    step(forward = false)
    has("the second rub undone", NEW, OLD)
    step(forward = false)
    has("what's between them undone", OLD)
    step(forward = false)
    has("the first rub undone", OLD, OLD)
    repeat(3) { step(forward = true) }
    has("all of it again", NEW)
    save(on = true)
    erases(550f)
    writes(x = OTHER, y = 550f)
    erases(550f)
    save(on = false)
    has("a rub over each")
    step(forward = false)
    has("the last rub undone", OTHER)
    step(forward = false)
    has("what's before it undone")
    step(forward = false)
    has("the rub before that undone", NEW)
  }

  private companion object {
    const val PEN = "PEN 3 #DD0000"
    const val LEAD = "PENCIL 1.5 #2B2B2B"
    const val LIGHT = "HIGHLIGHTER 24 #FFFF00"

    /** Where the words are on the page, in points. */
    const val WORDS = 76f

    /** Where each stroke begins, and how far off that can be, in points. */
    const val OLD = 100f
    const val NEW = 40f
    const val OTHER = 70f
    const val NEAR = 14f
  }
}
