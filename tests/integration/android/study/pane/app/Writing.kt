package study.pane.app

import android.content.Intent
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import java.io.IOException

/**
 * Writing on a wksht, where it can go wrong.
 *
 * The pen's button in the middle of a stroke, strokes that wait for a save, a lift that never came,
 * the PDF library that fails, and a save that does.
 */
internal class Writing(private val on: Inside) {
  private val its = Penned(on)
  private val screen = its.screen
  private val desk = its.desk
  private val sheet = its.sheet
  private val undo = its.undo

  /** Does all of it. */
  fun run() {
    steps()
    erases()
    circles()
    pens()
    waits()
    library()
    fails()
    detached()
    broken()
  }

  private fun step(forward: Boolean, count: Int) {
    on.main { sheet.step(forward) }
    its.rests()
    on.wait("nothing waiting") { !sheet.isWaiting() }
    check(its.all().size == count) { "there are ${its.all().size} strokes, and not $count" }
  }

  /** Undo and Redo of one stroke, of several in one step, and with nothing left. */
  private fun steps() {
    step(forward = false, count = 0)
    its.write(its.stroke(x = 100f, y = 100f))
    its.write(its.stroke(x = 100f, y = 200f), its.stroke(x = 100f, y = 210f))
    check(its.all().size == 3 && on.main(undo::isChanged))
    step(forward = false, count = 1)
    step(forward = false, count = 0)
    step(forward = true, count = 1)
    step(forward = true, count = 3)
    on.main {
      sheet.step(forward = false)
      sheet.step(forward = false)
      sheet.step(forward = true)
    }
    on.wait("three steps, one after the other") { !sheet.isWaiting() }
    its.rests()
    check(its.all().size == 1)
    step(forward = true, count = 3)
  }

  /** The eraser, also when its lift never comes, and off the page. */
  private fun erases() {
    its.drag(110f to 90f, 110f to 120f, end = MotionEvent.ACTION_CANCEL, to = desk.rub::touch)
    its.rests()
    check(its.all().size == 2)
    its.drag(-500f to 90f, 110f to 190f, 110f to 220f, end = null, to = desk.rub::touch)
    check(on.main(desk.rub::isBusy))
    on.main(desk.rub::finish)
    its.rests()
    on.main(desk.rub::finish)
    check(its.all().isEmpty()) { "the rub left ${its.all().size} strokes" }
    step(forward = false, count = 2)
  }

