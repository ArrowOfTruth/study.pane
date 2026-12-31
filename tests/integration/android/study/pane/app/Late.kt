package study.pane.app

import android.content.Intent
import android.graphics.PointF
import android.graphics.RectF
import android.os.DeadObjectException
import android.os.SystemClock
import android.view.MotionEvent
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.TextBoundsProvider
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.StampAnnotation
import kotlin.math.abs
import kotlinx.coroutines.CompletableDeferred

/**
 * What gets onto its page late: a mark along words, which the library reads again first.
 *
 * It's written as soon as the pen is lifted, so whatever comes next waits for it. But nothing waits
 * for one that never comes.
 */
internal class Late(private val on: Inside) {
  /** The library's own way to read words, which only answers when it may. */
  private class Reader(
    private val theirs: TextBoundsProvider,
    private val isSlow: Boolean = false,
  ) : TextBoundsProvider {
    /** Done, or failed, once it may. */
    val answer = CompletableDeferred<Unit>()

    /** Whether it was asked for the words of a whole mark. */
    @Volatile var isAsked = false

    override suspend fun getTextBoundsBetweenPoints(
      pageNum: Int,
      start: PointF,
      end: PointF,
    ): List<RectF> {
      if (start != end || isSlow) { // the first time it's only whether there are words at all
        isAsked = true
        answer.await()
      }
      return theirs.getTextBoundsBetweenPoints(pageNum, start, end)
    }
  }

  /** The library's own PDF, which only changes when it may: that's a save's slow step. */
  private class Pdf(val theirs: EditablePdfDocument) : EditablePdfDocument by theirs {
    val answer = CompletableDeferred<Unit>()

    @Volatile var isAsked = false

