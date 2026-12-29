package study.pane.app

import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import androidx.pdf.viewer.fragment.R as ViewerR

/**
 * Undo and Redo around a save and a rub, and what each end and button of the pen does.
 *
 * What was written while the page was being saved has to be there, once, and be what Undo takes
 * first.
 */
internal class Redoing(private val on: Inside) {
  private val its = Penned(on)
  private val desk = its.desk
  private val sheet = its.sheet
  private val undo = its.undo

  /** Does all of it. */
  fun run() {
    rubs()
    meanwhile()
    ends()
    hidden()
    holds()
    on.close(its.screen)
  }

  private fun step(forward: Boolean, vararg left: Float) {
    on.main { sheet.step(forward) }
    on.wait("the step") { !sheet.isWaiting() }
    its.rests()
    has(*left)
  }

  /** Checks that the strokes there are at these heights, and no others. */
  private fun has(vararg left: Float) {
    val all = its.places().map { it.top }.sorted()
    check(all == left.toList()) { "the strokes are at $all, and not at ${left.toList()}" }
  }

  private fun line(y: Float) = its.stroke(x = 100f, y = y)

  private fun save() {
    on.main { desk.saves.save() }
    on.wait("it's saved") { desk.saves.isDone() && !sheet.isChanged() }
    its.rests()
  }

  /** One rub over several strokes is one step, there and back, also after a save. */
  private fun rubs() {
    for (y in listOf(100f, 200f, 300f)) its.write(line(y))
    its.drag(150f to 80f, 150f to 220f, end = MotionEvent.ACTION_UP, to = desk.rub::touch)
    its.rests()
    has(300f)
    step(forward = false, 100f, 200f, 300f)
    step(forward = true, 300f)
    save()
    has(300f)
    step(forward = false, 100f, 200f, 300f)
    step(forward = true, 300f)
    step(forward = false, 100f, 200f, 300f)
    save()
  }

  /** A stroke that gets to the page between the save and its end: it's the next to undo. */
  private fun meanwhile() {
    its.write(line(400f))
    step(forward = false, 100f, 200f, 300f)
    its.write(line(500f))
    step(forward = false, 100f, 200f, 300f)
    val hears = undo.renamed
    on.main {
      undo.renamed = { names, all ->
        hears(names, all)
        undo.add(listOf(line(600f)))
      }
    }
    its.write(line(700f))
    its.write(line(800f))
    step(forward = false, 100f, 200f, 300f, 700f) // so there's one to redo when the save begins
    on.main { desk.saves.save() }
    on.wait("it's saved, but for what came after") { desk.saves.isDone() }
    its.rests()
    on.main { undo.renamed = hears }
    has(100f, 200f, 300f, 600f, 700f)
    check(!on.main { undo.can(forward = true) }) { "there's something to redo out of nowhere" }
    step(forward = false, 100f, 200f, 300f, 700f)
    step(forward = false, 100f, 200f, 300f)
    save()
  }

  /** Hands the page the pen's touches, from down to up. */
  private fun pen(vararg places: Pair<Float, Float>, tool: Int = PEN, button: Int = 0) {
    val page = on.main { sheet.part<View>(ViewerR.id.pdfContentLayout) }
    val last = places.lastIndex + 1
    for ((i, place) in (places.toList() + places.last()).withIndex()) {
      val action =
        when (i) {
          0 -> MotionEvent.ACTION_DOWN
          last -> MotionEvent.ACTION_UP
          else -> MotionEvent.ACTION_MOVE
        }
      on.main {
        desk.rest.touch()
        val (x, y) = place
        val event = its.touch(action = action, x = x, y = y, tool = tool, button = button)
        desk.hand.onTouch(page, event)
      }
    }
    on.wait("the ink on its page") { !sheet.isDrawing() }
    its.rests()
  }

  /** The pen's other end erases, and so does its button, however the pen tells of it. */
  private fun ends() {
    pen(150f to 90f, 150f to 110f, tool = MotionEvent.TOOL_TYPE_ERASER)
    has(200f, 300f)
    pen(150f to 190f, 150f to 210f, button = MotionEvent.BUTTON_STYLUS_PRIMARY)
    has(300f)
    val hover = its.touch(action = HOVER, x = 150f, y = 290f, button = MotionEvent.BUTTON_SECONDARY)
    on.main { desk.hand.hover(hover) }
    pen(150f to 290f, 150f to 310f)
    has()
    repeat(3) { on.main { sheet.step(forward = false) } }
    on.wait("the steps") { !sheet.isWaiting() }
    its.rests()
    has(100f, 200f, 300f)
    val tail = KeyEvent.KEYCODE_STYLUS_BUTTON_TAIL
    check(on.main { desk.hand.key(Inside.key(tail)) }) { "the button isn't the pen's" }
    pen(150f to 90f, 150f to 110f)
    on.main { desk.hand.key(KeyEvent(KeyEvent.ACTION_UP, tail)) }
    has(200f, 300f)
    step(forward = false, 100f, 200f, 300f)
  }

  /** While what you wrote is hidden, neither the eraser nor the lasso can touch it. */
  private fun hidden() {
    on.main { desk.pens.hide() }
    pen(150f to 90f, 150f to 110f, tool = MotionEvent.TOOL_TYPE_ERASER)
    val lasso = desk.lasso
    on.main { lasso.on(now = true) }
    pen(80f to 90f, 300f to 90f, 300f to 130f, 80f to 130f)
    check(lasso.page() == -1) { "it picked what can't be seen" }
    on.main {
      lasso.on(now = false)
      desk.pens.hide()
    }
    its.rests()
    has(100f, 200f, 300f)
  }

  /** While the pen has to wait, a finger doesn't, and a stroke that began before goes on. */
  private fun holds() {
    val page = on.main { sheet.part<View>(ViewerR.id.pdfContentLayout) }
    val sends = { action: Int, tool: Int ->
      on.main {
        val event = its.touch(action = action, x = 400f, y = 700f, tool = tool)
        desk.hand.onTouch(page, event)
        Its(desk.hand).get<Collection<*>>("kept").size
      }
    }
    on.main { desk.hand.hold(on = true) }
    check(sends(MotionEvent.ACTION_MOVE, PEN) == 0) { "it kept a stroke without its beginning" }
    check(sends(MotionEvent.ACTION_DOWN, FINGER) == 0) { "a finger has to wait too" }
    check(sends(MotionEvent.ACTION_CANCEL, FINGER) == 0)
    check(sends(MotionEvent.ACTION_DOWN, PEN) == 1 && sends(MotionEvent.ACTION_CANCEL, PEN) == 2)
    on.main { desk.hand.hold(on = false) }
    on.wait("nothing kept") { Its(desk.hand).get<Collection<*>>("kept").isEmpty() }
    on.wait("the ink at rest") { !sheet.isDrawing() }
    its.rests()
  }

  private companion object {
    const val FINGER = MotionEvent.TOOL_TYPE_FINGER
    const val HOVER = MotionEvent.ACTION_HOVER_MOVE
    const val PEN = MotionEvent.TOOL_TYPE_STYLUS
  }
}
