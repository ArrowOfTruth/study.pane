package study.pane.app

import android.content.Intent
import android.graphics.RectF
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import java.io.IOException

/**
 * Writing on a wksht, where it can go wrong.
 *
 * The pen's button in the middle of a stroke, strokes that wait for a save, a lift that never came,
 * the PDF library that fails, and a save that does.
 */
internal class Writing(private val on: Inside) {
  private val screen = on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
  private val desk = on.until("the wksht") { screen.desk?.takeIf { it.sheet.isReady } }
  private val sheet = desk.sheet
  private val undo = on.until("its history") { sheet.undo }

  /** Where the first page is on the screen. */
  private val page = on.until("its first page") { desk.lasso.page(0)?.takeIf { sheet.isSized() } }

  /** When the pen was put down. */
  private var began = 0L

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

  /** Makes a stroke across this place, in points. */
  private fun stroke(x: Float, y: Float): PdfAnnotation {
    val ways = listOf(PathInput.MOVE_TO, PathInput.LINE_TO, PathInput.LINE_TO, PathInput.LINE_TO)
    val places = listOf(x to y, x + LONG to y, x + LONG to y + 4, x to y + 4)
    val inputs =
      places.zip(ways) { (across, down), way -> PathInput(x = across, y = down, command = way) }
    val shape = PathPdfObject(BLACK, 1f, inputs)
    return StampAnnotation(0, RectF(x, y, x + LONG, y + 4), listOf(shape))
  }

  /** Gives everything that's written on the first page. */
  private fun all(): List<KeyedPdfAnnotation> {
    var its: List<KeyedPdfAnnotation>? = null
    on.main { undo.strokes(listOf(0)) { its = it?.get(0) } }
    return on.until("the strokes") { its }
  }

  private fun places() = all().map { (it.annotation as StampAnnotation).bounds }

  private fun rests() {
    on.wait("the history at rest") { !undo.isBusy && !sheet.isSaving() && !desk.rub.isBusy() }
  }

  private fun write(vararg pieces: PdfAnnotation) {
    on.main { undo.add(pieces.toList()) }
    rests()
  }

  private fun step(forward: Boolean, count: Int) {
    on.main { sheet.step(forward) }
    rests()
    on.wait("nothing waiting") { !sheet.isWaiting() }
    check(all().size == count) { "there are ${all().size} strokes, and not $count" }
  }

  /** Undo and Redo of one stroke, of several in one step, and with nothing left. */
  private fun steps() {
    step(forward = false, count = 0)
    write(stroke(x = 100f, y = 100f))
    write(stroke(x = 100f, y = 200f), stroke(x = 100f, y = 210f))
    check(all().size == 3 && on.main(undo::isChanged))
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
    rests()
    check(all().size == 1)
    step(forward = true, count = 3)
  }

  /** Makes a touch at a place on the page, in points. */
  private fun touch(action: Int, x: Float, y: Float, tool: Int = PEN): MotionEvent {
    val by = page.width() / WIDE
    val at = MotionEvent.PointerCoords()
    at.x = page.left + x * by
    at.y = page.top + y * by
    at.pressure = 0.5f
    val its = MotionEvent.PointerProperties()
    its.id = 0
    its.toolType = tool
    val now = SystemClock.uptimeMillis()
    if (action == MotionEvent.ACTION_DOWN) began = now
    val held = arrayOf(its)
    return MotionEvent.obtain(began, now, action, 1, held, arrayOf(at), 0, 0, 1f, 1f, 0, 0, FROM, 0)
  }

  private fun drag(vararg places: Pair<Float, Float>, end: Int?, to: (MotionEvent) -> Unit) {
    val send = { action: Int, (x, y): Pair<Float, Float> ->
      on.main {
        desk.rest.touch() // so no save comes meanwhile
        val event = touch(action, x, y)
        to(event)
      }
      SystemClock.sleep(10) // as a pen does
    }
    send(MotionEvent.ACTION_DOWN, places.first())
    for (place in places.drop(1)) send(MotionEvent.ACTION_MOVE, place)
    if (end != null) send(end, places.last())
  }

  /** The eraser, also when its lift never comes, and off the page. */
  private fun erases() {
    drag(110f to 90f, 110f to 120f, end = MotionEvent.ACTION_CANCEL, to = desk.rub::touch)
    rests()
    check(all().size == 2)
    drag(-500f to 90f, 110f to 190f, 110f to 220f, end = null, to = desk.rub::touch)
    check(on.main(desk.rub::isBusy))
    on.main(desk.rub::finish)
    rests()
    on.main(desk.rub::finish)
    check(all().isEmpty()) { "the rub left ${all().size} strokes" }
    step(forward = false, count = 2)
  }

  /** The lasso: too small a loop, one that's broken off, and a drag that is. */
  private fun circles() {
    val lasso = desk.lasso
    on.main { lasso.on(now = true) }
    drag(90f to 180f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    drag(90f to 180f, 300f to 180f, end = MotionEvent.ACTION_CANCEL, to = lasso::touch)
    drag(-500f to 180f, 300f to 180f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    check(on.main { lasso.page() } == -1)
    val around = arrayOf(80f to 190f, 300f to 190f, 300f to 230f, 80f to 230f)
    drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("the loop picks both") { lasso.page() == 0 }
    on.draw(lasso)
    drag(150f to 205f, 150f to 260f, end = MotionEvent.ACTION_CANCEL, to = lasso::touch)
    drag(150f to 205f, 150f to 205f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    drag(150f to 205f, 150f to 260f, end = null, to = lasso::touch)
    on.draw(lasso)
    on.main(lasso::clear)
    drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("the loop picks both again") { lasso.page() == 0 }
    drag(150f to 205f, 150f to 300f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("a step to undo") { undo.can(forward = false) && !sheet.isSaving() }
    SystemClock.sleep(200) // a move waits for a save, if there's one
    rests()
    check(places().all { it.top > 290 }) { "they weren't moved: ${places()}" }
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
      val event = touch(action, x, y)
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
    rests()
    repeat(20) {
      if (all().size == count) return
      SystemClock.sleep(100)
    }
    check(all().size == count) { "there are ${places()}, and not $count" }
  }

  /** The pen's button, as each pen tells of it, also in the middle of a stroke. */
  private fun pens() {
    val hand = desk.hand
    val before = all().size
    pen(100f to 400f, 150f to 400f, 200f to 400f, 260f to 400f, end = MotionEvent.ACTION_UP)
    has(before + 1)
    pen(100f to 500f, 150f to 500f, 200f to 500f, 260f to 500f, end = null)
    for (action in listOf(SAMSUNGS_MOVE, SAMSUNGS_UP)) {
      on.main { screen.dispatchTouchEvent(touch(action, x = 700f, y = 600f)) }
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
    val before = all().size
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
    val one = listOf(KeyedPdfAnnotation("x", stroke(x = 1f, y = 1f)))
    var read: Strokes? = emptyMap()
    on.main {
      for (name in names) Its(model).set(name, null)
      undo.add(listOf(stroke(x = 1f, y = 1f)))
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
    rests()
    check(all().isNotEmpty())
  }

  /** A save that fails: it says so, asks when you leave, and what's written stays. */
  private fun fails() {
    val saves = desk.saves
    val before = all().size
    write(stroke(x = 100f, y = 640f))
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
    check(all().size == before + 1)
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
