package study.pane.app

import android.graphics.Color
import android.graphics.RectF
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.component.HighlightAnnotation
import android.graphics.pdf.component.PdfPagePathObject
import android.graphics.pdf.component.StampAnnotation
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.PdfWriteHandle
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.job

/**
 * Google's library, whose answers come later than usual.
 *
 * What it does on the thread that asks holds that thread up here too, and what it does beside it
 * only comes later: so nothing happens in an order that it couldn't happen in by itself.
 */
internal class Held(private val on: Inside, private val pen: Penned) {
  /** What it's asked for on the way from the page to the file. */
  enum class Step {
    /**
     * What's written on a page: before a save, right after it, and for the eraser and the lasso.
     */
    READ,

    /** What was on a page when it was asked, though it's told only later. */
    ANSWER,

    /** What was written, to be put into the PDF. */
    APPLY,

    /** The PDF, to be written to the file. */
    WRITE,
  }

  private val real = checkNotNull(pen.sheet.model.editablePdfDocument)
  private val slow = Slow()

  /** Which step is held up, and for how long, in ms. */
  @Volatile private var which: Step? = null
  @Volatile private var time = 0L

  /** The steps it was asked for since. */
  private val asked = CopyOnWriteArrayList<Step>()

  /** The ones of them that went on to the library, after what happened in the middle. */
  private val begun = CopyOnWriteArrayList<Step>()

  /** Whether only the first one is held up. */
  @Volatile private var isOnce = false

  /** What happens in the middle of a step, on whatever thread that's on. */
  @Volatile private var meanwhile: (() -> Unit)? = null

  init {
    put(slow)
  }

  /** Has the app ask this one. */
  private fun put(document: EditablePdfDocument) {
    val manager = Its(pen.sheet.model).get<JournalingAnnotationsManager>("annotationsManager")
    on.main {
      pen.sheet.model.editablePdfDocument = document
      Its(manager.pages).set("document", document)
      manager.pages.clear() // the next it reads is from this one
    }
  }

  /** Holds this step up from now on, and does something in the middle of the first one. */
  fun hold(step: Step?, ms: Long = 0, does: (() -> Unit)? = null) {
    asked.clear()
    begun.clear()
    meanwhile = does
    time = ms
    isOnce = false
    which = step
  }

  /** Holds only the next of this step up. */
  fun once(step: Step, ms: Long) {
    hold(step, ms)
    isOnce = true
  }

  /** Waits until it's asked for this. */
  fun comes(step: Step) {
    val end = SystemClock.uptimeMillis() + LONGEST
    while (step !in asked) {
      check(SystemClock.uptimeMillis() < end) { "it never came to $step, only to $asked" }
      SystemClock.sleep(1)
    }
  }

  /**
   * Waits until the library was asked to write the file after what happened meanwhile, and hasn't
   * answered yet: that's a job of its own (Steady).
   */
  fun writes() {
    val jobs = Its(real).get<CoroutineScope>("asks").coroutineContext.job
    val end = SystemClock.uptimeMillis() + LONGEST
    while (Step.WRITE !in begun || jobs.children.none { it.isActive }) {
      check(SystemClock.uptimeMillis() < end) { "it never began to write, only $begun" }
      SystemClock.sleep(1)
    }
  }

  /** Has the app ask the library itself again. */
  fun ends() {
    which = null
    put(real)
  }

  private fun begin(step: Step): Long {
    val isHeld = step == which
    asked += step
    if (isHeld) {
      if (isOnce) which = null
      val does = meanwhile
      meanwhile = null
      if (does != null) does()
    }
    begun += step
    return if (isHeld) time else 0
  }

  private inner class Slow : EditablePdfDocument by real {
    override suspend fun getAnnotationsForPage(pageNum: Int): List<KeyedPdfAnnotation> {
      delay(begin(Step.READ))
      return real.getAnnotationsForPage(pageNum).also { delay(begin(Step.ANSWER)) }
    }

    override suspend fun applyEdits(editsDraft: EditsDraft): List<String> {
      SystemClock.sleep(begin(Step.APPLY)) // the library does it on the thread that asks
      return real.applyEdits(editsDraft)
    }

    @Suppress("MissingUseCall") // the save closes it
    override fun createWriteHandle(): PdfWriteHandle = Writes(real.createWriteHandle())
  }

  private inner class Writes(private val theirs: PdfWriteHandle) : PdfWriteHandle by theirs {
    override suspend fun writeTo(destination: ParcelFileDescriptor) {
      delay(begin(Step.WRITE))
      theirs.writeTo(destination)
    }
  }

  companion object {
    private const val LONGEST = 20_000L

    /** Gives everything that's written in a file. */
    fun written(file: File): List<Drawn> =
      PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)).use { its ->
        (0 until its.pageCount).flatMap { page ->
          its.openPage(page).use { on -> on.pageAnnotations.map { drawn(page, it.second) } }
        }
      }

    private fun drawn(page: Int, its: Any): Drawn =
      when (its) {
        is StampAnnotation -> Drawn(page, its.bounds, color(its))
        is HighlightAnnotation ->
          Drawn(page, RectF().also { all -> its.boundsList.forEach(all::union) }, its.color)
        else -> error("what's that: $its")
      }

    private fun color(its: StampAnnotation): Int {
      val shape = its.objects.filterIsInstance<PdfPagePathObject>().first()
      val isFilled = shape.renderMode == PdfPagePathObject.RENDER_MODE_FILL
      return (if (isFilled) shape.fillColor else shape.strokeColor) or Color.BLACK
    }
  }

  /** Something that's written: on which page, from 0, where on it, and its color. */
  data class Drawn(val page: Int, val place: RectF, val color: Int)
}
