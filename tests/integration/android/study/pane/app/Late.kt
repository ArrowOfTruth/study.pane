package study.pane.app

import android.graphics.PointF
import android.graphics.RectF
import android.os.DeadObjectException
import android.os.SystemClock
import android.view.MotionEvent
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.TextBoundsProvider
import kotlinx.coroutines.CompletableDeferred

/**
 * What gets onto its page late: a mark along words, which the library reads again first.
 *
 * It's written as soon as the pen is lifted, so whatever comes next waits for it. But nothing waits
 * for one that never comes.
 */
internal class Late(private val on: Inside) {
  /** The library's own way to read words, which only answers when it may. */
  private class Reader(private val theirs: TextBoundsProvider) : TextBoundsProvider {
    /** Done, or failed, once it may. */
    val answer = CompletableDeferred<Unit>()

    /** Whether it was asked for the words of a whole mark. */
    @Volatile var isAsked = false

    override suspend fun getTextBoundsBetweenPoints(
      pageNum: Int,
      start: PointF,
      end: PointF,
    ): List<RectF> {
      if (start != end) { // the first time it's only whether there are words at all
        isAsked = true
        answer.await()
      }
      return theirs.getTextBoundsBetweenPoints(pageNum, start, end)
    }
  }

  private var its = Penned(on)

  /** Does all of it. */
  fun run() {
    leaves()
    steps()
    erases()
    fails()
    never()
    on.close(its.screen)
  }

  /** Marks the words at the top of the page, and gives what holds that mark back. */
  private fun mark(): Reader {
    on.main { Its(its.desk.pens).call("use", Ink.of("HIGHLIGHTER 24 #FFFF00")) }
    on.wait("the highlighter in hand") {
      its.sheet.ink?.interactionMode is AnnotationsView.AnnotationMode.Highlight
    }
    val words =
      History.get(
        type = AnnotationsView::class.java,
        field = "inProgressHighlightsView",
        of = checkNotNull(its.sheet.ink),
      )
    val theirs = Its(words).get<TextBoundsProvider>(READS)
    val reader = Reader(theirs)
    on.main { Its(words).set(READS, to = reader) }
    its.pen(20f to WORDS, 60f to WORDS, 140f to WORDS, 200f to WORDS, end = MotionEvent.ACTION_UP)
    on.wait("it reads the words") { reader.isAsked }
    SystemClock.sleep(MOMENT)
    on.main { Its(words).set(READS, to = theirs) }
    check(its.all().isEmpty()) { "it's on its page already" }
    return reader
  }

  /** The words can't be read: there's no mark, and all else goes on. */
  private fun fails() {
    val reader = mark()
    check(on.main { its.sheet.isDrawing() }) { "a mark on its way doesn't count" }
    on.main { reader.answer.completeExceptionally(DeadObjectException()) }
    goesOn("a mark that failed")
  }

  /** The words are never read: that holds nothing up for good. */
  private fun never() {
    val reader = mark()
    goesOn("a mark that never comes")
    on.main { reader.answer.completeExceptionally(DeadObjectException()) }
  }

  /** The eraser, the lasso, a save, and Undo all still work, and leave nothing behind. */
  private fun goesOn(after: String) {
    val (page, desk) = its.sheet to its.desk
    on.wait("nothing on its way after $after") { !page.isDrawing() }
    its.write(its.stroke(x = 100f, y = 300f))
    on.main { desk.saves.save() }
    on.wait("a save after $after") { desk.saves.isDone() && !page.isChanged() }
    its.rests()
    its.loop(isOn = true)
    val around = arrayOf(80f to 290f, 300f to 290f, 300f to 320f, 80f to 320f)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = desk.lasso::touch)
    on.wait("the loop picks it") { desk.lasso.page() == 0 }
    on.main { Its(desk).call("changed") } // as when the library tells of the save only now
    check(on.main(desk.lasso::page) == 0) { "the lasso was put away" }
    its.drag(150f to 302f, 150f to 402f, end = MotionEvent.ACTION_UP, to = desk.lasso::touch)
    on.wait("the lasso after $after") { page.undo?.isChanged() == true }
    its.loop(isOn = false)
    its.rests()
    check(its.places().single().top > 390) { "it wasn't moved: ${its.places()}" }
    its.drag(150f to 390f, 150f to 420f, end = MotionEvent.ACTION_UP, to = desk.rub::touch)
    its.rests()
    check(its.all().isEmpty()) { "the eraser left ${its.places()} after $after" }
    on.main { page.step(forward = false) }
    on.wait("Undo after $after") { !page.isWaiting() }
    its.has(1)
    its.drag(150f to 390f, 150f to 420f, end = MotionEvent.ACTION_UP, to = desk.rub::touch)
    its.has(0)
  }

  /** Undo right after a mark takes away that one, and not what was written before it. */
  private fun steps() {
    val reader = mark()
    on.main { its.sheet.step(forward = false) }
    SystemClock.sleep(MOMENT)
    check(on.main(its.sheet::isWaiting)) { "Undo didn't wait for the mark" }
    on.main { reader.answer.complete(Unit) }
    on.wait("Undo") { !its.sheet.isWaiting() }
    its.has(0)
    on.main { its.sheet.step(forward = true) }
    its.has(1)
    on.main { its.sheet.step(forward = false) }
    its.has(0)
  }

  /** The eraser right after a mark takes it away. */
  private fun erases() {
    val reader = mark()
    val rub = its.desk.rub
    its.drag(100f to WORDS - 20, 100f to WORDS + 20, end = MotionEvent.ACTION_UP, to = rub::touch)
    SystemClock.sleep(MOMENT)
    check(on.main(rub::isBusy)) { "the eraser didn't wait for the mark" }
    on.main { reader.answer.complete(Unit) }
    its.has(0)
  }

  /** You leave in the moment you've marked something, and wrote nothing else: it's saved. */
  private fun leaves() {
    val reader = mark()
    on.main(its.screen::leave)
    SystemClock.sleep(MOMENT)
    check(!its.screen.isFinishing) { "the wksht closed without the mark" }
    on.main { reader.answer.complete(Unit) }
    on.wait("the wksht closed", its.screen::isDestroyed)
    its = Penned(on)
    check(its.all().size == 1) { "there are ${its.places()}, and not the mark" }
    its.drag(100f to 50f, 100f to 100f, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    its.has(0)
  }

  private companion object {
    /** What the library's view reads words with. */
    const val READS = "textBoundsProvider"

    /** Where the words are on the page, in points. */
    const val WORDS = 76f

    /** Long enough for whatever doesn't wait to be done. */
    const val MOMENT = 500L
  }
}
