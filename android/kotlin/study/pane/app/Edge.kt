package study.pane.app

import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import androidx.input.motionprediction.MotionEventPredictor
import androidx.pdf.ink.WetStrokesViewTouchHandler

/**
 * Keeps a stroke on its page.
 *
 * The library ends one for good as soon as the pen gets to the page's edge, or only seems about to,
 * and won't start a wide highlighter near it at all. Here the stroke runs along the edge while the
 * pen is past it, and goes on when it's back.
 */
internal class Edge(private val where: Lasso) {
  /** Where the middle of the line may be. */
  private var page: RectF? = null

  /**
   * Leaves out a guess past the edge, which would end the stroke.
   *
   * The library guesses where the pen will be next, to draw sooner.
   */
  fun mind(brush: WetStrokesViewTouchHandler, strokes: View) {
    val real = MotionEventPredictor.newInstance(strokes)
    val careful =
      object : MotionEventPredictor {
        override fun record(event: MotionEvent) {
          real.record(event)
        }

        override fun predict(): MotionEvent? {
          val guess = real.predict() ?: return null
          if (page?.holds(guess) != false) return guess
          guess.recycle()
          return null
        }
      }
    try {
      val field = WetStrokesViewTouchHandler::class.java.getDeclaredField("motionEventPredictor")
      field.isAccessible = true
      field.set(brush, careful)
    } catch (e: ReflectiveOperationException) {
      throw IllegalStateException("Google's PDF library changed", e)
    }
  }

  /**
   * Gives the same touch, with every place that's past the edge moved onto it.
   *
   * It's to be recycled when it's another one. The line's width is in points.
   */
  fun keep(event: MotionEvent, width: Float): MotionEvent {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) page = room(event, width)
    val page = page
    if (page == null || event.pointerCount != 1 || page.holds(event)) return event
    val who = MotionEvent.PointerProperties().also { event.getPointerProperties(0, it) }
    val at = MotionEvent.PointerCoords()
    val places = arrayOf(at)
    var moved: MotionEvent? = null
    for (i in 0..event.historySize) {
      val isPast = i < event.historySize
      if (isPast) event.getHistoricalPointerCoords(0, i, at) else event.getPointerCoords(0, at)
      at.x = at.x.coerceIn(page.left, page.right - INSIDE)
      at.y = at.y.coerceIn(page.top, page.bottom - INSIDE)
      val time = if (isPast) event.getHistoricalEventTime(i) else event.eventTime
      if (moved == null) {
        moved =
          MotionEvent.obtain(
            event.downTime,
            time,
            event.action,
            1,
            arrayOf(who),
            places,
            event.metaState,
            event.buttonState,
            1f,
            1f,
            event.deviceId,
            event.edgeFlags,
            event.source,
            event.flags,
          )
      } else {
        moved.addBatch(time, places, event.metaState)
      }
    }
    return moved ?: event
  }

  /** Gives where the middle of a line this wide may be, or nothing where that's no room. */
  private fun room(event: MotionEvent, width: Float): RectF? {
    val room = RectF(where.pageAround(x = event.x, y = event.y) ?: return null)
    val half = width / 2 * where.zoom() + 1
    room.inset(half, half)
    return room.takeIf { it.width() >= 2 && it.height() >= 2 }
  }

  private fun RectF.holds(event: MotionEvent): Boolean =
    contains(event.x, event.y) &&
      (0 until event.historySize).all {
        contains(event.getHistoricalX(it), event.getHistoricalY(it))
      }

  private companion object {
    /** How far inside the far edges a place has to be to be on the page. */
    const val INSIDE = 0.5f
  }
}
