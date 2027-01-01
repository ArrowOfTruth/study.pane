package study.pane.app

import android.content.Intent
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.StampAnnotation
import java.io.IOException
import kotlin.math.abs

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
    stays()
    waits()
    keeps()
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
    its.loop(isOn = true)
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
      lasso.renamed(emptyMap())
    }
    its.loop(isOn = false)
    step(forward = false, count = 2)
  }

  /** The pen's button, as each pen tells of it, also in the middle of a stroke. */
  private fun pens() {
    val hand = desk.hand
    val before = its.all().size
    its.pen(100f to 400f, 150f to 400f, 200f to 400f, 260f to 400f, end = MotionEvent.ACTION_UP)
    its.has(before + 1)
    its.pen(100f to 500f, 150f to 500f, 200f to 500f, 260f to 500f, end = null)
    for (action in listOf(SAMSUNGS_MOVE, SAMSUNGS_UP)) {
      on.main { screen.dispatchTouchEvent(its.touch(action, x = 700f, y = 600f)) }
    }
    its.pen(700f to 650f, end = MotionEvent.ACTION_CANCEL) // so Android knows that it's up
    // The tip is still on that stroke, and yet the eraser leaves it
    its.has(before + 2)
    val button = KeyEvent.KEYCODE_STYLUS_BUTTON_PRIMARY
    check(on.main { hand.key(Inside.key(button)) })
    its.pen(150f to 390f, 150f to 410f, end = MotionEvent.ACTION_UP)
    check(on.main { hand.key(KeyEvent(KeyEvent.ACTION_UP, button)) })
    check(!on.main { hand.key(Inside.key(KeyEvent.KEYCODE_A)) })
    its.has(before + 1)
    // Held while the pen has to wait: it still erases once that's over
    on.main {
      hand.hold(on = true)
      its.send(its.touch(SAMSUNGS_DOWN, x = 150f, y = 490f))
      its.send(its.touch(SAMSUNGS_MOVE, x = 150f, y = 510f))
      its.send(its.touch(SAMSUNGS_UP, x = 150f, y = 510f))
      hand.hold(on = false)
    }
    its.has(before)
  }

  /**
   * The button in the middle of a stroke, with each kind of pen, and on words.
   *
   * What was being written stays, though the eraser goes back over it, and what else it meets goes.
   * Each is a step of its own for Undo and Redo, and the next time the button takes that stroke
   * too. It's the same when the screen was busy, and all the places since the press come at once.
   */
  private fun stays() {
    val pens = desk.pens
    val used = checkNotNull(on.main(pens::now))
    val rows = listOf("PEN 3 #DD0000" to 450f, LEAD to 450f, LIGHT to 450f, LIGHT to 76f)
    for ((pen, y) in rows) for (isLate in listOf(false, true)) {
      val before = its.all().size
      its.write(its.stroke(x = 500f, y = y))
      on.main { Its(pens).call("use", Ink.of(pen)) }
      val there = { what: String, isOwn: Boolean, isOther: Boolean ->
        its.has(before + listOf(isOwn, isOther).count { it })
        val row = its.places().filter { abs(it.centerY() - y) < NEAR }
        check(row.any { it.left < 200 } == isOwn && row.any { it.left > 400 } == isOther) {
          "$pen at $y, $what: $row"
        }
      }
      val back = arrayOf(100f to y, 60f to y, 550f to y - 20, 550f to y + 20)
      val line = arrayOf(20f to y, 60f to y, 100f to y, 140f to y)
      if (isLate) {
        its.late(before = line.toList(), since = back.toList())
      } else {
        its.pen(*line, *back, end = MotionEvent.ACTION_UP, from = 4)
      }
      there("the button in the middle, late: $isLate", true, false)
      val shape = (its.all().last().annotation as StampAnnotation).pdfObjects.first()
      val corners = (shape as PathPdfObject).inputs.size
      check(corners < BOX == y < 100) { "$pen at $y: on words it's a box, and else ink: $corners" }
      on.main { sheet.step(forward = false) }
      there("Undo", true, true)
      on.main { sheet.step(forward = false) }
      there("Undo again", false, true)
      on.main { sheet.step(forward = true) }
      there("Redo", true, true)
      on.main { sheet.step(forward = true) }
      there("Redo again", true, false)
      its.pen(80f to y - 20, 80f to y + 20, end = MotionEvent.ACTION_UP, from = 0)
      there("the button once more", false, false)
    }
    on.main { Its(pens).call("use", used) }
  }

  /** What the pen starts while a save goes on is done right after it. */
  private fun waits() {
    val hand = desk.hand
    val before = its.all().size
    on.main { hand.hold(on = true) }
    its.pen(100f to 600f, 150f to 600f, 200f to 600f, 260f to 600f, end = MotionEvent.ACTION_UP)
    its.has(before)
    on.main { hand.hold(on = false) }
    its.has(before + 1)
  }

  /**
   * What the pen does during a save is kept as it was drawn, with no place that Android guessed.
   *
   * Android can add one when a touch has to wait for the next picture. The longer it waits, the
   * surer that is: so this pen is quick, as a real one is.
   */
  private fun keeps() {
    val before = its.all().size
    val drawn = listOf(20f, 80f, 140f, 200f)
    val ends = List(STROKES) { 560f + 3 * it }
    on.main { desk.hand.hold(on = true) }
    for (y in ends) {
      its.pen(*drawn.map { it to y }.toTypedArray(), end = MotionEvent.ACTION_UP, after = QUICK)
    }
    val kept = on.main {
      Its(desk.hand)
        .get<Collection<Any>>("kept")
        .map { Its(it).get<MotionEvent>("event") }
        .map {
          it.historySize + 1
        }
    }
    on.main { desk.hand.hold(on = false) }
    its.has(before + STROKES)
    val most = STROKES * (drawn.size + 1) // and the lift
    check(kept.sum() == most) { "${kept.sum()} places were kept, and $most were drawn: $kept" }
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
      Its(undo).call("show", Reflected.CAN_UNDO, true)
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
    const val SAMSUNGS_DOWN = 211
    const val SAMSUNGS_UP = 212
    const val SAMSUNGS_MOVE = 213
    const val PEN = MotionEvent.TOOL_TYPE_STYLUS

    const val LEAD = "PENCIL 1.5 #2B2B2B"
    const val LIGHT = "HIGHLIGHTER 24 #FFFF00"

    /** How far from its row the middle of a stroke can be, in points. */
    const val NEAR = 15f

    /** More corners than a box along words has, and fewer than a line of ink. */
    const val BOX = 10

    /** How long a quick pen is at one place, in ms. */
    const val QUICK = 2L

    /** So many that Android adds a place to some of them, if it does at all. */
    const val STROKES = 40
  }
}
