package study.pane.app

import android.graphics.Matrix
import android.view.MotionEvent
import androidx.ink.brush.Brush
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.ink.util.toStampAnnotation

/**
 * Tells the journal of each stroke the moment the pen is lifted.
 *
 * It isn't on its page then. The ink library takes half a second to hand one over, and while a save
 * goes on the pen waits, so it isn't even drawn yet (Hand). If the app ends within that time, it's
 * in the journal all the same. Each is known by when the pen came down.
 */
internal class Lifted(
  private val where: Lasso,
  private val journal: () -> Journal?,
  private val brush: (Ink) -> Brush,
) {
  /** The one the pen is on, since then. isPencil: whether it's to be cut into shapes. */
  private data class Line(
    val down: Long,
    val page: Int,
    val width: Float,
    val isPencil: Boolean,
    val traced: Traced,
  )

  /**
   * One that isn't on its page yet.
   *
   * Cutting a pencil stroke into shapes is a lot of work, and the next one is being drawn by then.
   * So it's done once, by the thread that needs it first: the journal's, or the pencil's own.
   */
  private class Told(val page: Int, traced: Traced, isPencil: Boolean, journal: Journal) {
    private val stroke by lazy(traced::stroke)
    val pen: JournaledMark.Pen by lazy { stroke.pen() }
    val pieces: List<PdfAnnotation> by lazy {
      if (isPencil) Shading.of(stroke, page) else listOf(stroke.toStampAnnotation(page))
    }

    /** What the journal has of it. The last here: its thread can ask for the others at once. */
    val early = journal.early {
      val marks = pieces.mapIndexed { n, one -> one.journaled(pen.takeIf { n == 0 }) }
      marks.filterNotNull().takeIf { it.size == marks.size }
    }
  }

  private val edge = Edge(where)
  private var line: Line? = null
  private val early = mutableMapOf<Long, Told>()

  /** Those that are marks along words, by the pen's touch: the library puts them there later. */
  private val marks = linkedMapOf<Long, Journal.Early>()

  /** Hears that the pen comes down. pen: the one it writes with, or nothing when it doesn't. */
  fun begin(event: MotionEvent, pen: Ink?) {
    line = null
    val page = where.pageAt(x = event.x, y = event.y)
    val place = where.pageAround(x = event.x, y = event.y)
    if (pen == null || place == null) return
    val toPage = Matrix()
    toPage.setTranslate(-place.left, -place.top)
    toPage.postScale(1 / where.zoom(), 1 / where.zoom())
    val its =
      Line(
        down = event.downTime,
        page = page,
        width = pen.width,
        isPencil = pen.kind == Ink.LEAD,
        traced = Traced(brush(pen), down = event, toPage = toPage),
      )
    line = its
    add(its, event)
  }

  /** Hears what it does then. isHeld: whether its button is, which ends the stroke right there. */
  fun goes(event: MotionEvent, isHeld: Boolean) {
    val its = line ?: return
    val action = event.actionMasked
    val isTurn = action == MotionEvent.ACTION_MOVE && isHeld
    when {
      action == MotionEvent.ACTION_CANCEL -> line = null
      action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP -> {
        add(its, event, isOnlyFirst = isTurn)
        if (isTurn || action == MotionEvent.ACTION_UP) ends(its, event.downTime)
      }
    }
  }

  private fun add(its: Line, event: MotionEvent, isOnlyFirst: Boolean = false) {
    val within = edge.keep(event, its.width)
    its.traced.add(within, isOnlyFirst)
    if (within !== event) within.recycle()
  }

  private fun ends(its: Line, down: Long) {
    line = null
    val journal = journal() ?: return
    early[down] =
      Told(page = its.page, traced = its.traced, isPencil = its.isPencil, journal = journal)
  }

  /** Gives what cuts this pencil stroke into shapes. If it was cut for the journal, it's that. */
  fun cut(down: Long?, stroke: Stroke, page: Int): () -> List<PdfAnnotation> {
    val told = early[down]?.takeIf { it.page == page }
    return { told?.takeIf { it.pen == stroke.pen() }?.pieces ?: Shading.of(stroke, page) }
  }

  /**
   * Puts one on its page, with what the journal has of it already.
   *
   * It's only let go of once that worked: if it fails, the stroke is still on its way.
   */
  fun put(down: Long?, puts: (Journal.Early?) -> Unit) {
    puts(early[down]?.early)
    early.remove(down)
    if (down != null) leaves(down)
  }

  /**
   * Lets go of the one the pen is still on, since no more of it comes onto a page.
   *
   * It's there already, when you leave with the pen down, or at the page's edge. If the journal
   * heard of it once the pen is lifted, it would be there again the next time.
   */
  private fun leaves(down: Long) {
    if (line?.down == down) line = null
  }

  /** Hears that these never get on a page, if they aren't there by now. */
  fun drop(downs: List<Long>) {
    downs.forEach(::leaves)
    for (told in downs.mapNotNull(early::remove)) dropped(told.early)
  }

  private fun dropped(early: Journal.Early) {
    journal()?.dropped(early)
  }

  /** Hears that it's a mark along words. */
  fun isMark(down: Long) {
    early.remove(down)?.let { marks[down] = it.early }
  }

  /**
   * Hears that the library is done with that mark, and has put it there if it ever does.
   *
   * When it ends where there are no words, the library lets go of it without a word.
   */
  fun ended(down: Long) {
    marks.remove(down)?.let(::dropped)
  }

  /** Gives what the journal has of the next mark along words. */
  fun mark(): Journal.Early? = marks.keys.firstOrNull()?.let(marks::remove)

  /** Hears that the library couldn't put the next one there. */
  fun unmarked() {
    mark()?.let(::dropped)
  }
}
