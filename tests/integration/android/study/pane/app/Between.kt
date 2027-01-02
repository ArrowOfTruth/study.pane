package study.pane.app

import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.pdf.view.PdfView
import java.io.File

/**
 * What comes in between while you write on a wksht.
 *
 * A step while another is under way, a page that has no size for a moment, a save that can't wait
 * any longer, and a wksht that's just being closed.
 */
internal class Between(private val on: Inside) {
  private val its = Penned(on)
  private val screen = its.screen
  private val desk = its.desk
  private val sheet = its.sheet
  private val undo = its.undo

  /** Does all of it. */
  fun run() {
    steps()
    rubs()
    loops()
    late()
    sizes()
    closing()
    news()
    changes()
    shorter()
    on.close(screen)
    on.main {
      desk.able()
      sheet.spot(screen.intent)
    }
  }

  /** While one step is under way, another one waits, and nothing is done twice. */
  private fun steps() {
    its.write(its.stroke(x = 100f, y = 100f))
    val count = its.all().size
    on.main {
      Its(undo).set(BUSY, true)
      undo.step(forward = false)
      Its(undo).set(BUSY, false)
      undo.rubbing(on = false) // it never began
    }
    check(its.all().size == count) { "a step was done in the middle of another" }
  }

  /** The eraser on a page that can't be read, before the history is there, and with no lift. */
  private fun rubs() {
    val manager = checkNotNull(Its(sheet.model).find(MANAGER))
    val rub = desk.rub
    val count = its.all().size
    on.main { Its(sheet.model).set(MANAGER, null) }
    its.drag(110f to 90f, end = null, to = rub::touch)
    on.wait("it gives up") { !rub.isBusy() }
    on.main { Its(sheet.model).set(MANAGER, to = manager) }
    on.main { Its(sheet).set(UNDO, null) }
    its.drag(110f to 300f, 110f to 310f, end = null, to = rub::touch)
    its.drag(110f to 320f, end = MotionEvent.ACTION_CANCEL, to = rub::touch)
    check(rub.isBusy()) { "it didn't wait for the history" }
    on.main { Its(sheet).set(UNDO, undo) }
    its.rests()
    check(its.all().size == count) { "it took away what it never touched" }
    on.main {
      undo.rubbing(on = true)
      undo.rubbing(on = true)
      Its(undo).set(GOING, 1)
      undo.rubbing(on = false) // it ends once the last stroke is gone
      check(undo.isBusy)
      Its(undo).set(GOING, 0)
      undo.rubbing(on = false)
      check(!undo.isBusy)
    }
    on.main { Its(undo).set(GOING, 1) }
    its.drag(110f to 300f, 110f to 310f, end = MotionEvent.ACTION_UP, to = rub::touch)
    on.wait("it has looked at the page") { undo.isBusy }
    its.drag(110f to 300f, end = MotionEvent.ACTION_CANCEL, to = rub::touch)
    check(rub.isBusy()) { "it ended while the last stroke was still on its way out" }
    on.main { Its(undo).set(GOING, 0) }
    on.wait("it ends once that's gone") { !rub.isBusy() && !undo.isBusy }
  }

