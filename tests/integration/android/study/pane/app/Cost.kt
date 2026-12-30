package study.pane.app

import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.MutableEditsDraft
import androidx.pdf.PdfEditApplyException
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation
import kotlin.math.sin
import kotlinx.coroutines.runBlocking

/**
 * How long a save takes that has a lot of erased pieces to take out of the PDF.
 *
 * It only measures, and writes the times down. The pen has to wait that long.
 */
internal class Cost(private val on: Inside) {
  private var its = Penned(on)

  /** Everyday writing: short strokes with a thin pen. */
  fun pens() {
    for (count in listOf(50, 100, 200, 400)) {
      takes("PEN 1.5 #2B2B2B")
      its.pen(
        *Array(PLACES) { 80f + 3f * it to 60f + 5f * sin(it * 0.9f) },
        end = MotionEvent.ACTION_UP,
      )
      on.wait("it's on its page") { !its.sheet.isDrawing() }
      val one = its.all().last().annotation as StampAnnotation
      its.write(*Array(count - 1) { moved(one, by = 600f * (it + 1) / count) })
      erased("$count strokes with a pen", steps = 0)
    }
    on.close(its.screen)
  }

  /** Wide pencil, which has many pieces in each line. */
  fun pencil() {
    for (lines in listOf(1, 5, 10, 20)) {
      shades(lines)
      erased("$lines lines of wide pencil", steps = 0)
    }
    on.close(its.screen)
  }

  /** The same, taken out a few at a time, from the last to the first. */
  fun steps() {
    shades(20)
    erased("20 lines of wide pencil", steps = 48)
    on.close(its.screen)
  }

  /**
   * What the pieces that are left are called after a step.
   *
   * A piece's name is its place among all on the page. Each step has them count anew, so from the
   * front a second step takes out pieces nobody erased. From the back the names stay right.
   */
  fun names() {
    its.write(*Array(PIECES) { its.stroke(x = 300f, y = 100f + 50 * it) })
    saves()
    on.close(its.screen)
    val back = left(isBack = true)
    val front = left(isBack = false)
    check(back == listOf(400, 450)) { "from the back, these are left: $back" }
    check(front == listOf(200, 250, 400, 450)) { "from the front, these are left: $front" }
    its = Penned(on)
    on.close(its.screen)
  }

  /** Takes out the first six of the eight, two at a time, and says how high what's left is. */
  private fun left(isBack: Boolean): List<Int> {
    its = Penned(on)
    its.rests()
    val pdf = checkNotNull(its.sheet.model.editablePdfDocument)
    val all = runBlocking { pdf.getAnnotationsForPage(0) }.map { it.key }.take(PIECES - 2)
    for (some in (if (isBack) all.reversed() else all).chunked(2)) {
      val draft = MutableEditsDraft()
      for (one in some) draft.remove(one, 0)
      try {
        runBlocking { pdf.applyEdits(draft.toEditsDraft()) }
      } catch (e: PdfEditApplyException) {
        Log.i(TAG, "$some can't be taken out, from the back: $isBack", e)
      }
    }
    val there = runBlocking {
      pdf.getAnnotationsForPage(1) // or it gives page 1 as it was before
      pdf.getAnnotationsForPage(0)
    }
    on.close(its.screen)
    return there.map { (it.annotation as StampAnnotation).bounds.top.toInt() }
  }

  private fun takes(pen: String) {
    on.main { Its(its.desk.pens).call("use", Ink.of(pen)) }
  }

  private fun shades(lines: Int) {
    takes("PENCIL 12 #0000DD")
    repeat(lines) { line ->
      val y = 200f + 20 * line
      its.pen(*Array(40) { 20f + 14f * it to y + it % 5 * 3 }, end = MotionEvent.ACTION_UP)
    }
    on.wait("all on its page") { !its.sheet.isDrawing() }
  }

  /** Saves it, opens it again, erases all of it, and says how long the save after that takes. */
  private fun erased(what: String, steps: Int) {
    val put = saves()
    on.close(its.screen)
    its = Penned(on)
    its.rests()
    val pieces = its.all().size
    repeat(3) {
      if (its.all().isNotEmpty()) {
        its.drag(
          100f to 40f,
          100f to 700f,
          end = MotionEvent.ACTION_UP,
          to = its.desk.rub::touch,
        )
        its.rests()
      }
    }
    its.write(its.stroke(x = 500f, y = 700f))
    Log.i(TAG, "$what, $pieces pieces: put in in $put ms, taken out in ${saves(steps)} ms")
    on.close(its.screen)
    its = Penned(on)
    its.rests()
    its.drag(500f to 690f, 560f to 710f, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    its.rests()
  }

  /** Saves, and gives how long each step took in the library, in ms. */
  @Suppress("MissingUseCall") // the screen closes it, as the one it stands for
  private fun saves(steps: Int = 0): List<Long> {
    val real = checkNotNull(its.sheet.model.editablePdfDocument)
    val timed = Timed(real, steps)
    on.main {
      its.sheet.model.editablePdfDocument = timed
      its.desk.saves.save()
    }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    on.main { its.sheet.model.editablePdfDocument = real }
    return timed.took
  }

  private fun moved(of: StampAnnotation, by: Float): StampAnnotation {
    val shapes =
      of.pdfObjects.filterIsInstance<PathPdfObject>().map { shape ->
        val places = shape.inputs.map { PathInput(x = it.x, y = it.y + by, command = it.command) }
        PathPdfObject(shape.brushColor, shape.brushWidth, places)
      }
    return StampAnnotation(0, RectF(of.bounds).apply { offset(0f, by) }, shapes)
  }

  /** The library, whose slow part is timed: all at once, or so many at a time from the back. */
  private class Timed(private val real: EditablePdfDocument, private val steps: Int) :
    EditablePdfDocument by real {
    val took = mutableListOf<Long>()

    override suspend fun applyEdits(editsDraft: EditsDraft): List<String> {
      if (steps == 0) return measured(editsDraft)
      val all = editsDraft.operations.reversed().chunked(steps)
      return all.flatMap { measured(EditsDraft(it)) }.reversed()
    }

    private suspend fun measured(draft: EditsDraft): List<String> {
      val began = SystemClock.uptimeMillis()
      return real.applyEdits(draft).also { took += SystemClock.uptimeMillis() - began }
    }
  }

  private companion object {
    const val TAG = "cost"
    const val PLACES = 14
    const val PIECES = 8
  }
}
