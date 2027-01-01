package study.pane.app

import android.graphics.Matrix
import android.view.MotionEvent
import androidx.ink.brush.Brush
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
  /** The one the pen is on. isPencil: whether it's to be cut into shapes. */
  private data class Line(
    val page: Int,
    val width: Float,
    val isPencil: Boolean,
    val traced: Traced,
  )

  private val edge = Edge(where)
  private var line: Line? = null
  private val early = mutableMapOf<Long, Journal.Early>()

  /** Those that are marks along words: the library puts them there later, in this order. */
  private val marks = ArrayDeque<Journal.Early>()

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
    early[down] = journal.early {
      val stroke = its.traced.stroke()
      val pieces =
        if (its.isPencil) {
          Shading.of(stroke, its.page)
        } else {
          listOf(stroke.toStampAnnotation(its.page))
        }
      val marks = pieces.mapIndexed { n, one -> one.journaled(stroke.pen().takeIf { n == 0 }) }
      marks.filterNotNull().takeIf { it.size == marks.size }
    }
  }

  /**
   * Puts one on its page, with what the journal has of it already.
   *
   * It's only let go of once that worked: if it fails, the stroke is still on its way.
   */
  fun put(down: Long?, puts: (Journal.Early?) -> Unit) {
    puts(early[down])
    early.remove(down)
  }

  /** Hears that these never get on a page, if they aren't there by now. */
  fun drop(downs: List<Long>) {
    downs.mapNotNull(early::remove).forEach(::dropped)
  }

  private fun dropped(early: Journal.Early) {
    journal()?.dropped(early)
  }

  /** Hears that it's a mark along words. */
  fun isMark(down: Long) {
    early.remove(down)?.let(marks::add)
  }

  /** Gives what the journal has of the next mark along words. */
  fun mark(): Journal.Early? = marks.removeFirstOrNull()

  /** Hears that the library couldn't put the next one there. */
  fun unmarked() {
    mark()?.let(::dropped)
  }
}
