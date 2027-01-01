package study.pane.app

import android.graphics.Matrix
import android.os.Build
import android.os.SystemClock
import android.view.MotionEvent
import androidx.annotation.RequiresExtension
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.brush.Brush
import androidx.ink.brush.InputToolType
import androidx.ink.strokes.ImmutableStrokeInputBatch
import androidx.ink.strokes.InProgressStroke
import androidx.ink.strokes.MutableStrokeInputBatch
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.PageInfoProvider
import androidx.pdf.ink.WetStrokesViewTouchHandler
import kotlin.math.PI

/**
 * What the pen has written that isn't on its page yet, place by place.
 *
 * The ink library draws it, and hands each stroke over once it's done. It can fail to, and then it
 * still shows what it doesn't give (Guard has one such fault). So it's noted here too, and what
 * doesn't come is made from that.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Wet(private val brush: WetStrokesViewTouchHandler) {
  /** One stroke: with which brush, where on its page, and whether the pen was lifted. */
  private class Line(
    val id: InProgressStrokeId,
    val brush: Brush,
    down: MotionEvent,
    page: Matrix,
  ) {
    var isDone = false
      private set

    /** When it was lifted. */
    var end = 0L
      private set

    /** Whether it's on its way to its page without the library. */
    var isGiven = false
    private val places = MutableStrokeInputBatch()
    private val began = down.eventTime
    private val toPage = Matrix(page)
    private val at = FloatArray(2)
    private val coords = MotionEvent.PointerCoords()

    fun ends() {
      isDone = true
      end = SystemClock.uptimeMillis()
    }

    fun add(event: MotionEvent) {
      for (i in 0..event.historySize) {
        val isPast = i < event.historySize
        if (isPast) {
          event.getHistoricalPointerCoords(0, i, coords)
        } else {
          event.getPointerCoords(0, coords)
        }
        add(if (isPast) event.getHistoricalEventTime(i) else event.eventTime)
      }
    }

    private fun add(time: Long) {
      at[0] = coords.x
      at[1] = coords.y
      toPage.mapPoints(at)
      try {
        places.add(
          type = InputToolType.STYLUS,
          x = at[0],
          y = at[1],
          elapsedTimeMillis = time - began,
          pressure = coords.pressure.coerceIn(0f, 1f),
          tiltRadians = coords.getAxisValue(MotionEvent.AXIS_TILT).coerceIn(0f, UPRIGHT),
        )
      } catch (_: IllegalArgumentException) {
        // the same place twice, which the library leaves out too
      }
    }

    fun stroke(): Stroke {
      val its = InProgressStroke()
      its.start(brush)
      its.enqueueInputs(places, ImmutableStrokeInputBatch.EMPTY)
      its.finishInput()
      its.updateShape()
      return its.toImmutable()
    }
  }

  private val lines = mutableListOf<Line>()

  /** Says whether there's anything. */
  fun isAny(): Boolean = lines.isNotEmpty()

  /** Hears what the pen did, right after the library has. A mark along words has no ink. */
  fun hear(event: MotionEvent, isMark: Boolean) {
    val now = its(Reflected.STROKE) as? InProgressStrokeId
    val action = event.actionMasked
    when {
      isMark || action == MotionEvent.ACTION_CANCEL -> lines.removeAll { !it.isDone }
      action == MotionEvent.ACTION_DOWN -> begin(now, event)
      else -> {
        val line = lines.lastOrNull()?.takeIf { !it.isDone } ?: return
        // It was lifted, or the library has ended it at the edge of the page, before this place
        if (now !== line.id) line.ends()
        if (!line.isDone || action == MotionEvent.ACTION_UP) line.add(event)
      }
    }
  }

  private fun begin(now: InProgressStrokeId?, event: MotionEvent) {
    lines.removeAll { !it.isDone } // the library lets go of one that never ended
    val page = its(Reflected.STROKE_PAGE) as? PageInfoProvider.PageInfo
    if (now == null || page == null) return
    val line =
      Line(id = now, brush = brush.brushForInking, down = event, page = page.viewToPageTransform)
    line.add(event)
    lines += line
  }

  private fun its(name: Reflected) = History.find(name, of = brush)

  /** Hears that these are on their way to their pages: each goes there once. */
  fun given(ids: Set<InProgressStrokeId>) {
    for (line in lines) if (line.id in ids) line.isGiven = true
  }

  /** Hears that these are on their pages. */
  fun placed(ids: List<InProgressStrokeId>) {
    lines.removeAll { it.id in ids }
  }

  /** Lets go of all of it: the library has given everything it had. */
  fun clear() {
    lines.clear()
  }

  /** Makes them, in order: also the one the pen is still on, or only those that are done. */
  fun strokes(isAll: Boolean): Map<InProgressStrokeId, Stroke> =
    lines.filter { (isAll || it.isDone) && !it.isGiven }.associate { it.id to it.stroke() }

  /** Gives when the first was lifted that isn't on its way to its page yet, if there's one. */
  fun first(): Long? = lines.firstOrNull { it.isDone && !it.isGiven }?.end

  private companion object {
    /** How far a pen can lean at most. */
    const val UPRIGHT = (PI / 2).toFloat()
  }
}