    override suspend fun applyEdits(editsDraft: EditsDraft): List<String> {
      isAsked = true
      answer.await()
      return theirs.applyEdits(editsDraft)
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

  /** What's drawn so quickly that the library doesn't know yet what it's on. */
  fun soon() {
    asks()
    goesOnMeanwhile()
    changesMeanwhile()
    leavesMeanwhile()
    on.close(its.screen)
  }

  /**
   * What the highlighter draws while a save goes on.
   *
   * It's all done at once after that, so the library never knows in time what it's on, however long
   * it took to draw. It's there once, and so is what comes next, with either pen.
   */
  fun kept() = goesOnAfter(isUndo = false)

  /** The same while an Undo waits for that save: a test of its own, or one has too many steps. */
  fun undoing() = goesOnAfter(isUndo = true)

  private fun goesOnAfter(isUndo: Boolean) {
    for (pen in listOf(RED, YELLOW)) {
      for (y in listOf(WORDS, INK)) goesOnAfter(isUndo, pen, y)
      goesOnAfter(isUndo, pen, WORDS, INK, MORE)
    }
    on.close(its.screen)
  }

  @Suppress("MissingUseCall") // the library closes the real one
  private fun goesOnAfter(isUndo: Boolean, pen: String, vararg y: Float) {
    takes(YELLOW)
    its.write(its.stroke(x = 20f, y = OLD))
    val pdf = Pdf(checkNotNull(its.sheet.model.editablePdfDocument))
    on.main {
      its.sheet.model.editablePdfDocument = pdf
      Its(its.desk.rest).set("touched", 0L) // a while ago, or the save doesn't let you write
      its.desk.saves.save()
    }
    on.wait("the save to change the PDF") { pdf.isAsked }
    on.main {
      its.sheet.model.editablePdfDocument = pdf.theirs
      if (isUndo) its.sheet.step(forward = false)
    }
    for (at in y) its.pen(*line(at), end = MotionEvent.ACTION_UP)
    on.main { pdf.answer.complete(Unit) }
    on.wait("the save, and all after it") {
      !its.desk.saves.isBusy() && !its.sheet.isWaiting() && !its.sheet.isDrawing()
    }
    takes(pen)
    for (next in listOf(NEXT, LAST)) {
      its.pen(*line(next), end = MotionEvent.ACTION_UP)
      SystemClock.sleep(MOMENT)
    }
    val old = if (isUndo) floatArrayOf() else floatArrayOf(OLD)
    has("$pen after ${y.toList()}, with an Undo: $isUndo", *old, *y, NEXT, LAST)
  }

  private fun line(y: Float) = arrayOf(20f to y, 60f to y, 140f to y, 200f to y)

  /** Takes up a pen, and waits until the library has it too. */
  private fun takes(pen: String) {
    val ink = checkNotNull(Ink.of(pen))
    on.main { Its(its.desk.pens).call("use", ink) }
    on.wait("$pen in hand") {
      its.sheet.ink?.interactionMode is AnnotationsView.AnnotationMode.Highlight == ink.isLight
    }
  }

  /** Marks the words at the top of the page, and gives what holds that mark back. */
  private fun mark(): Reader {
    takes(YELLOW)
    val words = lights()
    val theirs = words.get<TextBoundsProvider>(READS)
    val reader = Reader(theirs)
    on.main { words.set(READS, to = reader) }
    its.pen(20f to WORDS, 60f to WORDS, 140f to WORDS, 200f to WORDS, end = MotionEvent.ACTION_UP)
    on.wait("it reads the words") { reader.isAsked }
    SystemClock.sleep(MOMENT)
    on.main { words.set(READS, to = theirs) }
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

  /** Draws with the highlighter, and lifts it before the library knows whether it's on words. */
  private fun quick(y: Float, isTurned: Boolean = false): Reader {
    takes(YELLOW)
    val theirs = lights().get<TextBoundsProvider>(READS)
    val reader = Reader(theirs, isSlow = true)
    on.main { lights().set(READS, to = reader) }
    val from = if (isTurned) 3 else line(y).size + 1
    its.pen(*line(y), end = MotionEvent.ACTION_UP, from = from)
    val isOurs = on.main { lights().get<TextBoundsProvider>(READS) === reader }
    on.wait("it asks at $y, turned $isTurned, still by the test's reader $isOurs") {
      reader.isAsked
    }
    SystemClock.sleep(MOMENT)
    check(on.main(its.sheet::isDrawing)) { "it didn't wait for the words at $y" }
    on.main { lights().set(READS, to = theirs) }
    return reader
  }

  /** Gives what the library marks words with. */
  private fun lights(): Its =
    Its(
      History.get(
        type = AnnotationsView::class.java,
        field = "inProgressHighlightsView",
        of = checkNotNull(its.sheet.ink),
      ),
    )

  /** Checks that what's on the page is at these heights, and takes it all away. */
  private fun has(what: String, vararg y: Float) {
    on.wait("$what: all is on its page") { !its.sheet.isDrawing() }
    its.has(y.size)
    val there = its.places().map { it.centerY() }.sorted()
    check(there.zip(y.sorted()).all { (one, other) -> abs(one - other) < NEAR }) {
      "$what: there's something at $there, and not at ${y.toList()}"
    }
    if (y.isEmpty()) return
    its.drag(100f to 40f, 100f to 700f, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    its.has(0)
  }

  /**
   * The pen is lifted before the library knows whether it began on words.
   *
   * On words it's a mark along them, and nothing else. Anywhere else it's ink, and no word is
   * marked. If the library never knows, it's ink too.
   */
  private fun asks() {
    val rows = listOf(WORDS to true, INK to false, INK to null)
    for ((y, isWords) in rows) for (isTurned in listOf(false, true)) {
      val reader = quick(y, isTurned)
      if (isWords == null) SystemClock.sleep(LONG)
      check(on.main(its.desk.hand::isEnding) == (isWords != null)) { "it waits for good" }
      on.main { reader.answer.complete(Unit) }
      has("at $y, turned $isTurned", y)
    }
  }

  /** What the pen does before the library knows waits its turn, and all of it is there. */
  private fun goesOnMeanwhile() {
    var reader = quick(INK)
    its.pen(*line(NEXT), end = MotionEvent.ACTION_UP)
    on.main { reader.answer.complete(Unit) }
    has("the highlighter again", INK, NEXT)
    reader = quick(INK)
    its.pen(100f to INK - 30, 100f to INK + 30, end = MotionEvent.ACTION_UP, from = 0)
    on.main { reader.answer.complete(Unit) }
    has("the pen's button after it")
    reader = quick(INK)
    on.main { its.sheet.step(forward = false) }
    on.main { reader.answer.complete(Unit) }
    on.wait("Undo") { !its.sheet.isWaiting() }
    its.has(0)
    on.main { its.sheet.step(forward = true) }
    on.wait("Redo") { !its.sheet.isWaiting() }
    has("Undo and Redo", INK)
  }

  /** Another tool, another color, or another page ends it first, as what was drawn. */
  private fun changesMeanwhile() {
    for (pen in listOf(RED, "HIGHLIGHTER 24 #00FF00")) for (y in listOf(INK, WORDS)) {
      val reader = quick(y)
      takes(pen)
      check(!on.main(its.desk.hand::isEnding)) { "$pen didn't end it" }
      on.main { reader.answer.complete(Unit) } // too late, and it mustn't count for the next one
      SystemClock.sleep(MOMENT)
      for (next in listOf(NEXT, LAST)) {
        its.pen(*line(next), end = MotionEvent.ACTION_UP)
        SystemClock.sleep(MOMENT)
      }
      on.wait("$pen: all is on its page") { !its.sheet.isDrawing() }
      its.has(3)
      val shapes = (its.all().first().annotation as StampAnnotation).pdfObjects
      val color = (shapes.first() as PathPdfObject).brushColor and WHITE
      check(color == 0xFFFF00) { "it took the color of $pen: ${Ink.hex(color)}" }
      has("$pen after $y", y, NEXT, LAST)
    }
    val reader = quick(INK)
    on.main { its.sheet.go(1) }
    on.main { reader.answer.complete(Unit) }
    on.wait("the next page") { its.sheet.page() == 1 }
    on.main { its.sheet.go(0) }
    on.wait("the first page") { its.sheet.page() == 0 && its.sheet.isSized() }
    has("another page", INK)
  }

  /** The wksht is left, or put in the back, and the library never knows: it's in the file. */
  private fun leavesMeanwhile() {
    quick(INK)
    on.main(its.screen::leave)
    on.wait("the wksht closed", its.screen::isDestroyed)
    its = Penned(on)
    has("left", INK)
    quick(INK)
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    on.targetContext.startActivity(home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    on.wait("Home") { !its.screen.isFront }
    on.wait("it's saved in the back") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    on.close(its.screen)
    its = Penned(on)
    has("Home", INK)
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

    /** Where there are none. */
    const val INK = 450f
    const val NEXT = 550f
    const val LAST = 620f
    const val MORE = 300f
    const val OLD = 680f
    const val RED = "PEN 3 #DD0000"
    const val YELLOW = "HIGHLIGHTER 24 #FFFF00"
    const val WHITE = 0xFFFFFF

    /** Long enough for whatever doesn't wait to be done. */
    const val MOMENT = 500L

    /** Longer than the app waits to be told whether the pen is on words. */
    const val LONG = 2500L

    /** How far off a height can be, in points. */
    const val NEAR = 12f
  }
}