  /** The lasso: too small a loop, one that's broken off, and a drag that is. */
  private fun circles() {
    val lasso = desk.lasso
    on.main { lasso.on(now = true) }
    its.drag(90f to 180f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    its.drag(90f to 180f, 300f to 180f, end = MotionEvent.ACTION_CANCEL, to = lasso::touch)
    its.drag(-500f to 180f, 300f to 180f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    check(on.main { lasso.page() } == -1)
    val around = arrayOf(80f to 190f, 300f to 190f, 300f to 230f, 80f to 230f)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("the loop picks both") { lasso.page() == 0 }
    on.draw(lasso)
    its.drag(150f to 205f, 150f to 260f, end = MotionEvent.ACTION_CANCEL, to = lasso::touch)
    its.drag(150f to 205f, 150f to 205f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    its.drag(150f to 205f, 150f to 260f, end = null, to = lasso::touch)
    on.draw(lasso)
    on.main(lasso::clear)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("the loop picks both again") { lasso.page() == 0 }
    its.drag(150f to 205f, 150f to 300f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("a step to undo") { undo.can(forward = false) && !sheet.isSaving() }
    SystemClock.sleep(200) // a move waits for a save, if there's one
    its.rests()
    check(its.places().all { it.top > 290 }) { "they weren't moved: ${its.places()}" }
    on.main {
      lasso.renamed(emptyMap())
      check(lasso.page() == -1) { "it still has what no longer goes by that name" }
      lasso.renamed(null)
      lasso.on(now = false)
    }
    step(forward = false, count = 2)
  }

  /** Draws with the pen on the screen itself, as Android hands it over. */
  private fun pen(vararg places: Pair<Float, Float>, end: Int?) {
    val (left, top) = on.main { IntArray(2).also(desk.lasso::getLocationOnScreen) }
    val send = { action: Int, (x, y): Pair<Float, Float> ->
      val event = its.touch(action, x, y)
      event.offsetLocation(left.toFloat(), top.toFloat())
      on.sendPointerSync(event)
      SystemClock.sleep(10) // as a pen does
    }
    send(MotionEvent.ACTION_DOWN, places.first())
    for (place in places.drop(1)) send(MotionEvent.ACTION_MOVE, place)
    if (end != null) send(end, places.last())
  }

  /** Waits until this many strokes are on the page. */
  private fun has(count: Int) {
    on.wait("the ink on its page") { !sheet.isDrawing() }
    its.rests()
    repeat(20) {
      if (its.all().size == count) return
      SystemClock.sleep(100)
    }
    check(its.all().size == count) { "there are ${its.places()}, and not $count" }
  }

  /** The pen's button, as each pen tells of it, also in the middle of a stroke. */
  private fun pens() {
    val hand = desk.hand
    val before = its.all().size
    pen(100f to 400f, 150f to 400f, 200f to 400f, 260f to 400f, end = MotionEvent.ACTION_UP)
    has(before + 1)
    pen(100f to 500f, 150f to 500f, 200f to 500f, 260f to 500f, end = null)
    for (action in listOf(SAMSUNGS_MOVE, SAMSUNGS_UP)) {
      on.main { screen.dispatchTouchEvent(its.touch(action, x = 700f, y = 600f)) }
    }
    pen(700f to 650f, end = MotionEvent.ACTION_CANCEL) // so Android knows that it's up
    // The tip is still on that stroke, so the eraser takes it, and Undo has it
    has(before + 1)
    step(forward = false, count = before + 2)
    val button = KeyEvent.KEYCODE_STYLUS_BUTTON_PRIMARY
    check(on.main { hand.key(Inside.key(button)) })
    pen(150f to 390f, 150f to 410f, end = MotionEvent.ACTION_UP)
    check(on.main { hand.key(KeyEvent(KeyEvent.ACTION_UP, button)) })
    check(!on.main { hand.key(Inside.key(KeyEvent.KEYCODE_A)) })
    has(before + 1)
  }

  /** What the pen starts while a save goes on is done right after it. */
  private fun waits() {
    val hand = desk.hand
    val before = its.all().size
    on.main { hand.hold(on = true) }
    pen(100f to 600f, 150f to 600f, 200f to 600f, 260f to 600f, end = MotionEvent.ACTION_UP)
    has(before)
    on.main { hand.hold(on = false) }
    has(before + 1)
  }

  /** The PDF library has nothing to give, as when it's just closing. */
  private fun library() {
    val model = sheet.model
    val names = listOf("annotationsManager", "recordsHistoryManager")
    val had = names.map { Its(model).find(it) }
    val one = listOf(KeyedPdfAnnotation("x", its.stroke(x = 1f, y = 1f)))
    var read: Strokes? = emptyMap()
    on.main {
      for (name in names) Its(model).set(name, null)
      undo.add(listOf(its.stroke(x = 1f, y = 1f)))
      undo.strokes(listOf(0)) { read = it }
      check(!undo.can(forward = false))
      undo.step(forward = false)
      var isMoved = true
      undo.move(from = one, to = emptyList()) { isMoved = it }
      undo.move(from = emptyList(), to = one) { isMoved = it }
      check(!isMoved)
      undo.before {}
      undo.after()
      Its(undo).call("show", "_canUndo", true)
    }
    on.wait("it gives up") { read == null && !undo.isBusy }
    on.main { for ((name, its) in names.zip(had)) Its(model).set(name, its) }
    its.rests()
    check(its.all().isNotEmpty())
  }

  /** A save that fails: it says so, asks when you leave, and what's written stays. */
  private fun fails() {
    val saves = desk.saves
    val before = its.all().size
    its.write(its.stroke(x = 100f, y = 640f))
    val leaves = {}
    val fail = { isLeaving: Boolean ->
      on.main {
        Its(saves).set("after", if (isLeaving) leaves else null)
        saves.failed(IOException("the storage is full"))
      }
    }
    fail(false)
    check(!on.has("Try again")) { "it asks though you go on writing" }
    fail(true)
    on.press("Stay")
    fail(true)
    fail(true) // it asks only once
    on.press("Try again")
    on.wait("it's saved, and the wksht left") { saves.isDone() && screen.isFinishing }
    check(its.all().size == before + 1)
  }

  /** A page's screen that isn't in the app's yet, or no longer: nothing it's asked fails. */
  private fun detached() {
    on.main {
      val other = Sheet()
      other.go(1)
      other.fit(high = true)
      other.step(forward = true)
      check(other.isSaving() && !other.isSized() && other.page() == 0 && !other.isWaiting())
      other.spot(Intent())
      other.close()
      check(other.ink == null)
    }
  }

  /** A PDF that turns out to be broken: it says so. */
  private fun broken() {
    on.wait("the wksht closed", screen::isDestroyed)
    val other = on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
    val its = on.until("the wksht again") { other.desk?.run { sheet.takeIf { it.isReady } } }
    on.main {
      its.onLoadDocumentError(IOException("broken"))
      other.finish()
    }
  }

  private companion object {
    const val BLACK = 0xFF000000.toInt()
    const val LONG = 100f

    /** How wide the page is, in points. */
    const val WIDE = 1224f
    const val FROM = InputDevice.SOURCE_STYLUS

    /** Samsung's own numbers for a touch with the button held (Stylus). */
    const val SAMSUNGS_UP = 212
    const val SAMSUNGS_MOVE = 213
    const val PEN = MotionEvent.TOOL_TYPE_STYLUS
  }
}