  /** The lasso when a save goes on, when the library won't move it, and without a history. */
  private fun loops() {
    val lasso = desk.lasso
    val around = arrayOf(80f to 90f, 300f to 90f, 300f to 130f, 80f to 130f)
    val picks = {
      its.drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
      on.wait("the loop picks it") { lasso.page() == 0 }
    }
    its.loop(isOn = true)
    val was = its.places()
    for ((x, y) in listOf(0f to 105f, 400f to 105f, 150f to 20f, 150f to 200f)) {
      picks()
      its.drag(x to y, end = MotionEvent.ACTION_CANCEL, to = lasso::touch)
      check(lasso.page() == -1) { "it was dragged by a place beside it" }
    }
    picks()
    its.drag(150f to 102f, 150f to 103f, end = MotionEvent.ACTION_POINTER_DOWN, to = lasso::touch)
    on.main { lasso.touch(its.touch(MotionEvent.ACTION_CANCEL, x = 150f, y = 103f)) }
    on.main { Its(desk.saves).set(WRITING, true) }
    its.drag(150f to 102f, 150f to 160f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.main { lasso.clear() } // let go while it waits: it's moved all the same
    on.main { Its(desk.saves).set(WRITING, false) }
    its.rests()
    check(its.places() != was) { "it wasn't moved" }
    on.main { sheet.step(forward = false) }
    on.wait("it's undone") { !sheet.isWaiting() }
    its.rests()
    picks()
    val manager = checkNotNull(Its(sheet.model).find(MANAGER))
    on.main { Its(sheet.model).set(MANAGER, null) }
    its.drag(150f to 102f, 150f to 160f, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("it lets go of what it can't move") { lasso.page() == -1 }
    on.main { Its(sheet.model).set(MANAGER, to = manager) }
    on.main { Its(sheet).set(UNDO, null) }
    its.drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.main { Its(sheet).set(UNDO, undo) }
    check(lasso.page() == -1 && its.places() == was) { "it was moved after all" }
    on.main { Its(sheet.model).set(MANAGER, null) }
    its.drag(*around, end = MotionEvent.ACTION_UP, to = lasso::touch)
    on.wait("a loop whose strokes can't be read is let go") { lasso.visibility != View.VISIBLE }
    on.main { Its(sheet.model).set(MANAGER, to = manager) }
    check(lasso.page() == -1) { "it picked something all the same" }
    its.loop(isOn = false)
  }

  /** Someone who never stops writing: after a minute it's saved in the first short rest. */
  private fun late() {
    val saves = desk.saves
    val rest = Its(desk.rest)
    val now = { SystemClock.uptimeMillis() }
    its.write(its.stroke(x = 100f, y = 300f))
    on.main {
      Its(saves).set(FIRST, now() - 61_000)
      rest.set(TOUCHED, now())
      saves.look()
      check(!saves.isWriting) { "it's saved in the middle of writing" }
      rest.set(TOUCHED, now() - 3_000)
      rest.set("hovered", now())
      saves.look()
      check(saves.isWriting) { "it still isn't saved" }
      saves.save() // the one under way does it
    }
    on.wait("it's saved") { saves.isDone() }
    its.rests()
    its.write(its.stroke(x = 100f, y = 320f))
    on.main {
      desk.rub.touch(its.touch(MotionEvent.ACTION_DOWN, x = 700f, y = 600f))
      saves.save()
      check(!saves.isWriting) { "it's saved in the middle of a rub" }
      desk.rub.finish()
    }
    on.wait("it's saved after the rub") { saves.isDone() && !sheet.isChanged() }
    its.rests()
  }

  /** The page has no size yet, or none for a moment. */
  private fun sizes() {
    val pdf = checkNotNull(sheet.pdf)
    on.main {
      val none = PdfView(screen)
      Its(sheet).set(PDF, none)
      val page = sheet.page()
      sheet.fit(high = true)
      check(!sheet.isSized() && sheet.page() == page)
      Its(sheet).set(PDF, null)
      sheet.go(1)
      sheet.fit(high = true)
      check(!sheet.isSized() && sheet.page() == page)
      Its(sheet).set(PDF, pdf)
      Its(sheet).set(READY, false)
      sheet.go(1)
      sheet.fit(high = true)
      desk.paged()
      desk.look()
      desk.together.turn()
      check(!desk.isResting())
      Its(sheet).set(READY, true)
      desk.side.has(Inside.touch(MotionEvent.ACTION_DOWN))
    }
  }

  /** A step that still waits when the wksht goes away is let go. */
  private fun closing() {
    on.main {
      Its(desk.saves).set(WRITING, true)
      sheet.step(forward = false)
      check(sheet.isWaiting() && sheet.isStepping())
      Its(sheet).set(UNDO, null)
      desk.able()
      desk.lasso.renamed(emptyMap())
    }
    on.wait("the step is let go") { !sheet.isWaiting() }
    on.main {
      Its(sheet).set(UNDO, undo)
      Its(desk.saves).set(WRITING, false)
      desk.look()
    }
    val other = Sheet()
    on.main {
      Its(other).set(READY, true)
      Its(other).set(PDF, PdfView(screen))
      Its(other).set(UNDO, undo)
      other.fit(high = false)
      other.step(forward = false)
      check(!other.isWaiting() && !other.isSized())
      Its(other).call("hideTools")
      Its(other).call("beside", false)
    }
  }

  /** A newer copy of this one waits until the wksht is at rest, and then it's asked for. */
  private fun news() {
    val rest = Its(desk.rest)
    Sync.newer = Inside.WKSHT
    on.main {
      rest.set(TOUCHED, 0L)
      rest.set("hovered", 0L)
    }
    on.wait("the newer one is asked for") { Sync.newer == null }
    on.main { rest.set(TOUCHED, SystemClock.uptimeMillis()) }
    // Not 0: the clock begins as the tablet starts, which can be less than two minutes ago
    Its(screen).set("went", SystemClock.uptimeMillis() - 180_000)
    check(WkshtActivity.goes()) { "two minutes are over, and it still doesn't go" }
    WkshtActivity.went(Inside.WKSHT)
    check(!WkshtActivity.goes()) { "it goes though the pen is at work" }
    WkshtActivity.went("another")
    on.main {
      Its(screen).set("isAnew", true)
      check(screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_DOWN)))
      Its(screen).set("isAnew", false)
    }
  }

  /** The file changed from outside meanwhile: what you wrote goes into a copy beside it. */
  private fun changes() {
    val file = File(Store.here(on.targetContext), Inside.WKSHT)
    its.write(its.stroke(x = 100f, y = 340f))
    file.setLastModified(file.lastModified() - 60_000)
    on.main { desk.saves.save() }
    on.wait("it's saved beside it") { desk.saves.isDone() && desk.paper.path != Inside.WKSHT }
    val copy = File(Store.here(on.targetContext), checkNotNull(desk.paper.path))
    check(file.isFile && copy.isFile && Store.written(copy)) { "one of them is gone" }
    its.rests()
  }

  /** What could be undone doesn't match the pages anymore: then Undo starts over. */
  private fun shorter() {
    its.write(its.stroke(x = 100f, y = 360f))
    var isNoted = false
    on.main { undo.before { isNoted = true } }
    on.wait("it's noted") { isNoted }
    on.main { undo.step(forward = false) }
    its.rests()
    on.main(undo::after)
    its.rests()
    undo.also = {
      undo.add(listOf(its.stroke(x = 100f, y = 380f)))
      -1
    }
    isNoted = false
    on.main { undo.before { isNoted = true } } // something is written each time it looks
    on.wait("it gives up noting it") { isNoted }
    undo.also = desk.lasso::page
    on.main(undo::after)
    its.rests()
  }

  private companion object {
    const val BUSY = "isBusy"
    const val FIRST = "firstInk"
    const val GOING = "going"
    const val MANAGER = "annotationsManager"
    const val PDF = "pdf"
    const val READY = "isReady"
    const val TOUCHED = "touched"
    const val UNDO = "undo"
    const val WRITING = "isWriting"
  }
}
